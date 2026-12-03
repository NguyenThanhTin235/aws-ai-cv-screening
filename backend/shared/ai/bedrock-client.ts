import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { z } from 'zod';
import {
  AIEvaluationSchema,
  TalentRediscoverySchema,
  type AIEvaluationResult,
  type TalentRediscoveryResult
} from './evaluation-schema.js';
import { REDISCOVERY_SYSTEM_PROMPT, SYSTEM_PROMPT } from './prompts.js';

export const DEFAULT_BEDROCK_MODEL_ID =
  process.env.BEDROCK_MODEL_ID || 'us.anthropic.claude-haiku-4-5-20251001-v1:0';

export class InvalidAiOutputError extends Error {
  public readonly rawOutput?: string;

  constructor(message: string, rawOutput?: string) {
    super(message);
    this.name = 'InvalidAiOutputError';
    this.rawOutput = rawOutput;
  }
}

export interface BedrockUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ScoreCvParams {
  systemPrompt?: string;
  userPrompt: string;
  modelId?: string;
  region?: string;
  client?: { send: (cmd: ConverseCommand) => Promise<unknown> };
}

export interface ScoreCvOutput {
  evaluation: AIEvaluationResult;
  modelId: string;
  usage: BedrockUsage;
  latencyMs: number;
}

export interface RediscoveryOutput {
  result: TalentRediscoveryResult;
  modelId: string;
  usage: BedrockUsage;
  latencyMs: number;
}

/**
 * Extract pure JSON object from LLM text (handles markdown fences or conversational wrappers).
 */
export function extractPureJson(raw: string): string {
  const trimmed = (raw || '').trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    const inner = fenceMatch[1].trim();
    const first = inner.indexOf('{');
    const last = inner.lastIndexOf('}');
    if (first !== -1 && last > first) {
      return inner.slice(first, last + 1);
    }
    return inner;
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function getDefaultClient(region?: string): BedrockRuntimeClient {
  return new BedrockRuntimeClient({
    region: region || process.env.AWS_REGION || 'us-east-1',
    maxAttempts: 4,
    retryMode: 'adaptive'
  });
}

interface ConverseResponseLike {
  output?: {
    message?: {
      content?: Array<{ text?: string }>;
    };
  };
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

function extractTextAndUsage(res: ConverseResponseLike): { text: string; usage: BedrockUsage } {
  const blocks = res.output?.message?.content || [];
  const text = blocks.map((b) => b.text || '').join('\n').trim();
  const usage: BedrockUsage = {
    inputTokens: res.usage?.inputTokens || 0,
    outputTokens: res.usage?.outputTokens || 0,
    totalTokens: res.usage?.totalTokens || 0
  };
  return { text, usage };
}

function addUsage(a: BedrockUsage, b: BedrockUsage): BedrockUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens
  };
}

/**
 * Call Bedrock Converse API to evaluate a CV against a JD and validate with Zod.
 * Retries once with a schema correction prompt if the first response is malformed.
 */
export async function scoreCv(params: ScoreCvParams): Promise<ScoreCvOutput> {
  const modelId = params.modelId || DEFAULT_BEDROCK_MODEL_ID;
  const systemPrompt = params.systemPrompt || SYSTEM_PROMPT;
  const client = params.client || getDefaultClient(params.region);

  const startedAt = Date.now();
  let totalUsage: BedrockUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

  // Do NOT pass topP alongside temperature — Claude 4.5 rejects both with ValidationException.
  const firstResponse = (await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: systemPrompt }],
      messages: [{ role: 'user', content: [{ text: params.userPrompt }] }],
      inferenceConfig: {
        maxTokens: 4096,
        temperature: 0.1
      }
    })
  )) as ConverseResponseLike;

  const first = extractTextAndUsage(firstResponse);
  totalUsage = addUsage(totalUsage, first.usage);

  const firstParsed = parseAndValidateEvaluation(first.text);
  if (firstParsed.ok) {
    return {
      evaluation: firstParsed.data,
      modelId,
      usage: totalUsage,
      latencyMs: Date.now() - startedAt
    };
  }

  // Single self-correction retry with validation error context
  const retryResponse = (await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: systemPrompt }],
      messages: [
        { role: 'user', content: [{ text: params.userPrompt }] },
        { role: 'assistant', content: [{ text: first.text || '{}' }] },
        {
          role: 'user',
          content: [
            {
              text: `Your previous JSON failed schema validation with this error:\n${firstParsed.error}\n\nReturn ONLY a single corrected valid JSON object.`
            }
          ]
        }
      ],
      inferenceConfig: {
        maxTokens: 4096,
        temperature: 0.1
      }
    })
  )) as ConverseResponseLike;

  const second = extractTextAndUsage(retryResponse);
  totalUsage = addUsage(totalUsage, second.usage);

  const secondParsed = parseAndValidateEvaluation(second.text);
  if (secondParsed.ok) {
    return {
      evaluation: secondParsed.data,
      modelId,
      usage: totalUsage,
      latencyMs: Date.now() - startedAt
    };
  }

  throw new InvalidAiOutputError(
    `Bedrock response failed Zod validation after retry: ${secondParsed.error}`,
    second.text
  );
}

function parseAndValidateEvaluation(
  rawText: string
): { ok: true; data: AIEvaluationResult } | { ok: false; error: string } {
  try {
    const jsonStr = extractPureJson(rawText);
    const parsedJson = JSON.parse(jsonStr);
    const validated = AIEvaluationSchema.safeParse(parsedJson);
    if (validated.success) {
      return { ok: true, data: validated.data };
    }
    return {
      ok: false,
      error: validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
}

export async function rediscoverTalent(params: ScoreCvParams): Promise<RediscoveryOutput> {
  const modelId = params.modelId || DEFAULT_BEDROCK_MODEL_ID;
  const systemPrompt = params.systemPrompt || REDISCOVERY_SYSTEM_PROMPT;
  const client = params.client || getDefaultClient(params.region);
  const startedAt = Date.now();

  const res = (await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: systemPrompt }],
      messages: [{ role: 'user', content: [{ text: params.userPrompt }] }],
      inferenceConfig: {
        maxTokens: 3000,
        temperature: 0.1
      }
    })
  )) as ConverseResponseLike;

  const { text, usage } = extractTextAndUsage(res);
  const jsonStr = extractPureJson(text);
  const parsed = JSON.parse(jsonStr);
  const validated = TalentRediscoverySchema.safeParse(parsed);
  if (!validated.success) {
    throw new InvalidAiOutputError(
      `Talent rediscovery JSON invalid: ${validated.error.issues.map((i) => i.message).join('; ')}`,
      text
    );
  }

  return {
    result: validated.data,
    modelId,
    usage,
    latencyMs: Date.now() - startedAt
  };
}

export interface StructuredBedrockParams<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  maxTokens: number;
  temperature?: number;
  modelId?: string;
  region?: string;
  client?: { send: (cmd: ConverseCommand) => Promise<unknown> };
}

export interface StructuredBedrockOutput<T> {
  data: T;
  modelId: string;
  usage: BedrockUsage;
  latencyMs: number;
}

function parseWithZodSchema<T>(
  rawText: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
): { ok: true; data: T } | { ok: false; error: string } {
  try {
    const jsonStr = extractPureJson(rawText);
    const parsedJson = JSON.parse(jsonStr);
    const validated = schema.safeParse(parsedJson);
    if (validated.success) {
      return { ok: true, data: validated.data };
    }
    return {
      ok: false,
      error: validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
}

/**
 * Generic structured JSON invocation on Bedrock Converse API with explicit maxTokens
 * and a single self-correction retry when Zod validation fails.
 */
export async function invokeStructuredBedrock<T>(
  params: StructuredBedrockParams<T>
): Promise<StructuredBedrockOutput<T>> {
  const modelId = params.modelId || DEFAULT_BEDROCK_MODEL_ID;
  const client = params.client || getDefaultClient(params.region);
  const temperature = typeof params.temperature === 'number' ? params.temperature : 0.1;

  const startedAt = Date.now();
  let totalUsage: BedrockUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

  const firstResponse = (await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: params.systemPrompt }],
      messages: [{ role: 'user', content: [{ text: params.userPrompt }] }],
      inferenceConfig: {
        maxTokens: params.maxTokens,
        temperature
      }
    })
  )) as ConverseResponseLike;

  const first = extractTextAndUsage(firstResponse);
  totalUsage = addUsage(totalUsage, first.usage);

  const firstParsed = parseWithZodSchema(first.text, params.schema);
  if (firstParsed.ok) {
    return {
      data: firstParsed.data,
      modelId,
      usage: totalUsage,
      latencyMs: Date.now() - startedAt
    };
  }

  const retryResponse = (await client.send(
    new ConverseCommand({
      modelId,
      system: [{ text: params.systemPrompt }],
      messages: [
        { role: 'user', content: [{ text: params.userPrompt }] },
        { role: 'assistant', content: [{ text: first.text || '{}' }] },
        {
          role: 'user',
          content: [
            {
              text: `Your previous JSON failed schema validation with this error:\n${firstParsed.error}\n\nReturn ONLY a single corrected valid JSON object.`
            }
          ]
        }
      ],
      inferenceConfig: {
        maxTokens: params.maxTokens,
        temperature
      }
    })
  )) as ConverseResponseLike;

  const second = extractTextAndUsage(retryResponse);
  totalUsage = addUsage(totalUsage, second.usage);

  const secondParsed = parseWithZodSchema(second.text, params.schema);
  if (secondParsed.ok) {
    return {
      data: secondParsed.data,
      modelId,
      usage: totalUsage,
      latencyMs: Date.now() - startedAt
    };
  }

  throw new InvalidAiOutputError(
    `Bedrock structured response failed Zod validation after retry: ${secondParsed.error}`,
    second.text
  );
}

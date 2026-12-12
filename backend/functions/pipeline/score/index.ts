import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { buildUserPrompt } from '../../../shared/ai/prompts.js';
import { scoreCv } from '../../../shared/ai/bedrock-client.js';
import { emitPipelineMetric } from '../../../shared/monitoring/emf.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || '';

const defaultS3 = new S3Client({ region });

export interface ScoreEvent {
  applicationId: string;
  jobId: string;
  candidateId: string;
  companyId: string;
  bucketName?: string;
  sanitizedS3Key: string;
}

export interface ScoreDeps {
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  bedrockClient?: { send: (cmd: unknown) => Promise<unknown> };
  tableName?: string;
  bucketName?: string;
  modelId?: string;
}

export async function scoreApplication(event: ScoreEvent, deps: ScoreDeps = {}) {
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = event.bucketName || deps.bucketName || QUARANTINE_BUCKET;

  const [s3Res, jobRes] = await Promise.all([
    s3.send(new GetObjectCommand({ Bucket: bucketName, Key: event.sanitizedS3Key })),
    ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `JOB#${event.jobId}`, SK: 'METADATA' } }))
  ]);

  const body = s3Res.Body as { transformToString?: () => Promise<string> } | undefined;
  if (!body || typeof body.transformToString !== 'function') {
    throw new Error(`Unable to read sanitized CV text from ${event.sanitizedS3Key}`);
  }
  const sanitizedCvText = await body.transformToString();
  const job = (jobRes.Item || {}) as Record<string, unknown>;

  const reqText = Array.isArray(job.requirements)
    ? (job.requirements as string[]).filter(Boolean).join('\n- ')
    : typeof job.requirements === 'string'
    ? job.requirements
    : '';
  const benefitsText = Array.isArray(job.benefits)
    ? (job.benefits as string[]).filter(Boolean).join('\n- ')
    : '';
  const combinedJobDescription = [
    typeof job.description === 'string' ? job.description : '',
    reqText ? `Yêu cầu ứng viên:\n- ${reqText}` : '',
    benefitsText ? `Quyền lợi:\n- ${benefitsText}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');

  const userPrompt = buildUserPrompt(
    {
      jobTitle: String(job.title || 'Unknown Role'),
      department: typeof job.department === 'string' ? job.department : undefined,
      experienceLevel: typeof job.experienceLevel === 'string' ? job.experienceLevel : undefined,
      techStack: Array.isArray(job.skills)
        ? (job.skills as string[])
        : Array.isArray(job.techStack)
        ? (job.techStack as string[])
        : [],
      jobDescriptionText: combinedJobDescription
    },
    sanitizedCvText
  );

  const scored = await scoreCv({
    userPrompt,
    modelId: deps.modelId,
    region,
    client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
  });

  return {
    ...event,
    evaluation: scored.evaluation,
    modelUsed: scored.modelId,
    tokenUsage: scored.usage,
    latencyMs: scored.latencyMs
  };
}

export const handler = async (event: ScoreEvent) => {
  try {
    const result = await scoreApplication(event);
    emitPipelineMetric({
      BedrockLatencyMs: Number(result.latencyMs || 0),
      BedrockTokensTotal: Number(result.tokenUsage?.totalTokens || 0)
    }, { applicationId: event.applicationId }, 'BedrockScore');
    return result;
  } catch (error) {
    emitPipelineMetric({ StageErrorCount: 1 }, { errorName: error instanceof Error ? error.name : 'UnknownError' }, 'BedrockScore');
    throw error;
  }
};

import type { APIGatewayProxyEvent, APIGatewayProxyResult, SQSBatchResponse, SQSEvent } from 'aws-lambda';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  DetectDocumentTextCommand,
  GetDocumentTextDetectionCommand,
  StartDocumentTextDetectionCommand,
  TextractClient
} from '@aws-sdk/client-textract';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import {
  requireActiveAuth,
  assertPermission,
  assertCandidateOwnership,
  AuthError
} from '../../../shared/tenant-guard.js';
import { aggregateLines, type TextractBlockLike } from '../../../shared/ai/textract-utils.js';
import { redactPii } from '../../../shared/ai/pii-redactor.js';
import { invokeStructuredBedrock } from '../../../shared/ai/bedrock-client.js';
import {
  CandidateJobMatchSchema,
  GeneralCvAnalysisSchema,
  JobSpecificOptimizationSchema,
  SingleBlockRewriteSchema,
  StructuredCvDocumentSchema,
  type CandidateJobMatchResult,
  type GeneralCvAnalysisResult,
  type JobSpecificOptimizationResult,
  type RecommendationItem,
  type StructuredCvDocument
} from '../../../shared/ai/cv-assistant-schema.js';
import {
  CANDIDATE_JOB_MATCH_SYSTEM_PROMPT,
  CV_STRUCTURER_SYSTEM_PROMPT,
  GENERAL_CV_ANALYSIS_SYSTEM_PROMPT,
  JOB_CV_OPTIMIZE_SYSTEM_PROMPT,
  MICRO_REWRITE_SYSTEM_PROMPT,
  buildCandidateMatchUserPrompt,
  buildCvStructurerUserPrompt,
  buildGeneralAnalysisUserPrompt,
  buildJobOptimizeUserPrompt,
  buildMicroRewriteUserPrompt,
  normalizeJobForMatching,
  parsePlainTextToStructuredCv
} from '../../../shared/ai/cv-assistant-prompts.js';
import {
  hasUnfilledPlaceholders,
  validateAndSanitizeRecommendations,
  validateSingleRewriteFidelity
} from '../../../shared/ai/grounding-validator.js';
import {
  buildPlainTextFromStructuredCv,
  renderStructuredCvToPdfBuffer
} from '../../../shared/cv/pdf-renderer.js';
import { compareStructuredCvs } from '../../../shared/cv/version-diff.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || 'cv-portal-dev-quarantine-145443242997';
const WS_API_ENDPOINT = process.env.WS_API_ENDPOINT || '';

const defaultS3 = new S3Client({ region });
const defaultTextract = new TextractClient({ region });
const defaultSqs = new SQSClient({ region });
const CV_ANALYSIS_QUEUE_URL = process.env.CV_ANALYSIS_QUEUE_URL || '';
const CV_ANALYSIS_MAX_RECEIVE_COUNT = 3;

export interface CvAssistantDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  textractClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  bedrockClient?: { send: (cmd: unknown) => Promise<unknown> };
  sqsClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  analysisQueueUrl?: string;
  tableName?: string;
  bucketName?: string;
  presignUrlFn?: (client: unknown, cmd: unknown, opts: { expiresIn: number }) => Promise<string>;
}

const DAILY_QUOTA_LIMITS = {
  ANALYZE: 10,
  MATCH: 20,
  OPTIMIZE: 10
} as const;

type QuotaType = keyof typeof DAILY_QUOTA_LIMITS;

class QuotaExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

async function assertAiQuotaAvailable(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  userId: string,
  quotaType: QuotaType
): Promise<void> {
  const limit = DAILY_QUOTA_LIMITS[quotaType];
  const dayKey = new Date().toISOString().slice(0, 10);
  const field = `${quotaType.toLowerCase()}Count`;

  const res = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `USER#${userId}`, SK: `AI_QUOTA#${dayKey}` }
    })
  );
  const used = Number((res.Item as Record<string, unknown> | undefined)?.[field] || 0);
  if (used >= limit) {
    throw new QuotaExceededError(
      `Bạn đã đạt giới hạn ${limit} lượt ${quotaType} trong ngày hôm nay (BR-AI-01). Vui lòng thử lại vào ngày mai.`
    );
  }
}

async function consumeAiQuota(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  userId: string,
  quotaType: QuotaType
): Promise<number> {
  const limit = DAILY_QUOTA_LIMITS[quotaType];
  const dayKey = new Date().toISOString().slice(0, 10);
  const ttl = Math.floor(Date.now() / 1000) + 7 * 86400;
  const field = `${quotaType.toLowerCase()}Count`;

  try {
    const res = await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${userId}`, SK: `AI_QUOTA#${dayKey}` },
        UpdateExpression: `SET #f = if_not_exists(#f, :zero) + :one, expire_at = :ttl`,
        ConditionExpression: 'attribute_not_exists(#f) OR #f < :lim',
        ExpressionAttributeNames: { '#f': field },
        ExpressionAttributeValues: {
          ':zero': 0,
          ':one': 1,
          ':lim': limit,
          ':ttl': ttl
        },
        ReturnValues: 'ALL_NEW'
      })
    );
    const used = Number((res.Attributes as Record<string, unknown> | undefined)?.[field] || 1);
    return Math.max(0, limit - used);
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
      throw new QuotaExceededError(
        `Bạn đã đạt giới hạn ${limit} lượt ${quotaType} trong ngày hôm nay (BR-AI-01). Vui lòng thử lại vào ngày mai.`
      );
    }
    throw err;
  }
}

const wsClientCache = new Map<string, ApiGatewayManagementApiClient>();

function getWsClient(endpoint: string): ApiGatewayManagementApiClient {
  let client = wsClientCache.get(endpoint);
  if (!client) {
    client = new ApiGatewayManagementApiClient({ endpoint });
    wsClientCache.set(endpoint, client);
  }
  return client;
}

function isGoneWsError(err: unknown): boolean {
  const e = err as { name?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'GoneException' || e?.statusCode === 410 || e?.$metadata?.httpStatusCode === 410;
}

async function pushCvTaskWsEvent(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  userId: string,
  payload: Record<string, unknown>
) {
  if (!WS_API_ENDPOINT) return;
  try {
    const wsClient = getWsClient(WS_API_ENDPOINT);
    const res = await ddb.send(
      new QueryCommand({
        TableName: tableName,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :p)',
        ExpressionAttributeValues: { ':pk': `WSUSER#${userId}`, ':p': 'CONN#' }
      })
    );
    const conns = ((res.Items as Array<Record<string, unknown>>) || [])
      .map((i) => String(i.connectionId || ''))
      .filter(Boolean);
    if (conns.length === 0) return;

    const data = Buffer.from(
      JSON.stringify({
        type: 'CV_AI_TASK_STATUS',
        ...payload,
        at: new Date().toISOString()
      })
    );
    await Promise.all(
      conns.map((cid) =>
        wsClient.send(new PostToConnectionCommand({ ConnectionId: cid, Data: data })).catch(async (err: unknown) => {
          if (isGoneWsError(err)) {
            await Promise.allSettled([
              ddb.send(new DeleteCommand({ TableName: tableName, Key: { PK: `WSCONN#${cid}`, SK: 'METADATA' } })),
              ddb.send(new DeleteCommand({ TableName: tableName, Key: { PK: `WSCONN_COMP#${cid}`, SK: 'METADATA' } }))
            ]);
          }
        })
      )
    );
  } catch {
    // Non-blocking best effort
  }
}

async function readS3Json<T>(
  s3: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  bucketName: string,
  key: string
): Promise<T | null> {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: bucketName, Key: key }));
    const body = res.Body as { transformToString?: () => Promise<string> } | undefined;
    if (!body || typeof body.transformToString !== 'function') return null;
    const raw = await body.transformToString();
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeS3Json(
  s3: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  bucketName: string,
  key: string,
  data: unknown
): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: JSON.stringify(data),
      ContentType: 'application/json; charset=utf-8'
    })
  );
}

async function extractTextFromPdfS3(
  textract: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  bucketName: string,
  s3Key: string
): Promise<{ text: string; avgConfidence: number }> {
  try {
    const syncRes = await textract.send(
      new DetectDocumentTextCommand({
        Document: { S3Object: { Bucket: bucketName, Name: s3Key } }
      })
    );
    const blocks = Array.isArray(syncRes.Blocks) ? (syncRes.Blocks as TextractBlockLike[]) : [];
    const agg = aggregateLines(blocks);
    return { text: agg.text, avgConfidence: agg.avgConfidence };
  } catch {
    // Fallback for multi-page PDFs using async StartDocumentTextDetection + short poll
    const startRes = await textract.send(
      new StartDocumentTextDetectionCommand({
        DocumentLocation: { S3Object: { Bucket: bucketName, Name: s3Key } }
      })
    );
    const jobId = String(startRes.JobId || '');
    if (!jobId) throw new Error('Không thể khởi tạo Textract OCR cho tệp PDF.');

    for (let attempt = 0; attempt < 8; attempt += 1) {
      await new Promise((r) => setTimeout(r, 1500));
      const pollRes = await textract.send(new GetDocumentTextDetectionCommand({ JobId: jobId }));
      const status = String(pollRes.JobStatus || '');
      if (status === 'SUCCEEDED') {
        const allBlocks: TextractBlockLike[] = Array.isArray(pollRes.Blocks)
          ? [...(pollRes.Blocks as TextractBlockLike[])]
          : [];
        let nextToken = typeof pollRes.NextToken === 'string' ? pollRes.NextToken : undefined;
        let pageReads = 0;
        while (nextToken && pageReads < 20) {
          pageReads += 1;
          const nextPage = await textract.send(
            new GetDocumentTextDetectionCommand({ JobId: jobId, NextToken: nextToken })
          );
          if (Array.isArray(nextPage.Blocks)) {
            allBlocks.push(...(nextPage.Blocks as TextractBlockLike[]));
          }
          nextToken = typeof nextPage.NextToken === 'string' ? nextPage.NextToken : undefined;
        }
        const agg = aggregateLines(allBlocks);
        return { text: agg.text, avgConfidence: agg.avgConfidence };
      }
      if (status === 'FAILED') {
        throw new Error(`Textract thất bại: ${String(pollRes.StatusMessage || '')}`);
      }
    }
    throw new Error('Textract xử lý tệp PDF quá thời gian chờ.');
  }
}

async function getRealCandidateIdentity(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  userId: string,
  fallbackEmail: string,
  fallbackName?: string
) {
  const res = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
    })
  );
  const profile = (res.Item || {}) as Record<string, unknown>;
  return {
    fullName: String(profile.fullName || fallbackName || fallbackEmail.split('@')[0] || 'Ứng viên'),
    email: String(profile.email || fallbackEmail || ''),
    phone: typeof profile.phone === 'string' ? profile.phone : '',
    location: typeof profile.location === 'string' ? profile.location : ''
  };
}

async function ensureCvVersionStructured(
  cvId: string,
  versionId: string,
  userId: string,
  userRole: string,
  userEmail: string,
  userFullName: string | undefined,
  deps: CvAssistantDeps,
  options?: { skipAiStructuring?: boolean }
): Promise<{
  cvItem: Record<string, unknown>;
  versionItem: Record<string, unknown>;
  structuredDoc: StructuredCvDocument;
}> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const textract =
    deps.textractClient || (defaultTextract as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;

  const [cvRes, verRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${userId}`, SK: `CV#${cvId}` } })),
    ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `CV#${cvId}`, SK: `VER#${versionId}` } }))
  ]);

  let cvItem = cvRes.Item as Record<string, unknown> | undefined;
  let versionItem = verRes.Item as Record<string, unknown> | undefined;

  if (!cvItem && userRole !== 'super_admin') {
    // Check if CV exists under another owner to return 403 rather than 404
    if (versionItem && versionItem.userId && versionItem.userId !== userId) {
      throw new AuthError('Bạn không có quyền truy cập hồ sơ CV của người dùng khác.', 403, 'FORBIDDEN');
    }
    throw new Error(`NOT_FOUND:Không tìm thấy CV ${cvId}`);
  }

  if (versionItem && versionItem.userId && userRole !== 'super_admin' && versionItem.userId !== userId) {
    throw new AuthError('Bạn không có quyền truy cập hồ sơ CV của người dùng khác.', 403, 'FORBIDDEN');
  }

  if (!cvItem) {
    throw new Error(`NOT_FOUND:Không tìm thấy CV ${cvId}`);
  }

  if (!versionItem) {
    throw new Error(`NOT_FOUND:Không tìm thấy phiên bản ${versionId} của CV ${cvId}`);
  }

  if (typeof versionItem.structuredJsonS3Key === 'string' && versionItem.structuredJsonS3Key) {
    const existingDoc = await readS3Json<StructuredCvDocument>(s3, bucketName, versionItem.structuredJsonS3Key);
    if (existingDoc) {
      return { cvItem, versionItem, structuredDoc: existingDoc };
    }
  }

  // Need to extract and structure from PDF S3 key
  const pdfKey = String(versionItem.pdfS3Key || cvItem.originalS3Key || cvItem.s3Key || '');
  if (!pdfKey) {
    throw new Error('Không tìm thấy tệp PDF nguồn để bóc tách nội dung.');
  }

  // Verify %PDF- magic bytes before Textract
  const headerRes = await s3.send(
    new GetObjectCommand({ Bucket: bucketName, Key: pdfKey, Range: 'bytes=0-31' })
  );
  const body = headerRes.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
  if (body && typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    if (!Buffer.from(bytes).toString('ascii').startsWith('%PDF-')) {
      throw new Error('Tệp CV không đúng định dạng PDF hợp lệ (%PDF-).');
    }
  }

  const { text } = await extractTextFromPdfS3(textract, bucketName, pdfKey);
  const identity = await getRealCandidateIdentity(ddb, tableName, String(cvItem.userId), userEmail, userFullName);
  const redacted = redactPii(text, {
    candidateName: identity.fullName,
    email: identity.email,
    phone: identity.phone
  });

  let structuredDoc: StructuredCvDocument;
  if (options?.skipAiStructuring) {
    structuredDoc = parsePlainTextToStructuredCv(redacted.text);
  } else {
    try {
      const structuredRes = await invokeStructuredBedrock({
        systemPrompt: CV_STRUCTURER_SYSTEM_PROMPT,
        userPrompt: buildCvStructurerUserPrompt(redacted.text),
        schema: StructuredCvDocumentSchema,
        maxTokens: 4096,
        temperature: 0.0,
        region,
        client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
      });
      structuredDoc = structuredRes.data;
    } catch {
      structuredDoc = parsePlainTextToStructuredCv(redacted.text);
    }
  }

  const structuredJsonS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${versionId}.json`;
  const sanitizedTextS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${versionId}.txt`;

  await Promise.all([
    writeS3Json(s3, bucketName, structuredJsonS3Key, structuredDoc),
    s3.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: sanitizedTextS3Key,
        Body: redacted.text,
        ContentType: 'text/plain; charset=utf-8'
      })
    )
  ]);

  const now = new Date().toISOString();
  await Promise.all([
    ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `CV#${cvId}`, SK: `VER#${versionId}` },
        UpdateExpression:
          'SET structuredJsonS3Key = :jkey, sanitizedTextS3Key = :tkey, updatedAt = :now',
        ExpressionAttributeValues: {
          ':jkey': structuredJsonS3Key,
          ':tkey': sanitizedTextS3Key,
          ':now': now
        }
      })
    ),
    ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${cvItem.userId}`, SK: `CV#${cvId}` },
        UpdateExpression: 'SET parseStatus = :ready, updatedAt = :now',
        ExpressionAttributeValues: {
          ':ready': 'READY',
          ':now': now
        }
      })
    )
  ]);

  versionItem = { ...versionItem, structuredJsonS3Key, sanitizedTextS3Key };
  cvItem = { ...cvItem, parseStatus: 'READY' };
  return { cvItem, versionItem, structuredDoc };
}

interface CvAnalysisTaskMessage {
  taskType?: 'GENERAL_ANALYSIS' | 'JOB_OPTIMIZE';
  taskId: string;
  cvId: string;
  versionId: string;
  userId: string;
  jobId?: string;
  optId?: string;
}

async function markCvAnalysisTaskFailed(
  task: CvAnalysisTaskMessage,
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string
): Promise<void> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `CV#${task.cvId}`, SK: `ANALYSIS_TASK#${task.versionId}` },
        UpdateExpression: 'SET #status = :failed, errorMessage = :message, updatedAt = :now',
        ConditionExpression: 'analysisId = :taskId AND #status = :processing',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':failed': 'FAILED',
          ':processing': 'PROCESSING',
          ':taskId': task.taskId,
          ':message': 'Không thể phân tích CV lúc này. Vui lòng thử lại.',
          ':now': new Date().toISOString()
        }
      })
    );
    await pushCvTaskWsEvent(ddb, tableName, task.userId, {
      taskType: 'GENERAL_ANALYSIS',
      cvId: task.cvId,
      versionId: task.versionId,
      status: 'FAILED'
    });
  } catch {
    // A newer task may have replaced this task; do not overwrite it.
  }
}

async function processCvAnalysisTask(task: CvAnalysisTaskMessage, deps: CvAssistantDeps = {}): Promise<void> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const taskRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `CV#${task.cvId}`, SK: `ANALYSIS_TASK#${task.versionId}` },
      ConsistentRead: true
    })
  );
  const taskItem = taskRes.Item as Record<string, unknown> | undefined;
  if (
    !taskItem ||
    taskItem.status !== 'PROCESSING' ||
    taskItem.analysisId !== task.taskId ||
    taskItem.userId !== task.userId
  ) {
    return;
  }

  const { cvItem, structuredDoc } = await ensureCvVersionStructured(
    task.cvId,
    task.versionId,
    task.userId,
    'candidate',
    '',
    undefined,
    deps
  );
  await assertAiQuotaAvailable(ddb, tableName, task.userId, 'ANALYZE');
  const aiRes = await invokeStructuredBedrock({
    systemPrompt: GENERAL_CV_ANALYSIS_SYSTEM_PROMPT,
    userPrompt: buildGeneralAnalysisUserPrompt(structuredDoc),
    schema: GeneralCvAnalysisSchema,
    maxTokens: 4096,
    temperature: 0.15,
    region,
    client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
  });
  await consumeAiQuota(ddb, tableName, task.userId, 'ANALYZE');

  const sanitizedRecs = validateAndSanitizeRecommendations(structuredDoc, aiRes.data.recommendations);
  const finalAnalysis: GeneralCvAnalysisResult = {
    ...aiRes.data,
    recommendations: sanitizedRecs
  };
  const analysisS3Key = `cv-artifacts/vault/${cvItem.userId}/${task.cvId}/analysis_${task.versionId}.json`;
  await writeS3Json(s3, bucketName, analysisS3Key, finalAnalysis);

  const now = new Date().toISOString();
  const decisionMap: Record<string, unknown> = {};
  for (const rec of sanitizedRecs) {
    decisionMap[rec.recommendationId] = { status: 'PENDING', rewriteCount: 0 };
  }

  await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        PK: `CV#${task.cvId}`,
        SK: `ANALYSIS#${task.versionId}`,
        entityType: 'CV_ANALYSIS',
        analysisId: task.taskId,
        cvId: task.cvId,
        versionId: task.versionId,
        userId: task.userId,
        status: 'COMPLETED',
        overallQualityScore: finalAnalysis.overallQualityScore,
        qualityLevel: finalAnalysis.qualityLevel,
        analysisS3Key,
        decisionMap,
        modelUsed: aiRes.modelId,
        tokenUsage: aiRes.usage,
        latencyMs: aiRes.latencyMs,
        createdAt: now,
        updatedAt: now
      }
    })
  );
  await ddb.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { PK: `CV#${task.cvId}`, SK: `ANALYSIS_TASK#${task.versionId}` },
      UpdateExpression: 'SET #status = :completed, decisionMap = :decisionMap, updatedAt = :now REMOVE errorMessage',
      ConditionExpression: 'analysisId = :taskId AND #status = :processing',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':processing': 'PROCESSING',
        ':taskId': task.taskId,
        ':decisionMap': decisionMap,
        ':now': now
      }
    })
  );
  await pushCvTaskWsEvent(ddb, tableName, task.userId, {
    taskType: 'GENERAL_ANALYSIS',
    cvId: task.cvId,
    versionId: task.versionId,
    status: 'COMPLETED',
    score: finalAnalysis.overallQualityScore
  });
}

async function markJobOptimizeTaskFailed(
  task: CvAnalysisTaskMessage,
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  errorMessage = 'Không thể tạo đề xuất tối ưu CV lúc này. Vui lòng thử lại.'
): Promise<void> {
  if (!task.jobId || !task.optId) return;
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `CV#${task.cvId}`, SK: `OPTIMIZE#${task.jobId}#${task.optId}` },
        UpdateExpression: 'SET #status = :failed, errorMessage = :message, updatedAt = :now',
        ConditionExpression: 'optId = :optId AND #status = :processing',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':failed': 'FAILED',
          ':processing': 'PROCESSING',
          ':optId': task.optId,
          ':message': errorMessage,
          ':now': new Date().toISOString()
        }
      })
    );
    await pushCvTaskWsEvent(ddb, tableName, task.userId, {
      taskType: 'JOB_OPTIMIZE',
      cvId: task.cvId,
      versionId: task.versionId,
      jobId: task.jobId,
      optId: task.optId,
      status: 'FAILED'
    });
  } catch {
    // A newer task or terminal state already exists; do not overwrite it.
  }
}

async function processJobOptimizeTask(task: CvAnalysisTaskMessage, deps: CvAssistantDeps = {}): Promise<void> {
  if (!task.jobId || !task.optId) return;
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const optKey = { PK: `CV#${task.cvId}`, SK: `OPTIMIZE#${task.jobId}#${task.optId}` };

  const taskRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: optKey,
      ConsistentRead: true
    })
  );
  const taskItem = taskRes.Item as Record<string, unknown> | undefined;
  if (
    !taskItem ||
    taskItem.status !== 'PROCESSING' ||
    taskItem.optId !== task.optId ||
    taskItem.userId !== task.userId
  ) {
    return;
  }

  const jobRes = await ddb.send(
    new GetCommand({ TableName: tableName, Key: { PK: `JOB#${task.jobId}`, SK: 'METADATA' } })
  );
  const job = jobRes.Item as Record<string, unknown> | undefined;
  if (!job) {
    await markJobOptimizeTaskFailed(task, ddb, tableName, 'Không tìm thấy tin tuyển dụng mục tiêu.');
    return;
  }
  const normalizedJob = normalizeJobForMatching(job);

  const { cvItem, structuredDoc } = await ensureCvVersionStructured(
    task.cvId,
    task.versionId,
    task.userId,
    'candidate',
    '',
    undefined,
    deps,
    { skipAiStructuring: true }
  );

  const matchSk = `CV_MATCH#${task.jobId}#${task.cvId}#${task.versionId}`;
  const matchRes = await ddb.send(
    new GetCommand({ TableName: tableName, Key: { PK: `USER#${task.userId}`, SK: matchSk } })
  );
  const matchItem = matchRes.Item as Record<string, unknown> | undefined;
  let matchResult: CandidateJobMatchResult | null = null;
  if (matchItem?.resultS3Key) {
    matchResult = await readS3Json<CandidateJobMatchResult>(s3, bucketName, String(matchItem.resultS3Key));
  }
  if (!matchResult) {
    await markJobOptimizeTaskFailed(
      task,
      ddb,
      tableName,
      'Vui lòng chạy Khớp CV bằng AI với vị trí này trước khi tạo đề xuất tối ưu.'
    );
    return;
  }

  await assertAiQuotaAvailable(ddb, tableName, task.userId, 'OPTIMIZE');

  const aiRes = await invokeStructuredBedrock({
    systemPrompt: JOB_CV_OPTIMIZE_SYSTEM_PROMPT,
    userPrompt: buildJobOptimizeUserPrompt(structuredDoc, normalizedJob, matchResult),
    schema: JobSpecificOptimizationSchema,
    maxTokens: 4096,
    temperature: 0.2,
    region,
    client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
  });
  await consumeAiQuota(ddb, tableName, task.userId, 'OPTIMIZE');

  const sanitizedRecs = validateAndSanitizeRecommendations(structuredDoc, aiRes.data.recommendations);
  const finalOpt: JobSpecificOptimizationResult = {
    ...aiRes.data,
    targetJobId: task.jobId,
    recommendations: sanitizedRecs
  };

  const proposalS3Key = `cv-artifacts/vault/${cvItem.userId}/${task.cvId}/optimize_${task.jobId}_${task.optId}.json`;
  await writeS3Json(s3, bucketName, proposalS3Key, finalOpt);

  const now = new Date().toISOString();
  const decisionMap: Record<string, unknown> = {};
  for (const rec of sanitizedRecs) {
    decisionMap[rec.recommendationId] = {
      status: 'PENDING',
      rewriteCount: 0
    };
  }

  await ddb.send(
    new UpdateCommand({
      TableName: tableName,
      Key: optKey,
      UpdateExpression:
        'SET #status = :completed, proposalS3Key = :proposalS3Key, decisionMap = :decisionMap, modelUsed = :modelUsed, tokenUsage = :tokenUsage, latencyMs = :latencyMs, updatedAt = :now REMOVE errorMessage',
      ConditionExpression: 'optId = :optId AND #status = :processing',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':processing': 'PROCESSING',
        ':optId': task.optId,
        ':proposalS3Key': proposalS3Key,
        ':decisionMap': decisionMap,
        ':modelUsed': aiRes.modelId,
        ':tokenUsage': aiRes.usage,
        ':latencyMs': aiRes.latencyMs,
        ':now': now
      }
    })
  );

  await pushCvTaskWsEvent(ddb, tableName, task.userId, {
    taskType: 'JOB_OPTIMIZE',
    cvId: task.cvId,
    versionId: task.versionId,
    jobId: task.jobId,
    optId: task.optId,
    status: 'COMPLETED'
  });
}

export async function handleCvAnalysisWorker(event: SQSEvent, deps: CvAssistantDeps = {}): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchResponse['batchItemFailures'] = [];
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  for (const record of event.Records) {
    let task: CvAnalysisTaskMessage;
    try {
      const parsed = JSON.parse(record.body) as Partial<CvAnalysisTaskMessage>;
      if (!parsed.taskId || !parsed.cvId || !parsed.versionId || !parsed.userId) {
        batchItemFailures.push({ itemIdentifier: record.messageId });
        continue;
      }
      if (parsed.taskType === 'JOB_OPTIMIZE' && (!parsed.jobId || !parsed.optId)) {
        batchItemFailures.push({ itemIdentifier: record.messageId });
        continue;
      }
      task = parsed as CvAnalysisTaskMessage;
    } catch {
      batchItemFailures.push({ itemIdentifier: record.messageId });
      continue;
    }

    const receiveCount = Number(record.attributes.ApproximateReceiveCount || 1);
    try {
      if (task.taskType === 'JOB_OPTIMIZE') {
        await processJobOptimizeTask(task, deps);
      } else {
        await processCvAnalysisTask(task, deps);
      }
    } catch (error) {
      const isQuotaFailure = error instanceof QuotaExceededError;
      if (isQuotaFailure || receiveCount >= CV_ANALYSIS_MAX_RECEIVE_COUNT) {
        if (task.taskType === 'JOB_OPTIMIZE') {
          await markJobOptimizeTaskFailed(
            task,
            ddb,
            tableName,
            isQuotaFailure ? error.message : undefined
          );
        } else {
          await markCvAnalysisTaskFailed(task, ddb, tableName);
        }
      }
      if (!isQuotaFailure) {
        batchItemFailures.push({ itemIdentifier: record.messageId });
      }
    }
  }
  return { batchItemFailures };
}

export async function handleCvAssistant(
  event: APIGatewayProxyEvent,
  deps: CvAssistantDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const signUrl =
    deps.presignUrlFn ||
    ((client: unknown, cmd: unknown, opts: { expiresIn: number }) =>
      getSignedUrl(client as S3Client, cmd as GetObjectCommand, opts));

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};
  const queryParams = event.queryStringParameters || {};

  try {
    const user = await requireActiveAuth(event, ddb, tableName);
    if (user.platformRole !== 'super_admin') {
      assertPermission(user, 'candidate:cv_vault');
    }

    // Extract cvId or jobId from path
    const cvIdMatch = path.match(/\/cvs\/([^/]+)/);
    const cvId = pathParams.cvId || (cvIdMatch ? cvIdMatch[1] : '');

    // 1. GET /api/v1/cvs/{cvId}
    if (method === 'GET' && cvId && path.endsWith(`/cvs/${cvId}`)) {
      const [cvRes, versionsRes] = await Promise.all([
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: { ':pk': `CV#${cvId}`, ':prefix': 'VER#v' },
            ScanIndexForward: false
          })
        )
      ]);
      const cvItem = cvRes.Item as Record<string, unknown> | undefined;
      if (!cvItem) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }
      assertCandidateOwnership(user, String(cvItem.userId || user.userId));
      const versions = (versionsRes.Items as Array<Record<string, unknown>>) || [];
      const latestVer = versions[0];
      let downloadUrl: string | null = null;
      if (latestVer?.pdfS3Key) {
        downloadUrl = await signUrl(
          s3,
          new GetObjectCommand({ Bucket: bucketName, Key: String(latestVer.pdfS3Key) }),
          { expiresIn: 300 }
        );
      }
      return successResponse({ cv: cvItem, versions, downloadUrl });
    }

    // 2. POST /api/v1/cvs/{cvId}/parse
    if (method === 'POST' && cvId && path.endsWith('/parse')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const versionId = String(body.versionId || 'v0001');
      const { cvItem, versionItem, structuredDoc } = await ensureCvVersionStructured(
        cvId,
        versionId,
        user.userId,
        user.platformRole,
        user.email,
        user.fullName,
        deps
      );
      return successResponse({ cv: cvItem, version: versionItem, structuredDocument: structuredDoc });
    }

    // 3. GET /api/v1/cvs/{cvId}/analysis
    if (method === 'GET' && cvId && path.endsWith('/analysis')) {
      const versionId = String(queryParams.versionId || 'v0001');
      const [analysisRes, taskRes] = await Promise.all([
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `CV#${cvId}`, SK: `ANALYSIS#${versionId}` },
            ConsistentRead: true
          })
        ),
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `CV#${cvId}`, SK: `ANALYSIS_TASK#${versionId}` },
            ConsistentRead: true
          })
        )
      ]);
      const item = analysisRes.Item as Record<string, unknown> | undefined;
      const task = taskRes.Item as Record<string, unknown> | undefined;
      const ownedItem = item || task;
      if (!ownedItem) {
        return errorResponse('NOT_FOUND', 'Chưa có kết quả phân tích cho phiên bản CV này.', 404);
      }
      assertCandidateOwnership(user, String(ownedItem.userId || ''));
      if (task?.status === 'PROCESSING' || task?.status === 'FAILED') {
        return successResponse({
          cvId,
          versionId,
          analysisId: task.analysisId,
          status: task.status,
          errorMessage: task.errorMessage || null,
          decisionMap: task.decisionMap || item?.decisionMap || {},
          analysis: null
        });
      }
      if (!item) {
        return errorResponse('NOT_FOUND', 'Chưa có kết quả phân tích cho phiên bản CV này.', 404);
      }
      const fullAnalysis = item.analysisS3Key
        ? await readS3Json<GeneralCvAnalysisResult>(s3, bucketName, String(item.analysisS3Key))
        : null;
      return successResponse({
        analysisId: item.analysisId,
        cvId,
        versionId,
        status: item.status || 'COMPLETED',
        decisionMap: item.decisionMap || {},
        analysis: fullAnalysis
      });
    }

    // 4. POST /api/v1/cvs/{cvId}/analyze
    if (method === 'POST' && cvId && path.endsWith('/analyze')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const versionId = String(body.versionId || 'v0001');
      const forceRefresh = Boolean(body.forceRefresh);
      const [cvRes, versionRes] = await Promise.all([
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })),
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `CV#${cvId}`, SK: `VER#${versionId}` } }))
      ]);
      const cvItem = cvRes.Item as Record<string, unknown> | undefined;
      const versionItem = versionRes.Item as Record<string, unknown> | undefined;
      if (!cvItem) return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      if (!versionItem) return errorResponse('NOT_FOUND', `Không tìm thấy phiên bản ${versionId} của CV ${cvId}`, 404);
      assertCandidateOwnership(user, String(cvItem.userId || user.userId));
      if (versionItem.userId) assertCandidateOwnership(user, String(versionItem.userId));

      const analysisKey = { PK: `CV#${cvId}`, SK: `ANALYSIS#${versionId}` };
      const cachedRes = await ddb.send(new GetCommand({ TableName: tableName, Key: analysisKey, ConsistentRead: true }));
      const cached = cachedRes.Item as Record<string, unknown> | undefined;
      if (cached) assertCandidateOwnership(user, String(cached.userId || cvItem.userId || ''));
      if (!forceRefresh && cached?.status === 'COMPLETED' && cached.analysisS3Key) {
        const cachedJson = await readS3Json<GeneralCvAnalysisResult>(s3, bucketName, String(cached.analysisS3Key));
        if (cachedJson) {
          return successResponse({
            cvId,
            versionId,
            analysisId: cached.analysisId,
            status: 'COMPLETED',
            cached: true,
            decisionMap: cached.decisionMap || {},
            analysis: cachedJson
          });
        }
      }

      const taskKey = { PK: `CV#${cvId}`, SK: `ANALYSIS_TASK#${versionId}` };
      const activeTaskRes = await ddb.send(new GetCommand({ TableName: tableName, Key: taskKey, ConsistentRead: true }));
      const activeTask = activeTaskRes.Item as Record<string, unknown> | undefined;
      if (activeTask) assertCandidateOwnership(user, String(activeTask.userId || ''));
      if (activeTask?.status === 'PROCESSING') {
        return successResponse({
          cvId,
          versionId,
          analysisId: activeTask.analysisId,
          status: 'PROCESSING',
          cached: false,
          decisionMap: activeTask.decisionMap || {},
          analysis: null
        }, undefined, 202);
      }

      await assertAiQuotaAvailable(ddb, tableName, user.userId, 'ANALYZE');
      const taskId = `ana_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const now = new Date().toISOString();
      const task: CvAnalysisTaskMessage = { taskId, cvId, versionId, userId: user.userId };
      try {
        await ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              ...taskKey,
              entityType: 'CV_ANALYSIS_TASK',
              analysisId: taskId,
              cvId,
              versionId,
              userId: user.userId,
              status: 'PROCESSING',
              decisionMap: {},
              createdAt: now,
              updatedAt: now
            },
            ConditionExpression: 'attribute_not_exists(PK) OR #status <> :processing',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':processing': 'PROCESSING' }
          })
        );
      } catch (error) {
        const errorName = error && typeof error === 'object' ? String((error as { name?: unknown }).name || '') : '';
        if (errorName !== 'ConditionalCheckFailedException') throw error;
        const concurrentRes = await ddb.send(new GetCommand({ TableName: tableName, Key: taskKey, ConsistentRead: true }));
        const concurrentTask = concurrentRes.Item as Record<string, unknown> | undefined;
        if (concurrentTask?.status !== 'PROCESSING') throw error;
        return successResponse({
          cvId,
          versionId,
          analysisId: concurrentTask.analysisId,
          status: 'PROCESSING',
          cached: false,
          decisionMap: concurrentTask.decisionMap || {},
          analysis: null
        }, undefined, 202);
      }

      const queueUrl = deps.analysisQueueUrl || CV_ANALYSIS_QUEUE_URL;
      if (!queueUrl) {
        await markCvAnalysisTaskFailed(task, ddb, tableName);
        return errorResponse('ANALYSIS_UNAVAILABLE', 'Dịch vụ phân tích CV đang tạm thời không khả dụng.', 503);
      }
      try {
        const sqs = deps.sqsClient || (defaultSqs as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
        await sqs.send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify(task) }));
      } catch {
        await markCvAnalysisTaskFailed(task, ddb, tableName);
        return errorResponse('ANALYSIS_QUEUE_FAILED', 'Không thể xếp hàng yêu cầu phân tích. Vui lòng thử lại.', 503);
      }

      await pushCvTaskWsEvent(ddb, tableName, user.userId, {
        taskType: 'GENERAL_ANALYSIS',
        cvId,
        versionId,
        status: 'PROCESSING'
      });
      return successResponse({
        cvId,
        versionId,
        analysisId: taskId,
        status: 'PROCESSING',
        cached: false,
        decisionMap: {},
        analysis: null
      }, undefined, 202);
    }

    // 5. POST /api/v1/cvs/{cvId}/recommendations/{recId}/action
    if (method === 'POST' && cvId && path.includes('/recommendations/') && path.endsWith('/action')) {
      const recId = pathParams.recId || path.split('/recommendations/')[1]?.split('/')[0] || '';
      if (!event.body || !recId) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu thao tác đề xuất.', 400);
      }

      const body = JSON.parse(event.body) as Record<string, unknown>;
      const sessionType = String(body.sessionType || 'GENERAL_ANALYSIS');
      const versionId = String(body.versionId || 'v0001');
      const jobId = String(body.jobId || '');
      const optId = String(body.optId || body.sessionId || '');
      const action = String(body.action || '').toUpperCase();
      const editedContent = typeof body.editedContent === 'string' ? body.editedContent : undefined;
      const candidateFactConfirmed = Boolean(body.candidateFactConfirmed);
      const rewriteInstruction = typeof body.rewriteInstruction === 'string' ? body.rewriteInstruction : undefined;

      if (!['ACCEPT', 'REJECT', 'MANUAL_EDIT', 'REQUEST_REWRITE'].includes(action)) {
        return errorResponse('BAD_REQUEST', `Hành động không hợp lệ: ${action}`, 400);
      }

      const sessionKey =
        sessionType === 'JOB_OPTIMIZATION'
          ? { PK: `CV#${cvId}`, SK: `OPTIMIZE#${jobId}#${optId}` }
          : { PK: `CV#${cvId}`, SK: `ANALYSIS#${versionId}` };

      const sessionRes = await ddb.send(new GetCommand({ TableName: tableName, Key: sessionKey }));
      const session = sessionRes.Item as Record<string, unknown> | undefined;
      if (!session) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy phiên phân tích hoặc tối ưu CV.', 404);
      }
      assertCandidateOwnership(user, String(session.userId || ''));

      const artifactKey = String(
        sessionType === 'JOB_OPTIMIZATION' ? session.proposalS3Key : session.analysisS3Key
      );
      const artifactJson = await readS3Json<{ recommendations: RecommendationItem[] }>(
        s3,
        bucketName,
        artifactKey
      );
      if (!artifactJson || !Array.isArray(artifactJson.recommendations)) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy danh sách đề xuất trong phiên.', 404);
      }

      const recIndex = artifactJson.recommendations.findIndex((r) => r.recommendationId === recId);
      if (recIndex === -1) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đề xuất: ${recId}`, 404);
      }

      const targetRec = artifactJson.recommendations[recIndex];
      const decisionMap = { ...((session.decisionMap || {}) as Record<string, Record<string, unknown>>) };
      const prevDecision = decisionMap[recId] || { status: 'PENDING', rewriteCount: 0 };

      if (action === 'REQUEST_REWRITE') {
        const rewriteCount = Number(prevDecision.rewriteCount || 0);
        if (rewriteCount >= 5) {
          return errorResponse(
            'RATE_LIMIT_EXCEEDED',
            'Bạn đã sử dụng tối đa 5 lượt yêu cầu viết lại cho mục này (BR-AI-01).',
            429
          );
        }

        const { structuredDoc } = await ensureCvVersionStructured(
          cvId,
          versionId,
          user.userId,
          user.platformRole,
          user.email,
          user.fullName,
          deps
        );

        const rwRes = await invokeStructuredBedrock({
          systemPrompt: MICRO_REWRITE_SYSTEM_PROMPT,
          userPrompt: buildMicroRewriteUserPrompt({
            section: targetRec.section,
            currentContent: targetRec.currentContent,
            previousProposal: targetRec.proposedContent,
            userInstruction: rewriteInstruction,
            jobTitle: typeof session.targetJobTitle === 'string' ? session.targetJobTitle : undefined
          }),
          schema: SingleBlockRewriteSchema,
          maxTokens: 800,
          temperature: 0.3,
          region,
          client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
        });

        const checked = validateSingleRewriteFidelity(
          structuredDoc,
          rwRes.data.proposedContent,
          targetRec.requiresCandidateConfirmation
        );

        const updatedRec: RecommendationItem = {
          ...targetRec,
          proposedContent: checked.proposedContent,
          rationale: rwRes.data.rationale,
          requiresCandidateConfirmation: checked.requiresCandidateConfirmation,
          groundingWarning: checked.groundingWarning
        };
        artifactJson.recommendations[recIndex] = updatedRec;
        await writeS3Json(s3, bucketName, artifactKey, artifactJson);

        decisionMap[recId] = {
          ...prevDecision,
          status: 'PENDING',
          rewriteCount: rewriteCount + 1
        };

        await ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: sessionKey,
            UpdateExpression: 'SET decisionMap = :dm, updatedAt = :now',
            ExpressionAttributeValues: { ':dm': decisionMap, ':now': new Date().toISOString() }
          })
        );

        return successResponse({
          recommendation: updatedRec,
          decision: decisionMap[recId],
          remainingRewrites: Math.max(0, 5 - (rewriteCount + 1))
        });
      }

      // ACCEPT, REJECT, MANUAL_EDIT
      const finalText = editedContent !== undefined ? editedContent : targetRec.proposedContent;
      if (action === 'ACCEPT' || action === 'MANUAL_EDIT') {
        if (targetRec.requiresCandidateConfirmation && !candidateFactConfirmed) {
          return errorResponse(
            'BAD_REQUEST',
            'Mục này yêu cầu bạn tích xác nhận thông tin thực tế trước khi áp dụng vào CV (BR-OPT-02).',
            400
          );
        }
        if (hasUnfilledPlaceholders(finalText)) {
          return errorResponse(
            'BAD_REQUEST',
            'Nội dung đề xuất vẫn còn ô giữ chỗ [Điền ...] chưa thay bằng dữ liệu thật của bạn.',
            400
          );
        }
      }

      decisionMap[recId] = {
        ...prevDecision,
        status: action === 'ACCEPT' ? 'ACCEPTED' : action === 'REJECT' ? 'REJECTED' : 'EDITED',
        candidateFactConfirmed,
        editedText: finalText,
        updatedAt: new Date().toISOString()
      };

      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: sessionKey,
          UpdateExpression: 'SET decisionMap = :dm, updatedAt = :now',
          ExpressionAttributeValues: { ':dm': decisionMap, ':now': new Date().toISOString() }
        })
      );

      return successResponse({
        recommendationId: recId,
        decision: decisionMap[recId]
      });
    }

    // 6. GET / PUT /api/v1/cvs/{cvId}/drafts
    if (cvId && path.endsWith('/drafts')) {
      const contextKey = String(queryParams.contextKey || 'general');
      const cvRes = await ddb.send(
        new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })
      );
      if (!cvRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }

      if (method === 'GET') {
        const draftRes = await ddb.send(
          new GetCommand({ TableName: tableName, Key: { PK: `CV#${cvId}`, SK: `DRAFT#${contextKey}` } })
        );
        return successResponse(draftRes.Item || null);
      }

      if (method === 'PUT') {
        const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
        const key = String(body.contextKey || contextKey);
        const now = new Date().toISOString();
        const item = {
          PK: `CV#${cvId}`,
          SK: `DRAFT#${key}`,
          entityType: 'CV_EDITOR_DRAFT',
          cvId,
          userId: user.userId,
          contextKey: key,
          baseVersionId: body.baseVersionId || 'v0001',
          draftDocument: body.structuredDocument || body.draftDocument,
          updatedAt: now,
          expire_at: Math.floor(Date.now() / 1000) + 14 * 86400
        };
        await ddb.send(new PutCommand({ TableName: tableName, Item: item }));
        return successResponse(item);
      }
    }

    // 7. GET /api/v1/cvs/{cvId}/versions/compare
    if (method === 'GET' && cvId && path.endsWith('/versions/compare')) {
      const fromVer = String(queryParams.from || 'v0001');
      const toVer = String(queryParams.to || 'v0002');

      const [fromData, toData] = await Promise.all([
        ensureCvVersionStructured(cvId, fromVer, user.userId, user.platformRole, user.email, user.fullName, deps),
        ensureCvVersionStructured(cvId, toVer, user.userId, user.platformRole, user.email, user.fullName, deps)
      ]);

      const diff = compareStructuredCvs(fromData.structuredDoc, toData.structuredDoc);
      const [fromPdfUrl, toPdfUrl] = await Promise.all([
        fromData.versionItem.pdfS3Key
          ? signUrl(
              s3,
              new GetObjectCommand({ Bucket: bucketName, Key: String(fromData.versionItem.pdfS3Key) }),
              { expiresIn: 300 }
            )
          : Promise.resolve(null),
        toData.versionItem.pdfS3Key
          ? signUrl(
              s3,
              new GetObjectCommand({ Bucket: bucketName, Key: String(toData.versionItem.pdfS3Key) }),
              { expiresIn: 300 }
            )
          : Promise.resolve(null)
      ]);

      return successResponse({
        cvId,
        fromVersion: fromData.versionItem,
        toVersion: toData.versionItem,
        fromPdfUrl,
        toPdfUrl,
        diff
      });
    }

    // 8. POST /api/v1/cvs/{cvId}/versions/{versionId}/restore
    if (method === 'POST' && cvId && path.includes('/versions/') && path.endsWith('/restore')) {
      const targetVersionId = pathParams.versionId || path.split('/versions/')[1]?.split('/')[0] || '';
      const { cvItem, versionItem, structuredDoc } = await ensureCvVersionStructured(
        cvId,
        targetVersionId,
        user.userId,
        user.platformRole,
        user.email,
        user.fullName,
        deps
      );

      const currentLatestNum = Number(cvItem.latestVersionNumber || 1);
      if (Number(cvItem.versionCount || currentLatestNum) >= 20) {
        return errorResponse('CONFLICT', 'Đã đạt giới hạn tối đa 20 phiên bản cho CV này (BR-VER-01).', 409);
      }

      const nextNum = currentLatestNum + 1;
      const nextVersionId = `v${String(nextNum).padStart(4, '0')}`;
      const now = new Date().toISOString();

      const identity = await getRealCandidateIdentity(
        ddb,
        tableName,
        String(cvItem.userId),
        user.email,
        user.fullName
      );
      const rendered = await renderStructuredCvToPdfBuffer(structuredDoc, identity);

      const pdfS3Key = `cv-vault/${cvItem.userId}/${cvId}/${nextVersionId}.pdf`;
      const structuredJsonS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${nextVersionId}.json`;
      const sanitizedTextS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${nextVersionId}.txt`;

      await Promise.all([
        s3.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: pdfS3Key,
            Body: rendered.buffer,
            ContentType: 'application/pdf'
          })
        ),
        writeS3Json(s3, bucketName, structuredJsonS3Key, structuredDoc),
        s3.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: sanitizedTextS3Key,
            Body: rendered.sanitizedPlainText,
            ContentType: 'text/plain; charset=utf-8'
          })
        )
      ]);

      const newVerItem = {
        PK: `CV#${cvId}`,
        SK: `VER#${nextVersionId}`,
        GSI1PK: `USER#${cvItem.userId}`,
        GSI1SK: `CVVER#${cvId}#${nextVersionId}`,
        entityType: 'CV_VERSION',
        cvId,
        versionId: nextVersionId,
        versionNumber: nextNum,
        userId: cvItem.userId,
        versionType: 'RESTORED',
        parentVersionId: String(versionItem.versionId),
        restoredFromVersionId: targetVersionId,
        pdfS3Key,
        structuredJsonS3Key,
        sanitizedTextS3Key,
        sha256Hash: rendered.sha256Hash,
        changeSummary: `Khôi phục nội dung từ phiên bản ${targetVersionId}`,
        usedInApplicationCount: 0,
        createdAt: now
      };

      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: newVerItem } },
            {
              Update: {
                TableName: tableName,
                Key: { PK: `USER#${cvItem.userId}`, SK: `CV#${cvId}` },
                UpdateExpression:
                  'SET latestVersionNumber = :nextNum, latestVersionId = :nextId, versionCount = if_not_exists(versionCount, :one) + :one, updatedAt = :now',
                ConditionExpression: 'latestVersionNumber = :expectedNum',
                ExpressionAttributeValues: {
                  ':nextNum': nextNum,
                  ':nextId': nextVersionId,
                  ':one': 1,
                  ':expectedNum': currentLatestNum,
                  ':now': now
                }
              }
            }
          ]
        })
      );

      return successResponse(newVerItem, undefined, 201);
    }

    // 9. GET /api/v1/cvs/{cvId}/versions
    if (method === 'GET' && cvId && path.endsWith('/versions')) {
      const cvRes = await ddb.send(
        new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })
      );
      const cvItem = cvRes.Item as Record<string, unknown> | undefined;
      if (!cvItem) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }
      assertCandidateOwnership(user, String(cvItem.userId || user.userId));

      const verRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
          ExpressionAttributeValues: { ':pk': `CV#${cvId}`, ':prefix': 'VER#v' },
          ScanIndexForward: false
        })
      );
      const versions = (verRes.Items as Array<Record<string, unknown>>) || [];

      const previewVersionId = queryParams.previewVersionId;
      let preview: Record<string, unknown> | null = null;
      if (previewVersionId) {
        const target = versions.find((v) => v.versionId === previewVersionId);
        if (target) {
          const [downloadUrl, structuredDocument] = await Promise.all([
            target.pdfS3Key
              ? signUrl(s3, new GetObjectCommand({ Bucket: bucketName, Key: String(target.pdfS3Key) }), {
                  expiresIn: 300
                })
              : Promise.resolve(null),
            target.structuredJsonS3Key
              ? readS3Json<StructuredCvDocument>(s3, bucketName, String(target.structuredJsonS3Key))
              : Promise.resolve(null)
          ]);
          preview = { versionId: previewVersionId, downloadUrl, structuredDocument };
        }
      }

      return successResponse({ cv: cvItem, versions, preview });
    }

    // 10. POST /api/v1/cvs/{cvId}/versions (Save new General Improved or Job-Specific Optimized CV Version)
    if (method === 'POST' && cvId && path.endsWith('/versions')) {
      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu phiên bản CV mới.', 400);
      }
      const body = JSON.parse(event.body) as Record<string, unknown>;
      const versionType = String(body.versionType || 'GENERAL_IMPROVED');
      if (!['GENERAL_IMPROVED', 'JOB_OPTIMIZED'].includes(versionType)) {
        return errorResponse('BAD_REQUEST', 'versionType chỉ chấp nhận GENERAL_IMPROVED hoặc JOB_OPTIMIZED.', 400);
      }

      const targetJobId = body.targetJobId ? String(body.targetJobId) : undefined;
      if (versionType === 'JOB_OPTIMIZED' && !targetJobId) {
        return errorResponse('BAD_REQUEST', 'Phiên bản JOB_OPTIMIZED bắt buộc có targetJobId.', 400);
      }

      const parsedDoc = StructuredCvDocumentSchema.safeParse(body.structuredDocument);
      if (!parsedDoc.success) {
        return errorResponse(
          'BAD_REQUEST',
          'Cấu trúc CV không hợp lệ: ' + parsedDoc.error.issues.map((i) => i.message).join('; '),
          400
        );
      }

      const plainCheck = buildPlainTextFromStructuredCv(parsedDoc.data);
      if (hasUnfilledPlaceholders(plainCheck)) {
        return errorResponse(
          'BAD_REQUEST',
          'Nội dung CV vẫn còn các ô giữ chỗ [Điền ...] chưa được hoàn thiện bằng thông tin thực tế.',
          400
        );
      }

      const cvRes = await ddb.send(
        new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })
      );
      const cvItem = cvRes.Item as Record<string, unknown> | undefined;
      if (!cvItem) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }
      assertCandidateOwnership(user, String(cvItem.userId || user.userId));

      const currentLatestNum = Number(cvItem.latestVersionNumber || 1);
      const expectedLatest =
        typeof body.expectedLatestVersion === 'number' ? body.expectedLatestVersion : currentLatestNum;
      if (expectedLatest !== currentLatestNum) {
        return errorResponse(
          'CONFLICT',
          'CV đã được cập nhật ở một phiên làm việc khác. Vui lòng tải lại phiên bản mới nhất trước khi lưu.',
          409
        );
      }

      if (Number(cvItem.versionCount || currentLatestNum) >= 20) {
        return errorResponse('CONFLICT', 'Đã đạt giới hạn tối đa 20 phiên bản cho CV này (BR-VER-01).', 409);
      }

      const nextNum = currentLatestNum + 1;
      const nextVersionId = `v${String(nextNum).padStart(4, '0')}`;
      const now = new Date().toISOString();

      const identity = await getRealCandidateIdentity(
        ddb,
        tableName,
        String(cvItem.userId),
        user.email,
        user.fullName
      );
      const rendered = await renderStructuredCvToPdfBuffer(parsedDoc.data, identity);

      const pdfS3Key = `cv-vault/${cvItem.userId}/${cvId}/${nextVersionId}.pdf`;
      const structuredJsonS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${nextVersionId}.json`;
      const sanitizedTextS3Key = `cv-artifacts/vault/${cvItem.userId}/${cvId}/${nextVersionId}.txt`;

      await Promise.all([
        s3.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: pdfS3Key,
            Body: rendered.buffer,
            ContentType: 'application/pdf'
          })
        ),
        writeS3Json(s3, bucketName, structuredJsonS3Key, parsedDoc.data),
        s3.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: sanitizedTextS3Key,
            Body: rendered.sanitizedPlainText,
            ContentType: 'text/plain; charset=utf-8'
          })
        )
      ]);

      const newVerItem: Record<string, unknown> = {
        PK: `CV#${cvId}`,
        SK: `VER#${nextVersionId}`,
        GSI1PK: `USER#${cvItem.userId}`,
        GSI1SK: `CVVER#${cvId}#${nextVersionId}`,
        ...(versionType === 'JOB_OPTIMIZED' && targetJobId
          ? {
              GSI2PK: `JOBOPT#${targetJobId}`,
              GSI2SK: `USER#${cvItem.userId}#${nextVersionId}`
            }
          : {}),
        entityType: 'CV_VERSION',
        cvId,
        versionId: nextVersionId,
        versionNumber: nextNum,
        userId: cvItem.userId,
        versionType,
        parentVersionId: String(body.baseVersionId || cvItem.latestVersionId || 'v0001'),
        ...(targetJobId ? { targetJobId } : {}),
        ...(body.targetJobTitle ? { targetJobTitle: String(body.targetJobTitle) } : {}),
        ...(body.sourceSessionId ? { sourceSessionId: String(body.sourceSessionId) } : {}),
        pdfS3Key,
        structuredJsonS3Key,
        sanitizedTextS3Key,
        sha256Hash: rendered.sha256Hash,
        changeSummary: String(body.changeSummary || 'Cập nhật phiên bản CV mới'),
        usedInApplicationCount: 0,
        createdAt: now
      };

      try {
        await ddb.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: newVerItem } },
              {
                Update: {
                  TableName: tableName,
                  Key: { PK: `USER#${cvItem.userId}`, SK: `CV#${cvId}` },
                  UpdateExpression:
                    'SET latestVersionNumber = :nextNum, latestVersionId = :nextId, versionCount = if_not_exists(versionCount, :one) + :one, updatedAt = :now',
                  ConditionExpression: 'latestVersionNumber = :expectedNum',
                  ExpressionAttributeValues: {
                    ':nextNum': nextNum,
                    ':nextId': nextVersionId,
                    ':one': 1,
                    ':expectedNum': currentLatestNum,
                    ':now': now
                  }
                }
              }
            ]
          })
        );
      } catch (txErr: unknown) {
        if ((txErr as { name?: string })?.name === 'TransactionCanceledException') {
          return errorResponse(
            'CONFLICT',
            'Phát hiện xung đột phiên bản đồng thời. Vui lòng tải lại dữ liệu mới nhất.',
            409
          );
        }
        throw txErr;
      }

      const downloadUrl = await signUrl(
        s3,
        new GetObjectCommand({ Bucket: bucketName, Key: pdfS3Key }),
        { expiresIn: 300 }
      );

      return successResponse({ ...newVerItem, downloadUrl }, undefined, 201);
    }

    // 11. Job Detail AI Matching & Job-Specific Optimization: /api/v1/jobs/{id}/cv-match & /cv-optimize
    const jobMatch = path.match(/\/jobs\/([^/]+)\/(cv-match|cv-optimize)/);
    if (jobMatch) {
      const rawJobId = pathParams.id || jobMatch[1];
      const jobId = rawJobId.startsWith('job_') ? rawJobId : `job_${rawJobId}`;
      const endpointType = jobMatch[2];

      const jobRes = await ddb.send(
        new GetCommand({ TableName: tableName, Key: { PK: `JOB#${jobId}`, SK: 'METADATA' } })
      );
      const job = jobRes.Item as Record<string, unknown> | undefined;
      if (!job) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }
      const normalizedJob = normalizeJobForMatching(job);

      if (endpointType === 'cv-match' && method === 'GET') {
        const queryCvId = queryParams.cvId;
        const queryVerId = queryParams.versionId;

        let matchItems: Array<Record<string, unknown>> = [];
        if (queryCvId && queryVerId) {
          const singleRes = await ddb.send(
            new GetCommand({
              TableName: tableName,
              Key: { PK: `USER#${user.userId}`, SK: `CV_MATCH#${jobId}#${queryCvId}#${queryVerId}` }
            })
          );
          if (singleRes.Item) matchItems = [singleRes.Item as Record<string, unknown>];
        } else {
          const listRes = await ddb.send(
            new QueryCommand({
              TableName: tableName,
              KeyConditionExpression: 'PK = :upk AND begins_with(SK, :prefix)',
              ExpressionAttributeValues: { ':upk': `USER#${user.userId}`, ':prefix': `CV_MATCH#${jobId}#` }
            })
          );
          matchItems = (listRes.Items as Array<Record<string, unknown>>) || [];
        }

        const optVersionsRes = await ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :g2pk AND begins_with(GSI2SK, :g2sk)',
            ExpressionAttributeValues: {
              ':g2pk': `JOBOPT#${jobId}`,
              ':g2sk': `USER#${user.userId}#`
            }
          })
        );

        const latestMatch = matchItems.sort((a, b) =>
          String(b.evaluatedAt || '').localeCompare(String(a.evaluatedAt || ''))
        )[0];

        if (!latestMatch) {
          return successResponse({
            match: null,
            isStale: false,
            optimizedVersions: optVersionsRes.Items || []
          });
        }

        const isStale = Boolean(
          latestMatch.jobUpdatedAt &&
            normalizedJob.updatedAt &&
            String(latestMatch.jobUpdatedAt) !== normalizedJob.updatedAt
        );
        const matchResult = latestMatch.resultS3Key
          ? await readS3Json<CandidateJobMatchResult>(s3, bucketName, String(latestMatch.resultS3Key))
          : (latestMatch.matchResult as CandidateJobMatchResult | undefined) || null;

        return successResponse({
          match: { ...latestMatch, matchResult },
          isStale,
          optimizedVersions: optVersionsRes.Items || []
        });
      }

      if (endpointType === 'cv-match' && method === 'POST') {
        const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
        const reqCvId = String(body.cvId || '');
        const reqVerId = String(body.versionId || 'v0001');
        const forceRefresh = Boolean(body.forceRefresh);

        if (!reqCvId) {
          return errorResponse('BAD_REQUEST', 'Vui lòng chọn CV để đánh giá mức độ phù hợp.', 400);
        }

        const matchStartedAt = Date.now();
        const { cvItem, structuredDoc } = await ensureCvVersionStructured(
          reqCvId,
          reqVerId,
          user.userId,
          user.platformRole,
          user.email,
          user.fullName,
          deps,
          { skipAiStructuring: true }
        );
        const structuredMs = Date.now() - matchStartedAt;

        const matchSk = `CV_MATCH#${jobId}#${reqCvId}#${reqVerId}`;
        if (!forceRefresh) {
          const cachedRes = await ddb.send(
            new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: matchSk } })
          );
          const cached = cachedRes.Item as Record<string, unknown> | undefined;
          if (cached && cached.status === 'COMPLETED') {
            const isStale = Boolean(
              cached.jobUpdatedAt &&
                normalizedJob.updatedAt &&
                String(cached.jobUpdatedAt) !== normalizedJob.updatedAt
            );
            if (!isStale) {
              const cachedJson = cached.resultS3Key
                ? await readS3Json<CandidateJobMatchResult>(s3, bucketName, String(cached.resultS3Key))
                : (cached.matchResult as CandidateJobMatchResult | undefined);
              if (cachedJson) {
                return successResponse({
                  matchId: cached.matchId,
                  cvId: reqCvId,
                  versionId: reqVerId,
                  jobId,
                  status: 'COMPLETED',
                  cached: true,
                  isStale: false,
                  matchResult: cachedJson
                });
              }
            }
          }
        }

        await assertAiQuotaAvailable(ddb, tableName, user.userId, 'MATCH');

        const aiRes = await invokeStructuredBedrock({
          systemPrompt: CANDIDATE_JOB_MATCH_SYSTEM_PROMPT,
          userPrompt: buildCandidateMatchUserPrompt(structuredDoc, normalizedJob),
          schema: CandidateJobMatchSchema,
          maxTokens: 4096,
          temperature: 0.1,
          region,
          client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
        });
        await consumeAiQuota(ddb, tableName, user.userId, 'MATCH');
        console.info(
          JSON.stringify({
            event: 'CV_MATCH_TIMING',
            jobId,
            cvId: reqCvId,
            versionId: reqVerId,
            structuredMs,
            bedrockMs: aiRes.latencyMs,
            totalMs: Date.now() - matchStartedAt,
            outputTokens: aiRes.usage.outputTokens
          })
        );

        const matchId = `mch_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const resultS3Key = `cv-artifacts/vault/${cvItem.userId}/${reqCvId}/match_${jobId}_${reqVerId}.json`;
        await writeS3Json(s3, bucketName, resultS3Key, aiRes.data);

        const now = new Date().toISOString();
        await ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              PK: `USER#${user.userId}`,
              SK: matchSk,
              GSI1PK: `CV#${reqCvId}`,
              GSI1SK: `MATCH#${now}#${jobId}`,
              entityType: 'CV_MATCH_RESULT',
              matchId,
              userId: user.userId,
              cvId: reqCvId,
              versionId: reqVerId,
              jobId,
              jobTitle: normalizedJob.title,
              jobUpdatedAt: normalizedJob.updatedAt,
              status: 'COMPLETED',
              matchingScore: aiRes.data.matchingScore,
              matchBand: aiRes.data.matchBand,
              resultS3Key,
              modelUsed: aiRes.modelId,
              tokenUsage: aiRes.usage,
              latencyMs: aiRes.latencyMs,
              evaluatedAt: now,
              expire_at: Math.floor(Date.now() / 1000) + 90 * 86400
            }
          })
        );

        await pushCvTaskWsEvent(ddb, tableName, user.userId, {
          taskType: 'JOB_MATCH',
          cvId: reqCvId,
          versionId: reqVerId,
          jobId,
          status: 'COMPLETED',
          matchingScore: aiRes.data.matchingScore
        });

        return successResponse({
          matchId,
          cvId: reqCvId,
          versionId: reqVerId,
          jobId,
          status: 'COMPLETED',
          cached: false,
          isStale: false,
          matchResult: aiRes.data
        });
      }

      if (endpointType === 'cv-optimize' && method === 'GET') {
        const reqCvId = String(queryParams.cvId || '');
        const reqOptId = String(queryParams.optId || '');
        if (!reqCvId || !reqOptId) {
          return errorResponse('BAD_REQUEST', 'Thiếu cvId hoặc optId để kiểm tra trạng thái tối ưu CV.', 400);
        }

        const optRes = await ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `CV#${reqCvId}`, SK: `OPTIMIZE#${jobId}#${reqOptId}` },
            ConsistentRead: true
          })
        );
        const optItem = optRes.Item as Record<string, unknown> | undefined;
        if (!optItem) {
          return errorResponse('NOT_FOUND', 'Không tìm thấy tác vụ tối ưu CV.', 404);
        }
        if (optItem.userId !== user.userId && user.platformRole !== 'super_admin') {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền xem tác vụ tối ưu CV này.', 403);
        }

        const baseVersionId = String(optItem.baseVersionId || 'v0001');
        const status = String(optItem.status || 'PROCESSING');
        let optimization: JobSpecificOptimizationResult | null = null;
        let structuredDocument: StructuredCvDocument | null = null;
        if (status === 'COMPLETED' && optItem.proposalS3Key) {
          optimization = await readS3Json<JobSpecificOptimizationResult>(
            s3,
            bucketName,
            String(optItem.proposalS3Key)
          );
          const { structuredDoc } = await ensureCvVersionStructured(
            reqCvId,
            baseVersionId,
            String(optItem.userId),
            user.platformRole,
            user.email,
            user.fullName,
            deps,
            { skipAiStructuring: true }
          );
          structuredDocument = structuredDoc;
        }

        return successResponse({
          optId: reqOptId,
          cvId: reqCvId,
          versionId: baseVersionId,
          jobId,
          targetJobTitle: String(optItem.targetJobTitle || normalizedJob.title),
          status,
          errorMessage: optItem.errorMessage ? String(optItem.errorMessage) : null,
          decisionMap: (optItem.decisionMap as Record<string, unknown>) || {},
          structuredDocument,
          optimization
        });
      }

      if (endpointType === 'cv-optimize' && method === 'POST') {
        const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
        const reqCvId = String(body.cvId || '');
        const reqVerId = String(body.versionId || 'v0001');
        if (!reqCvId) {
          return errorResponse('BAD_REQUEST', 'Thiếu cvId để tối ưu CV theo công việc.', 400);
        }

        const { cvItem, structuredDoc } = await ensureCvVersionStructured(
          reqCvId,
          reqVerId,
          user.userId,
          user.platformRole,
          user.email,
          user.fullName,
          deps,
          { skipAiStructuring: true }
        );

        const matchSk = `CV_MATCH#${jobId}#${reqCvId}#${reqVerId}`;
        const matchRes = await ddb.send(
          new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: matchSk } })
        );
        const matchItem = matchRes.Item as Record<string, unknown> | undefined;
        let matchResult: CandidateJobMatchResult | null = null;
        if (matchItem?.resultS3Key) {
          matchResult = await readS3Json<CandidateJobMatchResult>(s3, bucketName, String(matchItem.resultS3Key));
        }

        if (!matchResult) {
          return errorResponse(
            'BAD_REQUEST',
            'Vui lòng chạy Khớp CV bằng AI với vị trí này trước khi tạo đề xuất tối ưu.',
            400
          );
        }

        await assertAiQuotaAvailable(ddb, tableName, user.userId, 'OPTIMIZE');

        const optId = `opt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const queueUrl = deps.analysisQueueUrl || CV_ANALYSIS_QUEUE_URL;
        if (queueUrl) {
          const now = new Date().toISOString();
          const task: CvAnalysisTaskMessage = {
            taskType: 'JOB_OPTIMIZE',
            taskId: optId,
            optId,
            jobId,
            cvId: reqCvId,
            versionId: reqVerId,
            userId: user.userId
          };
          await ddb.send(
            new PutCommand({
              TableName: tableName,
              Item: {
                PK: `CV#${reqCvId}`,
                SK: `OPTIMIZE#${jobId}#${optId}`,
                GSI1PK: `USER#${user.userId}`,
                GSI1SK: `OPT#${now}#${jobId}`,
                entityType: 'JOB_OPTIMIZATION',
                optId,
                userId: user.userId,
                cvId: reqCvId,
                baseVersionId: reqVerId,
                jobId,
                targetJobTitle: normalizedJob.title,
                jobUpdatedAt: normalizedJob.updatedAt,
                status: 'PROCESSING',
                decisionMap: {},
                createdAt: now,
                updatedAt: now,
                expire_at: Math.floor(Date.now() / 1000) + 90 * 86400
              }
            })
          );
          try {
            const sqs = deps.sqsClient || (defaultSqs as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
            await sqs.send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify(task) }));
          } catch {
            await markJobOptimizeTaskFailed(task, ddb, tableName);
            return errorResponse('OPTIMIZE_QUEUE_FAILED', 'Không thể xếp hàng yêu cầu tối ưu CV. Vui lòng thử lại.', 503);
          }

          return successResponse(
            {
              optId,
              cvId: reqCvId,
              versionId: reqVerId,
              jobId,
              targetJobTitle: normalizedJob.title,
              status: 'PROCESSING',
              decisionMap: {},
              structuredDocument: structuredDoc,
              optimization: null
            },
            undefined,
            202
          );
        }

        const aiRes = await invokeStructuredBedrock({
          systemPrompt: JOB_CV_OPTIMIZE_SYSTEM_PROMPT,
          userPrompt: buildJobOptimizeUserPrompt(structuredDoc, normalizedJob, matchResult),
          schema: JobSpecificOptimizationSchema,
          maxTokens: 4096,
          temperature: 0.2,
          region,
          client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
        });
        await consumeAiQuota(ddb, tableName, user.userId, 'OPTIMIZE');

        const sanitizedRecs = validateAndSanitizeRecommendations(
          structuredDoc,
          aiRes.data.recommendations
        );
        const finalOpt: JobSpecificOptimizationResult = {
          ...aiRes.data,
          targetJobId: jobId,
          recommendations: sanitizedRecs
        };

        const proposalS3Key = `cv-artifacts/vault/${cvItem.userId}/${reqCvId}/optimize_${jobId}_${optId}.json`;
        await writeS3Json(s3, bucketName, proposalS3Key, finalOpt);

        const now = new Date().toISOString();
        const decisionMap: Record<string, unknown> = {};
        for (const rec of sanitizedRecs) {
          decisionMap[rec.recommendationId] = {
            status: 'PENDING',
            rewriteCount: 0
          };
        }

        await ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              PK: `CV#${reqCvId}`,
              SK: `OPTIMIZE#${jobId}#${optId}`,
              GSI1PK: `USER#${user.userId}`,
              GSI1SK: `OPT#${now}#${jobId}`,
              entityType: 'JOB_OPTIMIZATION',
              optId,
              userId: user.userId,
              cvId: reqCvId,
              baseVersionId: reqVerId,
              jobId,
              targetJobTitle: normalizedJob.title,
              jobUpdatedAt: normalizedJob.updatedAt,
              status: 'COMPLETED',
              proposalS3Key,
              decisionMap,
              modelUsed: aiRes.modelId,
              tokenUsage: aiRes.usage,
              latencyMs: aiRes.latencyMs,
              createdAt: now,
              updatedAt: now,
              expire_at: Math.floor(Date.now() / 1000) + 90 * 86400
            }
          })
        );

        await pushCvTaskWsEvent(ddb, tableName, user.userId, {
          taskType: 'JOB_OPTIMIZE',
          cvId: reqCvId,
          versionId: reqVerId,
          jobId,
          optId,
          status: 'COMPLETED'
        });

        return successResponse({
          optId,
          cvId: reqCvId,
          versionId: reqVerId,
          jobId,
          targetJobTitle: normalizedJob.title,
          status: 'COMPLETED',
          decisionMap,
          structuredDocument: structuredDoc,
          optimization: finalOpt
        });
      }
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    if (err instanceof QuotaExceededError) {
      return errorResponse('RATE_LIMIT_EXCEEDED', err.message, 429);
    }
    if (err instanceof Error && err.message.startsWith('NOT_FOUND:')) {
      return errorResponse('NOT_FOUND', err.message.replace('NOT_FOUND:', ''), 404);
    }
    console.error('[CvAssistantHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý trợ lý CV AI',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleCvAssistant(event);
};

export const cvAnalysisWorker = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  return handleCvAnalysisWorker(event);
};

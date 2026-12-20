import { TextractClient, GetDocumentTextDetectionCommand } from '@aws-sdk/client-textract';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { emitPipelineMetric } from '../../../shared/monitoring/emf.js';
import { aggregateLines, type TextractBlockLike } from '../../../shared/ai/textract-utils.js';
import { redactPii } from '../../../shared/ai/pii-redactor.js';
import { logWarn } from '../../../shared/logger.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || '';

const defaultTextract = new TextractClient({ region });
const defaultS3 = new S3Client({ region });

export class TextractJobFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TextractJobFailedError';
  }
}

export interface ExtractEvent {
  applicationId: string;
  jobId: string;
  candidateId: string;
  companyId: string;
  bucketName?: string;
  textractJobId: string;
  pollCount?: number;
}

export interface ExtractDeps {
  textractClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  bucketName?: string;
}

export async function collectAndRedact(event: ExtractEvent, deps: ExtractDeps = {}) {
  const textract =
    deps.textractClient || (defaultTextract as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = event.bucketName || deps.bucketName || QUARANTINE_BUCKET;

  const firstRes = await textract.send(
    new GetDocumentTextDetectionCommand({
      JobId: event.textractJobId
    })
  );

  const status = String(firstRes.JobStatus || 'IN_PROGRESS');
  if (status === 'IN_PROGRESS') {
    return {
      ...event,
      textractStatus: 'IN_PROGRESS',
      pollCount: (event.pollCount || 0) + 1
    };
  }

  if (status === 'FAILED') {
    throw new TextractJobFailedError(
      `Textract job ${event.textractJobId} ended with status ${status}: ${String(firstRes.StatusMessage || '')}`
    );
  }
  if (status === 'PARTIAL_SUCCESS') {
    logWarn('TEXTRACT_PARTIAL_SUCCESS', {
      applicationId: event.applicationId,
      textractJobId: event.textractJobId,
      statusMessage: String(firstRes.StatusMessage || ''),
      warnings: firstRes.Warnings
    });
  }

  const allBlocks: TextractBlockLike[] = Array.isArray(firstRes.Blocks)
    ? (firstRes.Blocks as TextractBlockLike[])
    : [];
  let nextToken = firstRes.NextToken as string | undefined;

  while (nextToken) {
    const pageRes = await textract.send(
      new GetDocumentTextDetectionCommand({
        JobId: event.textractJobId,
        NextToken: nextToken
      })
    );
    if (Array.isArray(pageRes.Blocks)) {
      allBlocks.push(...(pageRes.Blocks as TextractBlockLike[]));
    }
    nextToken = pageRes.NextToken as string | undefined;
  }

  const aggregated = aggregateLines(allBlocks);

  // Fetch candidate identity fields from APP# for thorough PII redaction
  const appRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `APP#${event.applicationId}`, SK: 'METADATA' }
    })
  );
  const app = (appRes.Item || {}) as Record<string, unknown>;

  const redacted = redactPii(aggregated.text, {
    candidateName: typeof app.candidateName === 'string' ? app.candidateName : undefined,
    email: typeof app.candidateEmail === 'string' ? app.candidateEmail : undefined,
    phone: typeof app.candidatePhone === 'string' ? app.candidatePhone : undefined
  });

  // Claim-Check: store sanitized text in S3 to avoid Step Functions 256KB payload limit
  const sanitizedS3Key = `verified/${event.applicationId}/sanitized.txt`;
  await s3.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: sanitizedS3Key,
      Body: redacted.text,
      ContentType: 'text/plain; charset=utf-8'
    })
  );

  return {
    ...event,
    textractStatus: 'SUCCEEDED',
    avgConfidence: aggregated.avgConfidence,
    charCount: aggregated.charCount,
    pageCount: aggregated.pageCount,
    sanitizedS3Key,
    piiCounts: redacted.counts
  };
}

export const handler = async (event: ExtractEvent) => {
  try {
    return await collectAndRedact(event);
  } catch (error) {
    emitPipelineMetric({ StageErrorCount: 1 }, { errorName: error instanceof Error ? error.name : 'UnknownError' }, 'CollectAndRedact');
    throw error;
  }
};

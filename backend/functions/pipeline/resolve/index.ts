import { S3Client, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { emitPipelineMetric } from '../../../shared/monitoring/emf.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || '';

const defaultS3 = new S3Client({ region });

export class ApplicationNotReadyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApplicationNotReadyError';
  }
}

export class InvalidPdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPdfError';
  }
}

export interface ResolveDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  bucketName?: string;
}

export interface ResolveResult {
  skip: boolean;
  reason?: string;
  mode: 'INITIAL' | 'RESCORE';
  applicationId?: string;
  jobId?: string;
  candidateId?: string;
  companyId?: string;
  bucketName?: string;
  s3Key?: string;
  versionId?: string;
  documentId?: string;
  sanitizedS3Key?: string;
  pollCount: number;
}

function normalizeInput(rawEvent: unknown): Record<string, unknown> {
  const first = Array.isArray(rawEvent) ? rawEvent[0] : rawEvent;
  if (!first || typeof first !== 'object') {
    throw new InvalidPdfError('Empty or malformed pipeline input');
  }
  const obj = first as Record<string, unknown>;
  if (typeof obj.body === 'string') {
    return JSON.parse(obj.body) as Record<string, unknown>;
  }
  if (obj.body && typeof obj.body === 'object') {
    return obj.body as Record<string, unknown>;
  }
  return obj;
}

async function checkPdfMagicBytes(
  s3: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  bucket: string,
  key: string,
  versionId?: string
): Promise<void> {
  const res = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      VersionId: versionId && versionId !== 'null' ? versionId : undefined,
      Range: 'bytes=0-63'
    })
  );
  const body = res.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
  if (!body || typeof body.transformToByteArray !== 'function') {
    throw new InvalidPdfError('Unable to read S3 object header bytes');
  }
  const bytes = await body.transformToByteArray();
  const header = Buffer.from(bytes).toString('ascii');
  if (!header.startsWith('%PDF-')) {
    throw new InvalidPdfError(`Invalid PDF magic bytes for key ${key}`);
  }
}

export async function resolveAndLock(rawEvent: unknown, deps: ResolveDeps = {}): Promise<ResolveResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const fallbackBucket = deps.bucketName || QUARANTINE_BUCKET;

  const event = normalizeInput(rawEvent);

  // Branch 1: Manual / Recruiter RESCORE mode
  if (event.mode === 'RESCORE' && typeof event.applicationId === 'string') {
    const applicationId = event.applicationId;
    const appRes = await ddb.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
      })
    );
    const app = appRes.Item as Record<string, unknown> | undefined;
    if (!app) {
      throw new ApplicationNotReadyError(`Application not found for rescore: ${applicationId}`);
    }

    const sanitizedS3Key = `verified/${applicationId}/sanitized.txt`;
    let hasSanitized = false;
    try {
      await s3.send(new HeadObjectCommand({ Bucket: fallbackBucket, Key: sanitizedS3Key }));
      hasSanitized = true;
    } catch {
      hasSanitized = false;
    }

    if (hasSanitized) {
      // Lock PENDING -> SCORING directly, reusing cached sanitized text
      try {
        await ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
            UpdateExpression: 'SET aiStatus = :scoring, updatedAt = :now',
            ConditionExpression: 'aiStatus = :pending',
            ExpressionAttributeValues: {
              ':scoring': 'SCORING',
              ':pending': 'PENDING',
              ':now': new Date().toISOString()
            }
          })
        );
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
          return { skip: true, reason: 'RESCORE_ALREADY_RUNNING', mode: 'RESCORE', applicationId, pollCount: 0 };
        }
        throw err;
      }

      return {
        skip: false,
        mode: 'RESCORE',
        applicationId,
        jobId: String(app.jobId || ''),
        candidateId: String(app.candidateId || ''),
        companyId: String(app.companyId || ''),
        bucketName: fallbackBucket,
        s3Key: String(app.s3Key || ''),
        documentId: String(app.documentId || ''),
        sanitizedS3Key,
        pollCount: 0
      };
    }

    // Fallback to INITIAL OCR if sanitized.txt does not exist yet
    const s3Key = String(app.s3Key || '');
    await checkPdfMagicBytes(s3, fallbackBucket, s3Key);
    try {
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
          UpdateExpression: 'SET aiStatus = :extracting, updatedAt = :now',
          ConditionExpression: 'aiStatus = :pending',
          ExpressionAttributeValues: {
            ':extracting': 'EXTRACTING',
            ':pending': 'PENDING',
            ':now': new Date().toISOString()
          }
        })
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
        return { skip: true, reason: 'ALREADY_PROCESSING', mode: 'INITIAL', applicationId, pollCount: 0 };
      }
      throw err;
    }

    return {
      skip: false,
      mode: 'INITIAL',
      applicationId,
      jobId: String(app.jobId || ''),
      candidateId: String(app.candidateId || ''),
      companyId: String(app.companyId || ''),
      bucketName: fallbackBucket,
      s3Key,
      documentId: String(app.documentId || ''),
      pollCount: 0
    };
  }

  // Branch 2: GuardDuty Malware Scan Result (EventBridge -> SQS -> Pipes)
  const detail = (event.detail || event) as Record<string, unknown>;
  const s3Obj = (detail.s3ObjectDetails || {}) as Record<string, unknown>;
  const bucketName = String(s3Obj.bucketName || fallbackBucket);
  const objectKey = String(s3Obj.objectKey || '');
  const versionId = String(s3Obj.versionId || s3Obj.eTag || 'v1');

  if (!objectKey) {
    throw new InvalidPdfError('Missing s3ObjectDetails.objectKey in GuardDuty event');
  }

  const fileName = objectKey.split('/').pop() || '';
  const documentId = fileName.replace(/\.pdf$/i, '');
  if (!documentId) {
    throw new InvalidPdfError(`Cannot parse documentId from key: ${objectKey}`);
  }

  // Lookup DOC#<documentId> pointer created atomically by POST /applications or POST /users/me/cvs
  const docPtrRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `DOC#${documentId}`, SK: 'METADATA' }
    })
  );
  const docPtr = docPtrRes.Item as Record<string, unknown> | undefined;
  if (!docPtr) {
    throw new ApplicationNotReadyError(`DOC#${documentId} pointer not found yet`);
  }

  // Branch 2a: Candidate CV Vault upload verified by GuardDuty
  if (docPtr.targetType === 'VAULT_CV' && docPtr.userId && docPtr.cvId) {
    await checkPdfMagicBytes(s3, bucketName, objectKey, versionId);
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${String(docPtr.userId)}`, SK: `CV#${String(docPtr.cvId)}` },
        UpdateExpression: 'SET parseStatus = :cleanTagged, updatedAt = :now',
        ExpressionAttributeValues: {
          ':cleanTagged': 'CLEAN_VERIFIED',
          ':now': new Date().toISOString()
        }
      })
    );
    return {
      skip: true,
      reason: 'VAULT_CV_VERIFIED',
      mode: 'INITIAL',
      documentId,
      versionId,
      pollCount: 0
    };
  }

  if (!docPtr.applicationId) {
    throw new ApplicationNotReadyError(`DOC#${documentId} pointer not found yet`);
  }

  const applicationId = String(docPtr.applicationId);
  const appRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
    })
  );
  const app = appRes.Item as Record<string, unknown> | undefined;
  if (!app) {
    throw new ApplicationNotReadyError(`APP#${applicationId} not found`);
  }

  // Verify %PDF- magic bytes (reads only first 64 bytes)
  await checkPdfMagicBytes(s3, bucketName, objectKey, versionId);

  // Idempotency lock
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
        UpdateExpression: 'SET aiStatus = :extracting, processedVersion = :ver, updatedAt = :now',
        ConditionExpression:
          'aiStatus = :pending AND (attribute_not_exists(processedVersion) OR processedVersion <> :ver)',
        ExpressionAttributeValues: {
          ':extracting': 'EXTRACTING',
          ':pending': 'PENDING',
          ':ver': versionId,
          ':now': new Date().toISOString()
        }
      })
    );
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
      return {
        skip: true,
        reason: 'ALREADY_PROCESSED',
        mode: 'INITIAL',
        applicationId,
        documentId,
        versionId,
        pollCount: 0
      };
    }
    throw err;
  }

  return {
    skip: false,
    mode: 'INITIAL',
    applicationId,
    jobId: String(app.jobId || ''),
    candidateId: String(app.candidateId || ''),
    companyId: String(app.companyId || ''),
    bucketName,
    s3Key: objectKey,
    versionId,
    documentId,
    pollCount: 0
  };
}

export const handler = async (event: unknown): Promise<ResolveResult> => {
  try {
    const result = await resolveAndLock(event);
    if (!result.skip) emitPipelineMetric({ TasksReceived: 1 }, { applicationId: result.applicationId || '' }, 'ResolveAndLock');
    return result;
  } catch (error) {
    emitPipelineMetric({ StageErrorCount: 1 }, { errorName: error instanceof Error ? error.name : 'UnknownError' }, 'ResolveAndLock');
    throw error;
  }
};

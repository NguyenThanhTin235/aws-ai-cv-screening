import { GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { padScore, type AIEvaluationResult } from '../../../shared/ai/evaluation-schema.js';

export interface PersistEvent {
  persistMode: 'COMPLETED' | 'MANUAL_REVIEW' | 'FAILED';
  applicationId?: string;
  jobId?: string;
  candidateId?: string;
  companyId?: string;
  evaluation?: AIEvaluationResult;
  modelUsed?: string;
  tokenUsage?: { inputTokens: number; outputTokens: number; totalTokens: number };
  latencyMs?: number;
  manualReviewReason?: string;
  failureReason?: string;
}

export interface PersistDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
}

function emitManualReviewEmfMetric(applicationId: string, reason: string) {
  // CloudWatch Embedded Metric Format (EMF) — zero PutMetricData API cost
  console.log(
    JSON.stringify({
      _aws: {
        Timestamp: Date.now(),
        CloudWatchMetrics: [
          {
            Namespace: 'CvPortal/AiPipeline',
            Dimensions: [['Stage']],
            Metrics: [{ Name: 'NeedsManualReviewCount', Unit: 'Count' }]
          }
        ]
      },
      Stage: process.env.STAGE || 'dev',
      NeedsManualReviewCount: 1,
      applicationId,
      reason
    })
  );
}

export async function persistPipelineResult(event: PersistEvent, deps: PersistDeps = {}) {
  if (!event.applicationId) {
    return {
      skipped: true,
      reason: 'NO_APPLICATION_ID'
    };
  }

  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const now = new Date().toISOString();
  const applicationId = event.applicationId;

  if (event.persistMode === 'MANUAL_REVIEW') {
    const reason = event.manualReviewReason || 'LOW_OCR_CONFIDENCE';
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
        UpdateExpression:
          'SET aiStatus = :manual, manualReviewReason = :reason, updatedAt = :now',
        ExpressionAttributeValues: {
          ':manual': 'NEEDS_MANUAL_REVIEW',
          ':reason': reason,
          ':now': now
        }
      })
    );
    emitManualReviewEmfMetric(applicationId, reason);
    return {
      applicationId,
      jobId: event.jobId,
      candidateId: event.candidateId,
      companyId: event.companyId,
      aiStatus: 'NEEDS_MANUAL_REVIEW',
      manualReviewReason: reason
    };
  }

  if (event.persistMode === 'FAILED') {
    const reason = event.failureReason || 'PIPELINE_EXECUTION_FAILED';
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
        UpdateExpression: 'SET aiStatus = :failed, failureReason = :reason, updatedAt = :now',
        ExpressionAttributeValues: {
          ':failed': 'FAILED',
          ':reason': reason,
          ':now': now
        }
      })
    );
    return {
      applicationId,
      jobId: event.jobId,
      candidateId: event.candidateId,
      companyId: event.companyId,
      aiStatus: 'FAILED',
      failureReason: reason
    };
  }

  // COMPLETED
  if (!event.evaluation) {
    throw new Error('Missing evaluation payload for COMPLETED persistMode');
  }

  const appRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
    })
  );
  const app = (appRes.Item || {}) as Record<string, unknown>;
  const currentVersion = typeof app.evalVersion === 'number' ? app.evalVersion : 0;
  const nextVersion = currentVersion + 1;
  const evalSk = `EVAL#v${String(nextVersion).padStart(3, '0')}`;
  const gsi1Sk = `SCORE#${padScore(event.evaluation.totalScore)}#${applicationId}`;
  const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `APP#${applicationId}`,
              SK: evalSk,
              entityType: 'AI_EVAL_VERSION',
              applicationId,
              version: nextVersion,
              evaluation: event.evaluation,
              totalScore: event.evaluation.totalScore,
              matchLevel: event.evaluation.matchLevel,
              modelUsed: event.modelUsed || 'anthropic.claude-haiku',
              tokenUsage: event.tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
              latencyMs: event.latencyMs || 0,
              scoredBy: 'AI',
              evaluatedAt: now
            },
            ConditionExpression: 'attribute_not_exists(PK)'
          }
        },
        {
          Update: {
            TableName: tableName,
            Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
            UpdateExpression:
              'SET aiStatus = :completed, aiScore = :score, matchLevel = :ml, aiEvaluation = :eval, GSI1SK = :gsi1sk, evalVersion = :ver, scoredBy = :ai, evaluatedAt = :now, updatedAt = :now',
            ExpressionAttributeValues: {
              ':completed': 'COMPLETED',
              ':score': event.evaluation.totalScore,
              ':ml': event.evaluation.matchLevel,
              ':eval': event.evaluation,
              ':gsi1sk': gsi1Sk,
              ':ver': nextVersion,
              ':ai': 'AI',
              ':now': now
            }
          }
        },
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `APP#${applicationId}`,
              SK: `AUDIT#${now}#${auditId}`,
              GSI1PK: 'ACTOR#SYSTEM',
              GSI1SK: `AUDIT#${now}`,
              entityType: 'AUDIT_TRAIL',
              applicationId,
              actorId: 'SYSTEM',
              actorRole: 'system',
              action: 'AI_SCORING_COMPLETED',
              details: {
                evalVersion: nextVersion,
                totalScore: event.evaluation.totalScore,
                matchLevel: event.evaluation.matchLevel,
                modelUsed: event.modelUsed
              },
              timestamp: now
            }
          }
        }
      ]
    })
  );

  return {
    applicationId,
    jobId: event.jobId || String(app.jobId || ''),
    candidateId: event.candidateId || String(app.candidateId || ''),
    companyId: event.companyId || String(app.companyId || ''),
    aiStatus: 'COMPLETED',
    aiScore: event.evaluation.totalScore,
    matchLevel: event.evaluation.matchLevel,
    evalVersion: nextVersion
  };
}

export const handler = async (event: PersistEvent) => {
  return persistPipelineResult(event);
};

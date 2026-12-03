import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import {
  CognitoIdentityProviderClient,
  AdminDisableUserCommand,
  ListUsersCommand
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { logInfo, logWarn } from '../../../shared/logger.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || '';
const USER_POOL_ID = process.env.USER_POOL_ID || '';

const defaultS3 = new S3Client({ region });
const defaultCognito = new CognitoIdentityProviderClient({ region });

export interface DsrAnonymizeEvent {
  requestId: string;
  userId: string;
  cognitoUsername?: string;
  approvedBy: string;
}

export interface DsrAnonymizeDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  cognitoClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  bucketName?: string;
  userPoolId?: string;
}

export async function executeDsrAnonymization(
  event: DsrAnonymizeEvent,
  deps: DsrAnonymizeDeps = {}
) {
  const startedAt = Date.now();
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const cognito =
    deps.cognitoClient ||
    (defaultCognito as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const userPoolId = deps.userPoolId || USER_POOL_ID;

  const now = new Date().toISOString();
  const { requestId, userId, approvedBy } = event;

  // 1. Fetch all candidate applications via GSI2
  const appsRes = await ddb.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :appPrefix)',
      ExpressionAttributeValues: {
        ':upk': `USER#${userId}`,
        ':appPrefix': 'APP#'
      }
    })
  );
  const apps = (appsRes.Items as Array<Record<string, unknown>>) || [];

  let deletedS3Objects = 0;
  let anonymizedApplications = 0;

  for (const app of apps) {
    const applicationId = String(app.applicationId || '');
    const snapshot = (app.submittedCvSnapshot || {}) as Record<string, unknown>;
    const s3Keys = [
      typeof app.s3Key === 'string' && app.s3Key ? app.s3Key : '',
      typeof snapshot.immutablePdfS3Key === 'string' && snapshot.immutablePdfS3Key
        ? snapshot.immutablePdfS3Key
        : '',
      applicationId ? `verified/${applicationId}/sanitized.txt` : ''
    ].filter(Boolean);

    for (const key of s3Keys) {
      if (!bucketName) continue;
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }));
        deletedS3Objects += 1;
      } catch (err) {
        logWarn('DSR_S3_DELETE_WARN', { requestId, userId, key, error: String(err) });
      }
    }

    if (applicationId) {
      const rawEval = app.aiEvaluation as Record<string, unknown> | undefined;
      const anonymizedEval = rawEval
        ? {
            ...rawEval,
            executiveSummary: '[ANONYMIZED BY DSR]',
            keyStrengths: [],
            areasForImprovement: [],
            suggestedInterviewQuestions: []
          }
        : undefined;

      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
          UpdateExpression:
            'SET candidateId = :anon, candidateName = :anon, candidateEmail = :empty, candidatePhone = :empty, s3Key = :empty, GSI2PK = :anonPk, anonymizedAt = :now, updatedAt = :now' +
            (anonymizedEval ? ', aiEvaluation = :anonEval' : ''),
          ExpressionAttributeValues: {
            ':anon': 'ANONYMIZED_USER',
            ':empty': '',
            ':anonPk': 'USER#ANONYMIZED_USER',
            ':now': now,
            ...(anonymizedEval ? { ':anonEval': anonymizedEval } : {})
          }
        })
      );

      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            PK: `APP#${applicationId}`,
            SK: `AUDIT#${now}#dsr`,
            GSI1PK: `ACTOR#${approvedBy}`,
            GSI1SK: `AUDIT#${now}`,
            entityType: 'AUDIT_TRAIL',
            applicationId,
            actorId: approvedBy,
            actorRole: 'admin',
            action: 'DSR_ANONYMIZED',
            details: { requestId },
            timestamp: now
          }
        })
      );

      anonymizedApplications += 1;
    }
  }

  // 2. Remove candidate from all company Talent Pools
  const poolRes = await ddb.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :compPrefix)',
      ExpressionAttributeValues: {
        ':upk': `USER#${userId}`,
        ':compPrefix': 'COMPANY#'
      }
    })
  );
  const poolItems = (poolRes.Items as Array<Record<string, unknown>>) || [];
  await Promise.all(
    poolItems.map((item) =>
      ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: String(item.PK), SK: String(item.SK) }
        })
      )
    )
  );

  // 3. Delete USER# PII records (PROFILE, METADATA, CV#*, CV_MATCH#*, ACTIVE_APP#*, AI_QUOTA#*) and all CV# sub-items + S3 files
  const userItemsRes = await ddb.send(
    new QueryCommand({
      TableName: tableName,
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': `USER#${userId}` }
    })
  );
  const userItems = (userItemsRes.Items as Array<Record<string, unknown>>) || [];

  // Clean up CV#<cvId> child records & S3 objects first
  const cvItems = userItems.filter((item) => String(item.SK || '').startsWith('CV#'));
  for (const cvItem of cvItems) {
    const cvId = String(cvItem.cvId || String(cvItem.SK || '').replace('CV#', ''));
    if (typeof cvItem.originalS3Key === 'string' && cvItem.originalS3Key && bucketName) {
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: cvItem.originalS3Key }));
        deletedS3Objects += 1;
      } catch (err) {
        logWarn('DSR_CV_S3_DELETE_WARN', { requestId, userId, key: cvItem.originalS3Key, error: String(err) });
      }
    }
    if (!cvId) continue;
    const cvChildrenRes = await ddb.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :cvpk',
        ExpressionAttributeValues: { ':cvpk': `CV#${cvId}` }
      })
    );
    const cvChildren = (cvChildrenRes.Items as Array<Record<string, unknown>>) || [];
    for (const child of cvChildren) {
      const childKeys = [
        child.pdfS3Key,
        child.structuredJsonS3Key,
        child.sanitizedTextS3Key,
        child.proposalS3Key,
        child.analysisS3Key
      ].filter((k): k is string => typeof k === 'string' && k.length > 0);
      for (const s3Key of childKeys) {
        if (!bucketName) continue;
        try {
          await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: s3Key }));
          deletedS3Objects += 1;
        } catch (err) {
          logWarn('DSR_CV_CHILD_S3_DELETE_WARN', { requestId, userId, key: s3Key, error: String(err) });
        }
      }
      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `CV#${cvId}`, SK: String(child.SK) }
        })
      );
    }
  }

  const toDelete = userItems.filter((item) => {
    const sk = String(item.SK || '');
    return (
      sk === 'PROFILE' ||
      sk === 'METADATA' ||
      sk.startsWith('CV#') ||
      sk.startsWith('CV_MATCH#') ||
      sk.startsWith('ACTIVE_APP#') ||
      sk.startsWith('AI_QUOTA#')
    );
  });
  await Promise.all(
    toDelete.map((item) =>
      ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `USER#${userId}`, SK: String(item.SK) }
        })
      )
    )
  );

  // Write immutable REVOKED_ALL consent record and update user's DSR copy
  await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        PK: `USER#${userId}`,
        SK: `CONSENT#${now}#REVOKED_ALL`,
        entityType: 'CONSENT_LOG',
        userId,
        purpose: 'ALL',
        status: 'REVOKED_ALL',
        requestId,
        grantedAt: now
      }
    })
  );

  // 4. Disable Cognito account
  let cognitoDisabled = false;
  if (userPoolId) {
    let targetUsername = event.cognitoUsername;
    try {
      if (!targetUsername) {
        const listRes = await cognito.send(
          new ListUsersCommand({
            UserPoolId: userPoolId,
            Filter: `sub = "${userId}"`,
            Limit: 1
          })
        );
        const users = (listRes.Users as Array<{ Username?: string }>) || [];
        targetUsername = users[0]?.Username;
      }

      if (targetUsername) {
        await cognito.send(
          new AdminDisableUserCommand({
            UserPoolId: userPoolId,
            Username: targetUsername
          })
        );
        cognitoDisabled = true;
      }
    } catch (err: unknown) {
      // Fallback lookup by sub if stored username didn't match
      try {
        const listRes = await cognito.send(
          new ListUsersCommand({
            UserPoolId: userPoolId,
            Filter: `sub = "${userId}"`,
            Limit: 1
          })
        );
        const users = (listRes.Users as Array<{ Username?: string }>) || [];
        if (users[0]?.Username) {
          await cognito.send(
            new AdminDisableUserCommand({
              UserPoolId: userPoolId,
              Username: users[0].Username
            })
          );
          cognitoDisabled = true;
        }
      } catch (innerErr) {
        logWarn('DSR_COGNITO_DISABLE_WARN', {
          requestId,
          userId,
          error: innerErr instanceof Error ? innerErr.message : String(innerErr),
          firstError: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }

  const summary = {
    deletedS3Objects,
    anonymizedApplications,
    removedPoolEntries: poolItems.length,
    deletedUserRecords: toDelete.length,
    cognitoDisabled
  };

  // 5. Mark DSR request COMPLETED
  const dsrCopyRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `USER#${userId}`, SK: `DSR#${requestId}` }
    })
  );

  await ddb.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { PK: `DSR#${requestId}`, SK: 'METADATA' },
      UpdateExpression:
        'SET #st = :completed, GSI1SK = :gsi1sk, approvedBy = :admin, completedAt = :now, summary = :sum',
      ExpressionAttributeNames: { '#st': 'status' },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':gsi1sk': `STATUS#COMPLETED#${now}`,
        ':admin': approvedBy,
        ':now': now,
        ':sum': summary
      }
    })
  );

  if (dsrCopyRes.Item) {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${userId}`, SK: `DSR#${requestId}` },
        UpdateExpression: 'SET #st = :completed, completedAt = :now, summary = :sum',
        ExpressionAttributeNames: { '#st': 'status' },
        ExpressionAttributeValues: {
          ':completed': 'COMPLETED',
          ':now': now,
          ':sum': summary
        }
      })
    );
  }

  logInfo('DSR_ANONYMIZATION_COMPLETED', {
    requestId,
    userId,
    approvedBy,
    executionTimeMs: Date.now() - startedAt,
    ...summary
  });

  return {
    requestId,
    userId,
    status: 'COMPLETED',
    completedAt: now,
    summary
  };
}

export const handler = async (event: DsrAnonymizeEvent) => {
  return executeDsrAnonymization(event);
};

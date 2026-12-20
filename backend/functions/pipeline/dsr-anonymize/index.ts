import { S3Client, DeleteObjectCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import {
  CognitoIdentityProviderClient,
  AdminDisableUserCommand,
  AdminUserGlobalSignOutCommand,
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

async function queryAll(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  input: Record<string, unknown>
): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(
      new QueryCommand({
        ...(input as ConstructorParameters<typeof QueryCommand>[0]),
        ...(ExclusiveStartKey ? { ExclusiveStartKey } : {})
      })
    );
    const batch = (res?.Items as Array<Record<string, unknown>> | undefined) || [];
    items.push(...batch);
    ExclusiveStartKey = res?.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (ExclusiveStartKey);
  return items;
}

function isNoSuchKeyError(err: unknown): boolean {
  const name = (err as { name?: string })?.name || '';
  return name === 'NoSuchKey' || name === 'NotFound';
}

function isUnsupportedMockCommand(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('does not implement');
}

async function deleteS3ObjectAllVersions(
  s3: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  bucketName: string,
  key: string
): Promise<number> {
  if (!bucketName || !key) return 0;
  let versionedTargets: Array<{ versionId?: string }> = [];
  let listSupported = true;
  let keyMarker: string | undefined;
  let versionIdMarker: string | undefined;

  try {
    do {
      const listRes = await s3.send(
        new ListObjectVersionsCommand({
          Bucket: bucketName,
          Prefix: key,
          ...(keyMarker ? { KeyMarker: keyMarker } : {}),
          ...(versionIdMarker ? { VersionIdMarker: versionIdMarker } : {})
        })
      );
      const versions = ((listRes?.Versions as Array<{ Key?: string; VersionId?: string }> | undefined) || [])
        .filter((v) => v.Key === key);
      const markers = ((listRes?.DeleteMarkers as Array<{ Key?: string; VersionId?: string }> | undefined) || [])
        .filter((m) => m.Key === key);
      for (const v of versions) versionedTargets.push({ versionId: v.VersionId });
      for (const m of markers) versionedTargets.push({ versionId: m.VersionId });

      if (listRes?.IsTruncated) {
        keyMarker = listRes.NextKeyMarker as string | undefined;
        versionIdMarker = listRes.NextVersionIdMarker as string | undefined;
      } else {
        keyMarker = undefined;
        versionIdMarker = undefined;
      }
    } while (keyMarker);
  } catch (err) {
    if (isUnsupportedMockCommand(err)) {
      listSupported = false;
    } else if (!isNoSuchKeyError(err)) {
      throw err;
    }
  }

  let deletedCount = 0;
  if (listSupported && versionedTargets.length > 0) {
    for (const target of versionedTargets) {
      try {
        await s3.send(
          new DeleteObjectCommand({
            Bucket: bucketName,
            Key: key,
            ...(target.versionId ? { VersionId: target.versionId } : {})
          })
        );
        deletedCount += 1;
      } catch (err) {
        if (!isNoSuchKeyError(err)) throw err;
      }
    }
    return deletedCount;
  }

  try {
    await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: key }));
    deletedCount += 1;
  } catch (err) {
    if (!isNoSuchKeyError(err)) throw err;
  }
  return deletedCount;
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

  // 0. Read user profile before deletion so EMAIL# and COMPANY#/MEMBER# can also be cleaned up
  const profileRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
    })
  );
  const userProfile = (profileRes?.Item as Record<string, unknown> | undefined) || {};
  const userEmail = typeof userProfile.email === 'string' ? userProfile.email.trim().toLowerCase() : '';
  const userCompanyId = typeof userProfile.companyId === 'string' ? userProfile.companyId.trim() : '';

  // 1. Fetch all candidate applications via GSI2 (paginated)
  const apps = await queryAll(ddb, {
    TableName: tableName,
    IndexName: 'GSI2',
    KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :appPrefix)',
    ExpressionAttributeValues: {
      ':upk': `USER#${userId}`,
      ':appPrefix': 'APP#'
    }
  });

  let deletedS3Objects = 0;
  let anonymizedApplications = 0;

  for (const app of apps) {
    const applicationId = String(app.applicationId || '');
    const snapshot = (app.submittedCvSnapshot || {}) as Record<string, unknown>;
    const s3Keys = [
      ...new Set(
        [
          typeof app.s3Key === 'string' && app.s3Key ? app.s3Key : '',
          typeof snapshot.immutablePdfS3Key === 'string' && snapshot.immutablePdfS3Key
            ? snapshot.immutablePdfS3Key
            : '',
          applicationId ? `verified/${applicationId}/sanitized.txt` : ''
        ].filter(Boolean)
      )
    ];

    for (const key of s3Keys) {
      if (!bucketName) continue;
      deletedS3Objects += await deleteS3ObjectAllVersions(s3, bucketName, key);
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
            'SET candidateId = :anon, candidateName = :anon, candidateEmail = :empty, candidatePhone = :empty, s3Key = :empty, cvName = :anonCv, submittedCvSnapshot = :emptySnap, GSI2PK = :anonPk, anonymizedAt = :now, updatedAt = :now' +
            (anonymizedEval ? ', aiEvaluation = :anonEval' : ''),
          ExpressionAttributeValues: {
            ':anon': 'ANONYMIZED_USER',
            ':empty': '',
            ':anonCv': 'ANONYMIZED_CV',
            ':emptySnap': {},
            ':anonPk': 'USER#ANONYMIZED_USER',
            ':now': now,
            ...(anonymizedEval ? { ':anonEval': anonymizedEval } : {})
          }
        })
      );

      // Anonymize historical EVAL#v* records under APP#<applicationId>
      const evalItems = await queryAll(ddb, {
        TableName: tableName,
        KeyConditionExpression: 'PK = :appPk AND begins_with(SK, :evalPrefix)',
        ExpressionAttributeValues: {
          ':appPk': `APP#${applicationId}`,
          ':evalPrefix': 'EVAL#'
        }
      });
      for (const evalItem of evalItems) {
        const rawVersionEval = evalItem.evaluation as Record<string, unknown> | undefined;
        const anonymizedVersionEval = rawVersionEval
          ? {
              ...rawVersionEval,
              executiveSummary: '[ANONYMIZED BY DSR]',
              keyStrengths: [],
              areasForImprovement: [],
              suggestedInterviewQuestions: []
            }
          : undefined;
        await ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `APP#${applicationId}`, SK: String(evalItem.SK) },
            UpdateExpression:
              'SET anonymizedAt = :now' + (anonymizedVersionEval ? ', evaluation = :anonEval' : ''),
            ExpressionAttributeValues: {
              ':now': now,
              ...(anonymizedVersionEval ? { ':anonEval': anonymizedVersionEval } : {})
            }
          })
        );
      }

      if (typeof app.documentId === 'string' && app.documentId) {
        await ddb.send(
          new DeleteCommand({
            TableName: tableName,
            Key: { PK: `DOC#${app.documentId}`, SK: 'METADATA' }
          })
        );
      }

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

  // 2. Remove candidate from all company Talent Pools (paginated)
  const poolItems = await queryAll(ddb, {
    TableName: tableName,
    IndexName: 'GSI2',
    KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :compPrefix)',
    ExpressionAttributeValues: {
      ':upk': `USER#${userId}`,
      ':compPrefix': 'COMPANY#'
    }
  });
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

  // 3. Delete USER# PII records (PROFILE, METADATA, CV#*, CV_MATCH#*, ACTIVE_APP#*, AI_QUOTA#*, NOTIF_PREFS) and all CV# sub-items + S3 files
  const userItems = await queryAll(ddb, {
    TableName: tableName,
    KeyConditionExpression: 'PK = :pk',
    ExpressionAttributeValues: { ':pk': `USER#${userId}` }
  });

  // Clean up CV#<cvId> child records & S3 objects first
  const cvItems = userItems.filter((item) => String(item.SK || '').startsWith('CV#'));
  for (const cvItem of cvItems) {
    const cvId = String(cvItem.cvId || String(cvItem.SK || '').replace('CV#', ''));
    const rootKeys = [
      ...new Set(
        [cvItem.originalS3Key, cvItem.quarantineS3Key, cvItem.s3Key].filter(
          (k): k is string => typeof k === 'string' && k.length > 0
        )
      )
    ];
    for (const rootKey of rootKeys) {
      if (!bucketName) continue;
      deletedS3Objects += await deleteS3ObjectAllVersions(s3, bucketName, rootKey);
    }
    if (!cvId) continue;
    const cvChildren = await queryAll(ddb, {
      TableName: tableName,
      KeyConditionExpression: 'PK = :cvpk',
      ExpressionAttributeValues: { ':cvpk': `CV#${cvId}` }
    });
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
        deletedS3Objects += await deleteS3ObjectAllVersions(s3, bucketName, s3Key);
      }
      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `CV#${cvId}`, SK: String(child.SK) }
        })
      );
    }
  }

  // Delete S3 artifacts referenced by USER# CV_MATCH#* items
  const matchItems = userItems.filter((item) => String(item.SK || '').startsWith('CV_MATCH#'));
  for (const matchItem of matchItems) {
    if (typeof matchItem.resultS3Key === 'string' && matchItem.resultS3Key && bucketName) {
      deletedS3Objects += await deleteS3ObjectAllVersions(s3, bucketName, matchItem.resultS3Key);
    }
  }

  const toDelete = userItems.filter((item) => {
    const sk = String(item.SK || '');
    return (
      sk === 'PROFILE' ||
      sk === 'METADATA' ||
      sk === 'NOTIF_PREFS' ||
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

  // Clean up EMAIL_LOOKUP, notifications, WebSocket connections, and company membership if present
  if (userEmail) {
    await ddb.send(
      new DeleteCommand({
        TableName: tableName,
        Key: { PK: `EMAIL#${userEmail}`, SK: `USER#${userId}` }
      })
    );
  }
  if (userCompanyId) {
    await ddb.send(
      new DeleteCommand({
        TableName: tableName,
        Key: { PK: `COMPANY#${userCompanyId}`, SK: `MEMBER#${userId}` }
      })
    );
  }
  const notifItems = await queryAll(ddb, {
    TableName: tableName,
    KeyConditionExpression: 'PK = :npk',
    ExpressionAttributeValues: { ':npk': `NOTIF#${userId}` }
  });
  await Promise.all(
    notifItems.map((item) =>
      ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `NOTIF#${userId}`, SK: String(item.SK) }
        })
      )
    )
  );
  const wsItems = await queryAll(ddb, {
    TableName: tableName,
    IndexName: 'GSI2',
    KeyConditionExpression: 'GSI2PK = :wspk',
    ExpressionAttributeValues: { ':wspk': `WSUSER#${userId}` }
  });
  await Promise.all(
    wsItems.flatMap((item) => {
      const connId = String(item.connectionId || String(item.PK || '').replace('WSCONN#', ''));
      const keys = [{ PK: `WSCONN#${connId}`, SK: 'METADATA' }];
      if (connId) keys.push({ PK: `WSCONN_COMP#${connId}`, SK: 'METADATA' });
      return keys.map((Key) => ddb.send(new DeleteCommand({ TableName: tableName, Key })));
    })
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

  // 4. Disable Cognito account and revoke all active sessions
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
        await Promise.all([
          cognito.send(
            new AdminDisableUserCommand({
              UserPoolId: userPoolId,
              Username: targetUsername
            })
          ),
          cognito.send(
            new AdminUserGlobalSignOutCommand({
              UserPoolId: userPoolId,
              Username: targetUsername
            })
          )
        ]);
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
          await Promise.all([
            cognito.send(
              new AdminDisableUserCommand({
                UserPoolId: userPoolId,
                Username: users[0].Username
              })
            ),
            cognito.send(
              new AdminUserGlobalSignOutCommand({
                UserPoolId: userPoolId,
                Username: users[0].Username
              })
            )
          ]);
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

  // 5. Mark DSR request COMPLETED and scrub PII fields on DSR# metadata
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
        'SET #st = :completed, GSI1SK = :gsi1sk, approvedBy = :admin, completedAt = :now, summary = :sum, userEmail = :empty, userName = :anon, cognitoUsername = :empty',
      ExpressionAttributeNames: { '#st': 'status' },
      ExpressionAttributeValues: {
        ':completed': 'COMPLETED',
        ':gsi1sk': `STATUS#COMPLETED#${now}`,
        ':admin': approvedBy,
        ':now': now,
        ':sum': summary,
        ':empty': '',
        ':anon': 'ANONYMIZED_USER'
      }
    })
  );

  if (dsrCopyRes?.Item) {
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

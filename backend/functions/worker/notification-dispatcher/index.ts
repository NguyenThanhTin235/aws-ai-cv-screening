import crypto from 'node:crypto';
import type { SQSEvent, SQSBatchResponse, SQSBatchItemFailure } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { buildSystemNotificationEmail } from '../../../shared/email/templates.js';
import { logInfo, logWarn } from '../../../shared/logger.js';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationCategory,
  type NotificationEventPayload,
  type NotificationPreferences
} from '../../../shared/notifications/types.js';

const region = process.env.AWS_REGION || 'us-east-1';
const WS_API_ENDPOINT = process.env.WS_API_ENDPOINT || '';
const SES_SENDER_EMAIL = process.env.SES_SENDER_EMAIL || 'tinthanhn81@gmail.com';
const defaultSes = new SESClient({ region });
const wsClientCache = new Map<string, ApiGatewayManagementApiClient>();

function getWsClient(endpoint: string): ApiGatewayManagementApiClient {
  let cached = wsClientCache.get(endpoint);
  if (!cached) {
    cached = new ApiGatewayManagementApiClient({ endpoint });
    wsClientCache.set(endpoint, cached);
  }
  return cached;
}

export interface NotificationDispatcherDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sesClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  wsClient?: { send: (cmd: unknown) => Promise<unknown> };
  tableName?: string;
  wsEndpoint?: string;
  senderEmail?: string;
}

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  APPLICATION: 'HỒ SƠ ỨNG TUYỂN',
  INTERVIEW: 'LỊCH PHỎNG VẤN',
  JOB_MODERATION: 'KIỂM DUYỆT TIN TUYỂN DỤNG',
  SYSTEM: 'THÔNG BÁO HỆ THỐNG'
};

interface ResolvedRecipient {
  userId: string;
  email?: string;
  name?: string;
}

function isChannelEnabled(prefs: NotificationPreferences, category: NotificationCategory): boolean {
  if (category === 'APPLICATION') return prefs.channels.applicationUpdates !== false;
  if (category === 'INTERVIEW') return prefs.channels.interviewAlerts !== false;
  if (category === 'JOB_MODERATION') return prefs.channels.jobModeration !== false;
  if (category === 'SYSTEM') return prefs.channels.systemAlerts !== false;
  return true;
}

function isPermanentSesError(errName: string, errMsg: string): boolean {
  const lower = `${errName} ${errMsg}`.toLowerCase();
  return (
    lower.includes('messagerejected') ||
    lower.includes('not verified') ||
    lower.includes('mailfromdomainnotverified') ||
    lower.includes('invalidparametervalue') ||
    lower.includes('account is in sandbox')
  );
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
    items.push(...((res?.Items as Array<Record<string, unknown>> | undefined) || []));
    ExclusiveStartKey = res?.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (ExclusiveStartKey);
  return items;
}

export async function resolveRecipients(
  payload: NotificationEventPayload,
  deps: NotificationDispatcherDeps = {}
): Promise<ResolvedRecipient[]> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;

  if (payload.recipientUserId) {
    return [
      {
        userId: payload.recipientUserId,
        email: payload.recipientEmail,
        name: payload.recipientName
      }
    ];
  }

  if (payload.recipientRole === 'admin') {
    const adminRoles = ['ROLE#SUPER_ADMIN', 'ROLE#OPS_ADMIN', 'ROLE#MODERATOR', 'ROLE#ADMIN'];
    const roleResults = await Promise.all(
      adminRoles.map((rolePk) =>
        queryAll(ddb, {
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: { ':pk': rolePk }
        })
      )
    );
    const deduped = new Map<string, ResolvedRecipient>();
    for (const items of roleResults) {
      for (const item of items) {
        const uid = String(item.userId || '');
        if (!uid || deduped.has(uid)) continue;
        deduped.set(uid, {
          userId: uid,
          email: item.email ? String(item.email) : undefined,
          name: item.fullName ? String(item.fullName) : 'Quản trị viên'
        });
      }
    }
    return Array.from(deduped.values());
  }

  if (payload.recipientRole === 'recruiter' && payload.companyId) {
    const memberItems = await queryAll(ddb, {
      TableName: tableName,
      KeyConditionExpression: 'PK = :company AND begins_with(SK, :memberPrefix)',
      ExpressionAttributeValues: {
        ':company': `COMPANY#${payload.companyId}`,
        ':memberPrefix': 'MEMBER#'
      }
    });
    const deduped = new Map<string, ResolvedRecipient>();
    for (const item of memberItems) {
      if (typeof item.accountStatus === 'string' && item.accountStatus !== 'ACTIVE') continue;
      const uid = String(item.userId || String(item.SK || '').replace('MEMBER#', ''));
      if (!uid || deduped.has(uid)) continue;
      deduped.set(uid, {
        userId: uid,
        email: item.email ? String(item.email) : undefined,
        name: item.fullName ? String(item.fullName) : 'Nhà tuyển dụng'
      });
    }
    return Array.from(deduped.values());
  }

  return [];
}

async function pushRealtimeToUser(
  userId: string,
  notification: Record<string, unknown>,
  deps: NotificationDispatcherDeps = {}
): Promise<void> {
  const wsEndpoint = deps.wsEndpoint ?? WS_API_ENDPOINT;
  if (!wsEndpoint) return;
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;

  try {
    const connItems = await queryAll(ddb, {
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :prefix)',
      ExpressionAttributeValues: {
        ':pk': `WSUSER#${userId}`,
        ':prefix': 'CONN#'
      }
    });
    const connIds = connItems.map((item) => String(item.connectionId || '')).filter(Boolean);

    if (connIds.length === 0) return;

    const wsClient = deps.wsClient || getWsClient(wsEndpoint);
    const messagePayload = JSON.stringify({
      type: 'NOTIFICATION_CREATED',
      notification,
      at: new Date().toISOString()
    });

    await Promise.all(
      connIds.map(async (connectionId) => {
        try {
          await wsClient.send(
            new PostToConnectionCommand({
              ConnectionId: connectionId,
              Data: Buffer.from(messagePayload)
            })
          );
        } catch (err: unknown) {
          const status =
            (err as { statusCode?: number; $metadata?: { httpStatusCode?: number } })?.statusCode ||
            (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
          const errName = (err as { name?: string })?.name;
          if (status === 410 || errName === 'GoneException') {
            await Promise.allSettled([
              ddb.send(
                new DeleteCommand({
                  TableName: tableName,
                  Key: { PK: `WSCONN#${connectionId}`, SK: 'METADATA' }
                })
              ),
              ddb.send(
                new DeleteCommand({
                  TableName: tableName,
                  Key: { PK: `WSCONN_COMP#${connectionId}`, SK: 'METADATA' }
                })
              )
            ]);
          }
        }
      })
    );
  } catch (err) {
    logWarn('NOTIF_WS_PUSH_WARNING', {
      userId,
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

export async function processPayload(
  payload: NotificationEventPayload,
  deps: NotificationDispatcherDeps = {}
): Promise<void> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const ses = deps.sesClient || (defaultSes as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const senderEmail = deps.senderEmail || SES_SENDER_EMAIL;

  const recipients = await resolveRecipients(payload, deps);
  if (recipients.length === 0) {
    logWarn('NOTIF_NO_RECIPIENTS', {
      eventType: payload.eventType,
      idempotencyKey: payload.idempotencyKey
    });
    return;
  }

  for (const target of recipients) {
    if (!target.userId || target.userId === 'ANONYMIZED_USER') continue;

    const now = new Date().toISOString();
    const nowSec = Math.floor(Date.now() / 1000);
    const idempPk = `IDEMP#NOTIF#${payload.idempotencyKey}#${target.userId}`;

    // 1. Check Two-Phase Idempotency state
    const existingRes = await ddb.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: idempPk, SK: 'METADATA' }
      })
    );
    const existingIdemp = existingRes?.Item as Record<string, unknown> | undefined;
    if (existingIdemp?.status === 'COMPLETED') {
      logInfo('NOTIF_DEDUP_SKIPPED', {
        eventType: payload.eventType,
        userId: target.userId,
        idempotencyKey: payload.idempotencyKey
      });
      continue;
    }

    let inAppDone = Boolean(existingIdemp?.inAppDone);
    let emailDone = Boolean(existingIdemp?.emailDone);

    // 2. Load User Preferences & Profile
    const [prefsRes, profileRes] = await Promise.all([
      ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `USER#${target.userId}`, SK: 'NOTIF_PREFS' }
        })
      ),
      target.email
        ? Promise.resolve({ Item: undefined })
        : ddb.send(
            new GetCommand({
              TableName: tableName,
              Key: { PK: `USER#${target.userId}`, SK: 'PROFILE' }
            })
          )
    ]);

    const rawPrefs = (prefsRes?.Item as Record<string, unknown>) || {};
    const prefs: NotificationPreferences = {
      emailEnabled:
        typeof rawPrefs.emailEnabled === 'boolean'
          ? rawPrefs.emailEnabled
          : DEFAULT_NOTIFICATION_PREFERENCES.emailEnabled,
      inAppEnabled:
        typeof rawPrefs.inAppEnabled === 'boolean'
          ? rawPrefs.inAppEnabled
          : DEFAULT_NOTIFICATION_PREFERENCES.inAppEnabled,
      channels: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.channels,
        ...((rawPrefs.channels as Record<string, boolean>) || {})
      }
    };

    const profile = (profileRes?.Item as Record<string, unknown> | undefined) || {};
    const recipientEmail = target.email || (profile.email ? String(profile.email) : '');
    const recipientName = target.name || (profile.fullName ? String(profile.fullName) : undefined);

    const channelAllowed = isChannelEnabled(prefs, payload.category);
    const shouldCreateInApp = payload.mandatory === true || (prefs.inAppEnabled && channelAllowed);
    const shouldSendEmail =
      payload.sendEmail === true &&
      Boolean(recipientEmail && recipientEmail.includes('@')) &&
      (payload.mandatory === true || (prefs.emailEnabled && channelAllowed));

    let emailStatus: string = payload.sendEmail
      ? recipientEmail
        ? 'SKIPPED_OPT_OUT'
        : 'FAILED'
      : 'NOT_APPLICABLE';
    if (shouldSendEmail) {
      emailStatus = 'QUEUED';
    }

    const notificationId =
      typeof existingIdemp?.notificationId === 'string' && existingIdemp.notificationId
        ? existingIdemp.notificationId
        : `ntf_${crypto.randomUUID()}`;
    const sk =
      typeof existingIdemp?.notificationSk === 'string' && existingIdemp.notificationSk
        ? existingIdemp.notificationSk
        : `TS#${now}#${notificationId}`;

    const notificationItem: Record<string, unknown> = {
      PK: `NOTIF#${target.userId}`,
      SK: sk,
      GSI1PK: `NOTIF_UNREAD#${target.userId}`,
      GSI1SK: sk,
      entityType: 'NOTIFICATION',
      notificationId,
      recipientUserId: target.userId,
      recipientRole: payload.recipientRole,
      eventType: payload.eventType,
      category: payload.category,
      severity: payload.severity,
      title: payload.title,
      summary: payload.summary,
      body: payload.body,
      metadata: {
        ...(payload.metadata || {}),
        ...(payload.actionUrl ? { actionUrl: payload.actionUrl } : {})
      },
      isRead: false,
      emailStatus,
      createdAt: now,
      expire_at: nowSec + 90 * 86400
    };

    // 3. Persist In-App Notification & Push WebSocket (skip if already done in prior retry)
    if (shouldCreateInApp && !inAppDone) {
      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: notificationItem
        })
      );
      inAppDone = true;
      logInfo('NOTIF_INAPP_SAVED', {
        notificationId,
        userId: target.userId,
        eventType: payload.eventType
      });

      await pushRealtimeToUser(
        target.userId,
        {
          notificationId,
          eventType: payload.eventType,
          category: payload.category,
          severity: payload.severity,
          title: payload.title,
          summary: payload.summary,
          body: payload.body,
          metadata: notificationItem.metadata,
          isRead: false,
          emailStatus,
          createdAt: now
        },
        deps
      );
    }

    // 4. Send Email via Amazon SES (skip if already sent/permanently skipped)
    if (shouldSendEmail && !emailDone) {
      const tpl = buildSystemNotificationEmail({
        recipientName,
        title: payload.title,
        summary: payload.summary,
        body: payload.body,
        categoryLabel: CATEGORY_LABELS[payload.category] || 'THÔNG BÁO HỆ THỐNG',
        actionUrl: payload.actionUrl
      });

      try {
        const sesRes = await ses.send(
          new SendEmailCommand({
            Source: senderEmail,
            Destination: { ToAddresses: [recipientEmail] },
            Message: {
              Subject: { Data: tpl.subject, Charset: 'UTF-8' },
              Body: {
                Html: { Data: tpl.html, Charset: 'UTF-8' },
                Text: { Data: tpl.text, Charset: 'UTF-8' }
              }
            }
          })
        );
        const messageId = String(sesRes.MessageId || '');
        emailDone = true;
        logInfo('NOTIF_EMAIL_SENT', {
          notificationId,
          userId: target.userId,
          recipientEmail,
          messageId
        });

        if (shouldCreateInApp) {
          await ddb.send(
            new UpdateCommand({
              TableName: tableName,
              Key: { PK: `NOTIF#${target.userId}`, SK: sk },
              UpdateExpression: 'SET emailStatus = :st, emailMessageId = :mid',
              ExpressionAttributeValues: { ':st': 'SENT', ':mid': messageId }
            })
          );
        }
      } catch (err: unknown) {
        const errName = (err as { name?: string })?.name || 'SesError';
        const errMsg = err instanceof Error ? err.message : String(err);
        const permanent = isPermanentSesError(errName, errMsg);
        const nextEmailStatus = permanent ? 'SKIPPED_SANDBOX' : 'FAILED';

        logWarn('NOTIF_EMAIL_FAILED', {
          notificationId,
          userId: target.userId,
          recipientEmail,
          permanent,
          errorName: errName,
          errorMessage: errMsg
        });

        if (shouldCreateInApp) {
          await ddb.send(
            new UpdateCommand({
              TableName: tableName,
              Key: { PK: `NOTIF#${target.userId}`, SK: sk },
              UpdateExpression: 'SET emailStatus = :st, emailError = :err',
              ExpressionAttributeValues: { ':st': nextEmailStatus, ':err': `${errName}: ${errMsg}` }
            })
          );
        }

        if (!permanent) {
          // Persist partial progress so SQS retry sends email without duplicating in-app notification
          await ddb.send(
            new PutCommand({
              TableName: tableName,
              Item: {
                PK: idempPk,
                SK: 'METADATA',
                entityType: 'NOTIF_IDEMPOTENCY',
                status: 'PARTIAL',
                inAppDone,
                emailDone: false,
                notificationId,
                notificationSk: sk,
                updatedAt: now,
                expire_at: nowSec + 7 * 86400
              }
            })
          );
          throw err;
        }
        emailDone = true;
      }
    }

    // 5. Commit COMPLETED idempotency record only after all enabled channels succeed
    await ddb.send(
      new PutCommand({
        TableName: tableName,
        Item: {
          PK: idempPk,
          SK: 'METADATA',
          entityType: 'NOTIF_IDEMPOTENCY',
          status: 'COMPLETED',
          inAppDone: true,
          emailDone: true,
          notificationId,
          notificationSk: sk,
          createdAt: now,
          expire_at: nowSec + 7 * 86400
        }
      })
    );
  }
}

export async function handleNotificationBatch(
  event: SQSEvent,
  deps: NotificationDispatcherDeps = {}
): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchItemFailure[] = [];
  const records = event.Records || [];
  const CHUNK_SIZE = 5;

  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    const chunk = records.slice(i, i + CHUNK_SIZE);
    const settled = await Promise.allSettled(
      chunk.map(async (record) => {
        const payload = JSON.parse(record.body) as NotificationEventPayload;
        await processPayload(payload, deps);
      })
    );
    settled.forEach((result, idx) => {
      if (result.status === 'rejected') {
        const record = chunk[idx];
        logWarn('NOTIF_DISPATCH_RECORD_FAILED', {
          messageId: record.messageId,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason)
        });
        batchItemFailures.push({ itemIdentifier: record.messageId });
      }
    });
  }

  return { batchItemFailures };
}

export const handler = (event: SQSEvent): Promise<SQSBatchResponse> => handleNotificationBatch(event);

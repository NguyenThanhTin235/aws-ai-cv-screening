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

async function resolveRecipients(payload: NotificationEventPayload): Promise<ResolvedRecipient[]> {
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
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: { ':pk': 'ROLE#ADMIN' }
      })
    );
    const admins = ((res.Items as Array<Record<string, unknown>>) || [])
      .map((item) => ({
        userId: String(item.userId || ''),
        email: item.email ? String(item.email) : undefined,
        name: item.fullName ? String(item.fullName) : 'Quản trị viên'
      }))
      .filter((a) => Boolean(a.userId));

    if (admins.length > 0) return admins;
    return [
      {
        userId: '24480418-2051-7020-843c-74c2686e4f62',
        email: 'admin@cloudjob.vn',
        name: 'Quản trị viên'
      }
    ];
  }

  if (payload.recipientRole === 'recruiter' && payload.companyId) {
    const res = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: { ':pk': 'ROLE#RECRUITER' }
      })
    );
    const recruiters = ((res.Items as Array<Record<string, unknown>>) || [])
      .filter((item) => String(item.companyId || '') === payload.companyId)
      .map((item) => ({
        userId: String(item.userId || ''),
        email: item.email ? String(item.email) : undefined,
        name: item.fullName ? String(item.fullName) : 'Nhà tuyển dụng'
      }))
      .filter((r) => Boolean(r.userId));

    if (recruiters.length > 0) return recruiters;
  }

  return [];
}

async function pushRealtimeToUser(
  userId: string,
  notification: Record<string, unknown>
): Promise<void> {
  if (!WS_API_ENDPOINT) return;
  try {
    const connRes = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `WSUSER#${userId}`,
          ':prefix': 'CONN#'
        }
      })
    );
    const connIds = (connRes.Items || [])
      .map((item) => String(item.connectionId || ''))
      .filter(Boolean);

    if (connIds.length === 0) return;

    const wsClient = new ApiGatewayManagementApiClient({ endpoint: WS_API_ENDPOINT });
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
            await docClient.send(
              new DeleteCommand({
                TableName: TABLE_NAME,
                Key: { PK: `WSCONN#${connectionId}`, SK: 'METADATA' }
              })
            );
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

async function processPayload(payload: NotificationEventPayload): Promise<void> {
  const recipients = await resolveRecipients(payload);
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

    // 1. Idempotency Guard
    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: idempPk,
            SK: 'METADATA',
            entityType: 'NOTIF_IDEMPOTENCY',
            createdAt: now,
            expire_at: nowSec + 7 * 86400
          },
          ConditionExpression: 'attribute_not_exists(PK)'
        })
      );
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
        logInfo('NOTIF_DEDUP_SKIPPED', {
          eventType: payload.eventType,
          userId: target.userId,
          idempotencyKey: payload.idempotencyKey
        });
        continue;
      }
      throw err;
    }

    // 2. Load User Preferences & Profile
    const [prefsRes, profileRes] = await Promise.all([
      docClient.send(
        new GetCommand({
          TableName: TABLE_NAME,
          Key: { PK: `USER#${target.userId}`, SK: 'NOTIF_PREFS' }
        })
      ),
      target.email
        ? Promise.resolve({ Item: undefined })
        : docClient.send(
            new GetCommand({
              TableName: TABLE_NAME,
              Key: { PK: `USER#${target.userId}`, SK: 'PROFILE' }
            })
          )
    ]);

    const rawPrefs = (prefsRes.Item as Record<string, unknown>) || {};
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

    const profile = (profileRes.Item as Record<string, unknown> | undefined) || {};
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

    const notificationId = `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const sk = `TS#${now}#${notificationId}`;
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

    // 3. Persist In-App Notification & Push WebSocket
    if (shouldCreateInApp) {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: notificationItem
        })
      );
      logInfo('NOTIF_INAPP_SAVED', {
        notificationId,
        userId: target.userId,
        eventType: payload.eventType
      });

      await pushRealtimeToUser(target.userId, {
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
      });
    }

    // 4. Send Email via Amazon SES
    if (shouldSendEmail) {
      const tpl = buildSystemNotificationEmail({
        recipientName,
        title: payload.title,
        summary: payload.summary,
        body: payload.body,
        categoryLabel: CATEGORY_LABELS[payload.category] || 'THÔNG BÁO HỆ THỐNG',
        actionUrl: payload.actionUrl
      });

      try {
        const sesRes = await defaultSes.send(
          new SendEmailCommand({
            Source: SES_SENDER_EMAIL,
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
        const messageId = sesRes.MessageId || '';
        logInfo('NOTIF_EMAIL_SENT', {
          notificationId,
          userId: target.userId,
          recipientEmail,
          messageId
        });

        if (shouldCreateInApp) {
          await docClient.send(
            new UpdateCommand({
              TableName: TABLE_NAME,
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
          await docClient.send(
            new UpdateCommand({
              TableName: TABLE_NAME,
              Key: { PK: `NOTIF#${target.userId}`, SK: sk },
              UpdateExpression: 'SET emailStatus = :st, emailError = :err',
              ExpressionAttributeValues: { ':st': nextEmailStatus, ':err': `${errName}: ${errMsg}` }
            })
          );
        }

        if (!permanent) {
          // Transient SES error: throw so SQS retries this message
          throw err;
        }
      }
    }
  }
}

export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const batchItemFailures: SQSBatchItemFailure[] = [];

  for (const record of event.Records || []) {
    try {
      const payload = JSON.parse(record.body) as NotificationEventPayload;
      await processPayload(payload);
    } catch (err) {
      logWarn('NOTIF_DISPATCH_RECORD_FAILED', {
        messageId: record.messageId,
        error: err instanceof Error ? err.message : String(err)
      });
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};

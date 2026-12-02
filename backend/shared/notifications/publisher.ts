import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { logInfo, logWarn } from '../logger.js';
import type { NotificationEventPayload } from './types.js';

const region = process.env.AWS_REGION || 'us-east-1';
const defaultSqs = new SQSClient({ region });

export async function publishNotificationEvent(
  payload: NotificationEventPayload,
  sqsClient?: { send: (cmd: unknown) => Promise<unknown> }
): Promise<boolean> {
  const queueUrl = process.env.NOTIFICATION_QUEUE_URL || '';
  if (!queueUrl) {
    logWarn('NOTIF_QUEUE_NOT_CONFIGURED', {
      eventType: payload.eventType,
      idempotencyKey: payload.idempotencyKey
    });
    return false;
  }

  const sqs = sqsClient || (defaultSqs as unknown as { send: (cmd: unknown) => Promise<unknown> });

  try {
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(payload)
      })
    );
    logInfo('NOTIF_ENQUEUED', {
      eventType: payload.eventType,
      recipientRole: payload.recipientRole,
      recipientUserId: payload.recipientUserId,
      idempotencyKey: payload.idempotencyKey,
      traceId: payload.traceId
    });
    return true;
  } catch (err) {
    logWarn('NOTIF_ENQUEUE_FAILED', {
      eventType: payload.eventType,
      idempotencyKey: payload.idempotencyKey,
      error: err instanceof Error ? err.message : String(err)
    });
    return false;
  }
}

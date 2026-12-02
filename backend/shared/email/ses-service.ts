import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { logInfo, logWarn } from '../logger.js';

const region = process.env.AWS_REGION || 'us-east-1';
const defaultSes = new SESClient({ region });

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  applicationId?: string;
  traceId?: string;
}

export interface SendEmailDeps {
  sesClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  senderEmail?: string;
}

export interface SendEmailResult {
  sent: boolean;
  messageId?: string;
  reason?: string;
}

export async function sendTemplatedEmail(
  input: SendEmailInput,
  deps: SendEmailDeps = {}
): Promise<SendEmailResult> {
  const recipient = (input.to || '').trim();
  if (!recipient || !recipient.includes('@')) {
    return { sent: false, reason: 'INVALID_RECIPIENT_EMAIL' };
  }

  const source = deps.senderEmail || process.env.SES_SENDER_EMAIL || 'tinthanhn81@gmail.com';
  const ses = deps.sesClient || (defaultSes as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });

  try {
    const res = await ses.send(
      new SendEmailCommand({
        Source: source,
        Destination: { ToAddresses: [recipient] },
        Message: {
          Subject: { Data: input.subject, Charset: 'UTF-8' },
          Body: {
            Html: { Data: input.html, Charset: 'UTF-8' },
            Text: { Data: input.text, Charset: 'UTF-8' }
          }
        }
      })
    );
    const messageId = typeof res.MessageId === 'string' ? res.MessageId : undefined;
    logInfo('SES_EMAIL_SENT', {
      applicationId: input.applicationId,
      traceId: input.traceId,
      recipient,
      messageId
    });
    return { sent: true, messageId };
  } catch (err: unknown) {
    const errName = (err as { name?: string })?.name || 'SesError';
    const errMsg = err instanceof Error ? err.message : String(err);
    // Graceful degradation in AWS SES Sandbox when recipient email is not verified
    logWarn('SES_EMAIL_SKIPPED', {
      applicationId: input.applicationId,
      traceId: input.traceId,
      recipient,
      errorName: errName,
      errorMessage: errMsg
    });
    return { sent: false, reason: `${errName}: ${errMsg}` };
  }
}

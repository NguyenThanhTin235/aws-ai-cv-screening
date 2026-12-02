import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { sendTemplatedEmail } from '../../../shared/email/ses-service.js';
import { buildAiCompletedEmail } from '../../../shared/email/templates.js';
import { logInfo } from '../../../shared/logger.js';

export interface SendEmailPipelineEvent {
  applicationId?: string;
  aiScore?: number;
  matchLevel?: string;
}

export interface SendEmailPipelineDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sesClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
}

export async function runSendEmailStep(
  event: SendEmailPipelineEvent,
  deps: SendEmailPipelineDeps = {}
) {
  if (!event.applicationId) {
    return { sent: false, reason: 'NO_APPLICATION_ID' };
  }

  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;

  const appRes = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: { PK: `APP#${event.applicationId}`, SK: 'METADATA' }
    })
  );
  const app = appRes.Item as Record<string, unknown> | undefined;
  if (!app || !app.candidateEmail) {
    return { sent: false, reason: 'NO_CANDIDATE_EMAIL' };
  }

  const candidateId = String(app.candidateId || '');
  if (candidateId === 'ANONYMIZED_USER') {
    return { sent: false, reason: 'ANONYMIZED_USER' };
  }

  if (candidateId) {
    const [prefsRes, userRes] = await Promise.all([
      ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `USER#${candidateId}`, SK: 'NOTIF_PREFS' }
        })
      ),
      ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `USER#${candidateId}`, SK: 'PROFILE' }
        })
      )
    ]);
    const prefsItem = prefsRes.Item as Record<string, unknown> | undefined;
    const userItem = userRes.Item as Record<string, unknown> | undefined;
    if (
      (prefsItem && prefsItem.emailEnabled === false) ||
      (userItem && userItem.consentEmailNotifications === false)
    ) {
      logInfo('SES_EMAIL_OPTED_OUT', { applicationId: event.applicationId, userId: candidateId });
      return { sent: false, reason: 'USER_OPTED_OUT' };
    }
  }

  const tpl = buildAiCompletedEmail({
    candidateName: String(app.candidateName || 'Ứng viên'),
    jobTitle: String(app.jobTitle || 'Vị trí tuyển dụng'),
    companyName: String(app.companyName || 'Doanh nghiệp'),
    aiScore: typeof event.aiScore === 'number' ? event.aiScore : Number(app.aiScore || 0),
    matchLevel: event.matchLevel || String(app.matchLevel || 'COMPLETED')
  });

  return sendTemplatedEmail(
    {
      to: String(app.candidateEmail),
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      applicationId: event.applicationId
    },
    { sesClient: deps.sesClient }
  );
}

export const handler = async (event: SendEmailPipelineEvent) => {
  return runSendEmailStep(event);
};

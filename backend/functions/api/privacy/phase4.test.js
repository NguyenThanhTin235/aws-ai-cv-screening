import test from 'node:test';
import assert from 'node:assert/strict';
import { sendTemplatedEmail } from '../../../dist/shared/email/ses-service.js';
import { buildAiCompletedEmail } from '../../../dist/shared/email/templates.js';
import { handlePrivacy } from '../../../dist/functions/api/privacy/index.js';
import { executeDsrAnonymization } from '../../../dist/functions/pipeline/dsr-anonymize/index.js';
import { handleAdmin } from '../../../dist/functions/api/admin/index.js';

function makeEvent(method, path, body, claims = { sub: 'usr_cdd_1', email: 'cdd@example.com', 'cognito:groups': 'candidate' }) {
  return {
    httpMethod: method,
    path,
    headers: {},
    pathParameters: {},
    queryStringParameters: {},
    body: body ? JSON.stringify(body) : null,
    requestContext: {
      authorizer: { claims }
    }
  };
}

test('SES service degrades gracefully in sandbox when recipient is unverified', async () => {
  const tpl = buildAiCompletedEmail({
    candidateName: 'Nguyen Van A',
    jobTitle: 'Cloud Engineer',
    companyName: 'CloudJob',
    aiScore: 85,
    matchLevel: 'STRONG_MATCH'
  });
  const res = await sendTemplatedEmail(
    { to: 'unverified@example.com', ...tpl },
    {
      sesClient: {
        send: async () => {
          const e = new Error('Email address is not verified.');
          e.name = 'MessageRejected';
          throw e;
        }
      }
    }
  );
  assert.equal(res.sent, false);
  assert.match(res.reason || '', /MessageRejected/);
});

test('POST /api/v1/privacy/consent revokes TALENT_POOL and deletes company pool entries', async () => {
  const deletedKeys = [];
  const res = await handlePrivacy(
    makeEvent('POST', '/api/v1/privacy/consent', { purpose: 'TALENT_POOL', status: 'REVOKED' }),
    {
      docClient: {
        send: async (cmd) => {
          if (cmd.constructor.name === 'QueryCommand') {
            return { Items: [{ PK: 'COMPANY#comp_1', SK: 'POOL#usr_cdd_1' }] };
          }
          if (cmd.constructor.name === 'DeleteCommand') {
            deletedKeys.push(cmd.input.Key);
          }
          return {};
        }
      }
    }
  );
  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.data.removedFromPools, 1);
  assert.equal(deletedKeys.length, 1);
});

test('POST /api/v1/privacy/delete-account rejects invalid confirmationText', async () => {
  const res = await handlePrivacy(
    makeEvent('POST', '/api/v1/privacy/delete-account', { confirmationText: 'WRONG' }),
    { docClient: { send: async () => ({}) } }
  );
  assert.equal(res.statusCode, 400);
});

test('executeDsrAnonymization deletes S3 files, anonymizes APP#, and disables Cognito user', async () => {
  const s3Deleted = [];
  const updates = [];
  let disabledUser = '';

  const out = await executeDsrAnonymization(
    { requestId: 'dsr_1', userId: 'usr_cdd_1', cognitoUsername: 'cdd@example.com', approvedBy: 'usr_adm_1' },
    {
      bucketName: 'test-bucket',
      userPoolId: 'us-east-1_test',
      docClient: {
        send: async (cmd) => {
          const name = cmd.constructor.name;
          if (name === 'QueryCommand') {
            if (cmd.input.ExpressionAttributeValues?.[':appPrefix'] === 'APP#') {
              return {
                Items: [
                  {
                    applicationId: 'app_1',
                    s3Key: 'quarantine/comp_1/job_1/doc_1.pdf',
                    aiEvaluation: { totalScore: 80, executiveSummary: 'Secret PII' }
                  }
                ]
              };
            }
            return { Items: [] };
          }
          if (name === 'UpdateCommand') {
            updates.push(cmd.input);
          }
          return {};
        }
      },
      s3Client: {
        send: async (cmd) => {
          s3Deleted.push(cmd.input.Key);
          return {};
        }
      },
      cognitoClient: {
        send: async (cmd) => {
          if (cmd.constructor.name === 'AdminDisableUserCommand') {
            disabledUser = cmd.input.Username;
          }
          return {};
        }
      }
    }
  );

  assert.equal(out.status, 'COMPLETED');
  assert.equal(s3Deleted.length, 2);
  assert.equal(disabledUser, 'cdd@example.com');
  assert.ok(updates.some((u) => u.Key?.PK === 'APP#app_1' && u.ExpressionAttributeValues[':anon'] === 'ANONYMIZED_USER'));
});

test('Admin API enforces admin role (403 for candidate) and supports single DLQ redrive', async () => {
  const forbidden = await handleAdmin(
    makeEvent('GET', '/api/v1/admin/overview', null),
    { docClient: { send: async () => ({ Items: [] }) } }
  );
  assert.equal(forbidden.statusCode, 403);

  const sqsCalls = [];
  const ok = await handleAdmin(
    makeEvent(
      'POST',
      '/api/v1/admin/dlq/redrive',
      { receiptHandle: 'rh_1', body: '{"test":1}' },
      { sub: 'usr_adm_1', email: 'adm@example.com', 'cognito:groups': 'admin' }
    ),
    {
      cvQueueUrl: 'https://sqs/q',
      cvDlqUrl: 'https://sqs/dlq',
      sqsClient: {
        send: async (cmd) => {
          sqsCalls.push(cmd.constructor.name);
          return {};
        }
      }
    }
  );
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(sqsCalls, ['SendMessageCommand', 'DeleteMessageCommand']);
});

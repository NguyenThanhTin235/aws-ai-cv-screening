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
          if (cmd.constructor.name === 'DeleteObjectCommand') {
            s3Deleted.push(cmd.input.Key);
          }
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
      docClient: { send: async () => ({}) },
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

test('privacy export scopes every DynamoDB query to the authenticated candidate and limits application fields', async () => {
  const queries = [];
  const res = await handlePrivacy(
    makeEvent('GET', '/api/v1/privacy/export-data', null),
    {
      docClient: {
        send: async (cmd) => {
          const input = cmd.input;
          if (cmd.constructor.name === 'GetCommand') {
            if (input.Key.PK === 'RBAC#ROLE') return {};
            assert.equal(input.Key.PK, 'USER#usr_cdd_1');
            return input.Key.SK === 'PROFILE'
              ? { Item: { fullName: 'Candidate One', email: 'cdd@example.com', phone: '0900' } }
              : {};
          }
          queries.push(cmd);
          if (input.ExpressionAttributeValues?.[':prefix'] === 'APP#') {
            return {
              Items: [{
                applicationId: 'app_1', jobId: 'job_1', status: 'SUBMITTED',
                internalRecruiterNote: 'must not export', PK: 'APP#app_1'
              }]
            };
          }
          return { Items: [] };
        }
      }
    }
  );

  assert.equal(res.statusCode, 200);
  const payload = JSON.parse(res.body).data;
  assert.equal(payload.userProfile.userId, 'usr_cdd_1');
  assert.equal(payload.userProfile.email, 'cdd@example.com');
  assert.deepEqual(payload.applications[0], { applicationId: 'app_1', jobId: 'job_1', status: 'SUBMITTED' });
  assert.equal(queries.length, 3);
  assert.ok(queries.every((query) => query.constructor.name === 'QueryCommand'));
  const inputs = queries.map((query) => query.input);
  assert.ok(inputs.some((input) => input.ExpressionAttributeValues[':prefix'] === 'CV#' && input.ExpressionAttributeValues[':pk'] === 'USER#usr_cdd_1'));
  assert.ok(inputs.some((input) => input.ExpressionAttributeValues[':prefix'] === 'CONSENT#' && input.ExpressionAttributeValues[':pk'] === 'USER#usr_cdd_1'));
  assert.ok(inputs.some((input) => input.IndexName === 'GSI2' && input.ExpressionAttributeValues[':prefix'] === 'APP#' && input.ExpressionAttributeValues[':upk'] === 'USER#usr_cdd_1'));
});

test('consent grant records an immutable purpose-specific log and updates only that profile consent', async () => {
  const writes = [];
  const res = await handlePrivacy(
    makeEvent('POST', '/api/v1/privacy/consent', { purpose: 'EMAIL_NOTIFICATIONS', status: 'GRANTED', termsVersion: 'v2' }),
    { docClient: { send: async (cmd) => { writes.push(cmd); return {}; } } }
  );

  assert.equal(res.statusCode, 200);
  const log = writes.find((cmd) => cmd.constructor.name === 'PutCommand').input.Item;
  const profileUpdate = writes.find((cmd) => cmd.constructor.name === 'UpdateCommand').input;
  assert.equal(log.PK, 'USER#usr_cdd_1');
  assert.match(log.SK, /^CONSENT#.+#EMAIL_NOTIFICATIONS$/);
  assert.equal(log.status, 'GRANTED');
  assert.equal(log.termsVersion, 'v2');
  assert.deepEqual(profileUpdate.Key, { PK: 'USER#usr_cdd_1', SK: 'PROFILE' });
  assert.match(profileUpdate.UpdateExpression, /consentEmailNotifications = :val/);
  assert.equal(profileUpdate.ExpressionAttributeValues[':val'], true);
});

test('Admin routes reject unauthenticated and recruiter callers before querying or mutating', async () => {
  let ddbCalls = 0;
  let sqsCalls = 0;
  const docClient = { send: async () => { ddbCalls += 1; return {}; } };
  const unauthenticated = await handleAdmin(makeEvent('GET', '/api/v1/admin/overview', null, {}), { docClient });
  const recruiter = await handleAdmin(
    makeEvent('POST', '/api/v1/admin/dlq/redrive', { receiptHandle: 'rh', body: 'payload' }, {
      sub: 'usr_rec_1', email: 'recruiter@example.com', 'cognito:groups': 'recruiter'
    }),
    { docClient, sqsClient: { send: async () => { sqsCalls += 1; return {}; } }, cvDlqUrl: 'dlq', cvQueueUrl: 'queue' }
  );
  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(recruiter.statusCode, 403);
  assert.equal(ddbCalls, 1);
  assert.equal(sqsCalls, 0);
});

test('single DLQ redrive retains source message when forwarding to the work queue fails', async () => {
  const sqsCalls = [];
  const res = await handleAdmin(
    makeEvent('POST', '/api/v1/admin/dlq/redrive', { receiptHandle: 'rh_1', body: '{"task":1}' }, {
      sub: 'usr_adm_1', email: 'adm@example.com', 'cognito:groups': 'admin'
    }),
    {
      docClient: { send: async () => ({}) },
      cvQueueUrl: 'https://sqs/q',
      cvDlqUrl: 'https://sqs/dlq',
      sqsClient: {
        send: async (cmd) => {
          sqsCalls.push(cmd.constructor.name);
          if (cmd.constructor.name === 'SendMessageCommand') throw new Error('queue unavailable');
          return {};
        }
      }
    }
  );

  assert.equal(res.statusCode, 500);
  assert.deepEqual(sqsCalls, ['SendMessageCommand']);
  assert.equal(sqsCalls.includes('DeleteMessageCommand'), false);
});

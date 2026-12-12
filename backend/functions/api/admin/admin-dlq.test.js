import test from 'node:test';
import assert from 'node:assert/strict';
import { handleAdmin } from '../../../dist/functions/api/admin/index.js';

function event(method, path, body, queryStringParameters = {}, claims = {}) {
  return {
    httpMethod: method,
    path,
    headers: {},
    pathParameters: {},
    queryStringParameters,
    body: body ? JSON.stringify(body) : null,
    requestContext: { authorizer: { claims: { sub: 'ops_1', email: 'ops@example.com', 'cognito:groups': 'ops_admin', ...claims } } }
  };
}

function responseBody(response) { return JSON.parse(response.body); }

const queues = {
  cvQueueUrl: 'https://sqs.local/cv-main',
  cvDlqUrl: 'https://sqs.local/cv-dlq',
  cvQueueArn: 'arn:aws:sqs:us-east-1:123456789012:cv-main',
  cvDlqArn: 'arn:aws:sqs:us-east-1:123456789012:cv-dlq',
  notificationQueueUrl: 'https://sqs.local/notify-main',
  notificationDlqUrl: 'https://sqs.local/notify-dlq',
  notificationQueueArn: 'arn:aws:sqs:us-east-1:123456789012:notify-main',
  notificationDlqArn: 'arn:aws:sqs:us-east-1:123456789012:notify-dlq',
  notificationDlqName: 'notify-dlq'
};

test('single redrive returns 409 when another administrator holds the message lock', async () => {
  const sqsCalls = [];
  const response = await handleAdmin(event('POST', '/api/v1/admin/dlq/redrive', {
    queue: 'cv', messageId: 'message-1', receiptHandle: 'rh', body: '{"id":1}', reason: 'Retry after fix'
  }), {
    ...queues,
    docClient: { send: async (command) => {
      if (command.constructor.name === 'PutCommand' && command.input.TableName === 'test-table') {
        const error = new Error('lock held'); error.name = 'ConditionalCheckFailedException'; throw error;
      }
      return {};
    } },
    tableName: 'test-table',
    sqsClient: { send: async (command) => { sqsCalls.push(command.constructor.name); return {}; } }
  });
  assert.equal(response.statusCode, 409);
  assert.equal(responseBody(response).error.code, 'CONFLICT');
  assert.deepEqual(sqsCalls, []);
});

test('bulk redrive requires destructive permission and a reason', async () => {
  const sqsCalls = [];
  const docClient = { send: async () => ({}) };
  const sqsClient = { send: async (command) => { sqsCalls.push(command.constructor.name); return { TaskHandle: 'task-1' }; } };
  const noPermission = await handleAdmin(event('POST', '/api/v1/admin/dlq/redrive', { mode: 'ALL', reason: 'Retry safely' }, {}, {
    'custom:permissions': 'ops:dlq'
  }), { ...queues, docClient, sqsClient, tableName: 'test-table' });
  assert.equal(noPermission.statusCode, 403);
  assert.equal(sqsCalls.length, 0);

  const missingReason = await handleAdmin(event('POST', '/api/v1/admin/dlq/redrive', { mode: 'ALL' }), {
    ...queues, docClient, sqsClient, tableName: 'test-table'
  });
  assert.equal(missingReason.statusCode, 400);
  assert.equal(sqsCalls.length, 0);
});

test('purge rejects a mismatched queue confirmation and audits a confirmed purge', async () => {
  const auditWrites = [];
  const sqsCalls = [];
  const docClient = { send: async (command) => {
    if (command.constructor.name === 'PutCommand') auditWrites.push(command.input.Item);
    return {};
  } };
  const sqsClient = { send: async (command) => { sqsCalls.push(command); return {}; } };
  const mismatch = await handleAdmin(event('DELETE', '/api/v1/admin/dlq/messages', {
    queue: 'notification', purgeAll: true, reason: 'Remove poison batch', confirmQueueName: 'wrong-name'
  }), { ...queues, docClient, sqsClient, tableName: 'test-table' });
  assert.equal(mismatch.statusCode, 400);
  assert.equal(sqsCalls.length, 0);
  assert.equal(auditWrites.length, 0);

  const confirmed = await handleAdmin(event('DELETE', '/api/v1/admin/dlq/messages', {
    queue: 'notification', purgeAll: true, reason: 'Remove poison batch', confirmQueueName: 'notify-dlq'
  }), { ...queues, docClient, sqsClient, tableName: 'test-table' });
  assert.equal(confirmed.statusCode, 200);
  assert.equal(sqsCalls[0].constructor.name, 'PurgeQueueCommand');
  assert.equal(sqsCalls[0].input.QueueUrl, queues.notificationDlqUrl);
  assert.equal(auditWrites.length, 1);
  assert.equal(auditWrites[0].PK, 'AUDIT#OPS');
  assert.equal(auditWrites[0].action, 'DLQ_PURGE');
});

test('DLQ message reads select the requested queue while defaulting to CV', async () => {
  const queueUrls = [];
  const deps = {
    ...queues,
    tableName: 'test-table',
    docClient: { send: async () => ({}) },
    sqsClient: { send: async (command) => {
      queueUrls.push(command.input.QueueUrl);
      if (command.constructor.name === 'GetQueueAttributesCommand') return { Attributes: {} };
      return { Messages: [] };
    } }
  };
  const notification = await handleAdmin(event('GET', '/api/v1/admin/dlq/messages', null, { queue: 'notification' }), deps);
  const cv = await handleAdmin(event('GET', '/api/v1/admin/dlq/messages'), deps);
  assert.equal(notification.statusCode, 200);
  assert.equal(responseBody(notification).data.queueName, 'notify-dlq');
  assert.equal(cv.statusCode, 200);
  assert.equal(responseBody(cv).data.queueKey, 'cv');
  assert.deepEqual(queueUrls, [queues.notificationDlqUrl, queues.notificationDlqUrl, queues.cvDlqUrl, queues.cvDlqUrl]);
});

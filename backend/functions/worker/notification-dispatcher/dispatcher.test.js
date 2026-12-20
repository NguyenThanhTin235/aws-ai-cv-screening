import test from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveRecipients,
  handleNotificationBatch
} from '../../../dist/functions/worker/notification-dispatcher/index.js';

test('resolveRecipients queries COMPANY#/MEMBER# for recruiters and all admin role partitions', async () => {
  const queries = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'QueryCommand') {
        queries.push(cmd.input);
        if (cmd.input.ExpressionAttributeValues?.[':company'] === 'COMPANY#comp_1') {
          return { Items: [{ userId: 'rct_1', email: 'hr1@comp.test', accountStatus: 'ACTIVE' }] };
        }
        if (cmd.input.ExpressionAttributeValues?.[':pk'] === 'ROLE#SUPER_ADMIN') {
          return { Items: [{ userId: 'adm_1', email: 'super@portal.test' }] };
        }
        if (cmd.input.ExpressionAttributeValues?.[':pk'] === 'ROLE#OPS_ADMIN') {
          return { Items: [{ userId: 'ops_1', email: 'ops@portal.test' }] };
        }
      }
      return { Items: [] };
    }
  };

  const recruiters = await resolveRecipients(
    { recipientRole: 'recruiter', companyId: 'comp_1' },
    { docClient: mockDdb, tableName: 'test-table' }
  );
  assert.equal(recruiters.length, 1);
  assert.equal(recruiters[0].userId, 'rct_1');
  assert.equal(queries[0].KeyConditionExpression, 'PK = :company AND begins_with(SK, :memberPrefix)');

  const admins = await resolveRecipients(
    { recipientRole: 'admin' },
    { docClient: mockDdb, tableName: 'test-table' }
  );
  assert.deepEqual(admins.map((a) => a.userId).sort(), ['adm_1', 'ops_1']);
});

test('two-phase idempotency retries failed email without duplicating in-app notification', async () => {
  const store = new Map();
  let inAppPutCount = 0;
  let sesAttempt = 0;

  const mockDdb = {
    async send(cmd) {
      const name = cmd.constructor.name;
      const input = cmd.input;
      if (name === 'GetCommand') {
        return { Item: store.get(`${input.Key.PK}|${input.Key.SK}`) };
      }
      if (name === 'PutCommand') {
        if (input.Item.PK.startsWith('NOTIF#')) inAppPutCount += 1;
        store.set(`${input.Item.PK}|${input.Item.SK}`, input.Item);
        return {};
      }
      if (name === 'UpdateCommand') {
        return {};
      }
      return {};
    }
  };

  const mockSes = {
    async send() {
      sesAttempt += 1;
      if (sesAttempt === 1) {
        const err = new Error('Throttling');
        err.name = 'ThrottlingException';
        throw err;
      }
      return { MessageId: 'ses-msg-2' };
    }
  };

  const sqsEvent = {
    Records: [
      {
        messageId: 'msg-1',
        body: JSON.stringify({
          eventType: 'APPLICATION_SUBMITTED',
          idempotencyKey: 'idemp-1',
          recipientUserId: 'usr_1',
          recipientEmail: 'u1@example.test',
          recipientRole: 'candidate',
          category: 'APPLICATION',
          severity: 'INFO',
          title: 'Test',
          summary: 'Summary',
          body: 'Body',
          sendEmail: true
        })
      }
    ]
  };

  const firstRun = await handleNotificationBatch(sqsEvent, {
    docClient: mockDdb,
    sesClient: mockSes,
    tableName: 'test-table',
    wsEndpoint: ''
  });
  assert.deepEqual(firstRun.batchItemFailures, [{ itemIdentifier: 'msg-1' }]);
  assert.equal(inAppPutCount, 1);

  const secondRun = await handleNotificationBatch(sqsEvent, {
    docClient: mockDdb,
    sesClient: mockSes,
    tableName: 'test-table',
    wsEndpoint: ''
  });
  assert.deepEqual(secondRun.batchItemFailures, []);
  assert.equal(inAppPutCount, 1);
  assert.equal(sesAttempt, 2);

  const thirdRun = await handleNotificationBatch(sqsEvent, {
    docClient: mockDdb,
    sesClient: mockSes,
    tableName: 'test-table',
    wsEndpoint: ''
  });
  assert.deepEqual(thirdRun.batchItemFailures, []);
  assert.equal(inAppPutCount, 1);
  assert.equal(sesAttempt, 2);
});

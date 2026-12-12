import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestAlarmMessage } from '../../../dist/functions/worker/ops-alert-ingestor/index.js';

const alarm = {
  AlarmName: 'cv-portal-prod-dlq-not-empty',
  NewStateValue: 'ALARM',
  OldStateValue: 'OK',
  NewStateReason: 'Visible DLQ messages exceeded threshold',
  StateChangeTime: '2026-12-09T03:00:00.000Z',
  Region: 'us-east-1'
};

test('ALARM creates an incident and pointer and sends an admin notification', async () => {
  const writes = [];
  const notices = [];
  const result = await ingestAlarmMessage(alarm, {
    tableName: 'ops-alerts',
    docClient: { send: async (command) => {
      if (command.constructor.name === 'GetCommand') return {};
      if (command.constructor.name === 'PutCommand') writes.push(command.input.Item);
      return {};
    } },
    notify: async (payload) => { notices.push(payload); return true; }
  });
  assert.equal(result.status, 'OPEN');
  assert.ok(writes.some((item) => item.PK === 'INCIDENT#ALL' && item.entityType === 'OPS_INCIDENT'));
  assert.ok(writes.some((item) => item.PK === 'INCIDENT#ALARM' && item.SK === alarm.AlarmName));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].recipientRole, 'admin');
});

test('repeated ALARM updates the referenced incident without duplicating it', async () => {
  const writes = [];
  const updates = [];
  const result = await ingestAlarmMessage(alarm, {
    tableName: 'ops-alerts',
    docClient: { send: async (command) => {
      if (command.constructor.name === 'GetCommand') return { Item: { incidentId: 'incident-1', incidentSk: '2026-12-08#incident-1', status: 'OPEN' } };
      if (command.constructor.name === 'PutCommand') writes.push(command.input.Item);
      if (command.constructor.name === 'UpdateCommand') updates.push(command.input);
      return {};
    } },
    notify: async () => true
  });
  assert.equal(result.incidentId, 'incident-1');
  assert.equal(updates.length, 1);
  assert.match(updates[0].UpdateExpression, /list_append/);
  assert.equal(writes.filter((item) => item.PK === 'INCIDENT#ALL').length, 0);
});

test('ALARM to OK resolves the incident and appends an auto-recovery timeline item', async () => {
  const updates = [];
  const writes = [];
  const result = await ingestAlarmMessage({
    ...alarm,
    NewStateValue: 'OK',
    OldStateValue: 'ALARM',
    NewStateReason: 'Threshold recovered'
  }, {
    tableName: 'ops-alerts',
    docClient: { send: async (command) => {
      if (command.constructor.name === 'GetCommand') return { Item: { incidentId: 'incident-1', incidentSk: '2026-12-08#incident-1', status: 'OPEN' } };
      if (command.constructor.name === 'UpdateCommand') updates.push(command.input);
      if (command.constructor.name === 'PutCommand') writes.push(command.input.Item);
      return {};
    } }
  });
  assert.equal(result.status, 'AUTO_RECOVERED');
  assert.equal(updates.length, 1);
  assert.match(updates[0].UpdateExpression, /#status = :resolved/);
  assert.equal(updates[0].ExpressionAttributeValues[':resolved'], 'RESOLVED');
  assert.equal(updates[0].ExpressionAttributeValues[':event'][0].state, 'OK');
  assert.equal(writes[0].status, 'RESOLVED');
});

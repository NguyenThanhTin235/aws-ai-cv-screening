import test from 'node:test';
import assert from 'node:assert/strict';

import { handler as connect } from '../../dist/functions/ws/connect/index.js';
import { handleDisconnect } from '../../dist/functions/ws/disconnect/index.js';
import { handleNotify } from '../../dist/functions/ws/notify/index.js';

test('$connect rejects requests without an authentication token', async () => {
  const result = await connect({
    requestContext: { connectionId: 'connection_1' },
    queryStringParameters: {}
  });

  assert.equal(result.statusCode, 401);
  assert.equal(result.body, 'Unauthorized');
});


test('$disconnect removes the connection metadata from DynamoDB', async () => {
  let deletedCommand;
  const result = await handleDisconnect(
    { requestContext: { connectionId: 'conn_1' } },
    {
      tableName: 'test-table',
      docClient: {
        async send(command) {
          deletedCommand = command;
          return {};
        }
      }
    }
  );

  assert.equal(result.statusCode, 200);
  assert.equal(deletedCommand.constructor.name, 'DeleteCommand');
  assert.equal(deletedCommand.input.TableName, 'test-table');
  assert.deepEqual(deletedCommand.input.Key, { PK: 'WSCONN#conn_1', SK: 'METADATA' });
});

test('WebSocket notify posts status to active clients and deletes stale connections', async () => {
  const sentCommands = [];
  const ddbCommands = [];
  const mockDdb = {
    async send(command) {
      ddbCommands.push(command);
      if (command.constructor.name === 'QueryCommand') {
        const partitionKey = command.input.ExpressionAttributeValues[':pk'];
        return {
          Items: [{ connectionId: partitionKey === 'WSUSER#candidate_1' ? 'conn_live' : 'conn_gone' }]
        };
      }
      return {};
    }
  };
  const mockApi = {
    async send(command) {
      sentCommands.push(command);
      if (command.input.ConnectionId === 'conn_gone') {
        const error = new Error('Connection is gone');
        error.name = 'GoneException';
        error.$metadata = { httpStatusCode: 410 };
        throw error;
      }
      return {};
    }
  };

  const result = await handleNotify(
    {
      applicationId: 'app_1',
      jobId: 'job_1',
      candidateId: 'candidate_1',
      companyId: 'company_1',
      aiStatus: 'COMPLETED',
      aiScore: 87,
      matchLevel: 'STRONG_MATCH'
    },
    {
      docClient: mockDdb,
      tableName: 'test-table',
      wsEndpoint: 'https://ws.example.test/dev',
      apiGwClient: mockApi
    }
  );

  assert.deepEqual(result, { sent: 1, failed: 0, cleaned: 1 });
  assert.equal(sentCommands.length, 2);
  const liveCommand = sentCommands.find((command) => command.input.ConnectionId === 'conn_live');
  const livePayload = JSON.parse(Buffer.from(liveCommand.input.Data).toString('utf8'));
  assert.equal(livePayload.type, 'APPLICATION_AI_STATUS');
  assert.equal(livePayload.applicationId, 'app_1');
  assert.equal(livePayload.aiScore, 87);
  const deleteCommand = ddbCommands.find((command) => command.constructor.name === 'DeleteCommand');
  assert.ok(deleteCommand);
  assert.deepEqual(deleteCommand.input.Key, { PK: 'WSCONN#conn_gone', SK: 'METADATA' });
});

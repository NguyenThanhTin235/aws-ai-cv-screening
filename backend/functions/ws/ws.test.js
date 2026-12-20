import test from 'node:test';
import assert from 'node:assert/strict';

import { handleConnect } from '../../dist/functions/ws/connect/index.js';
import { handleDisconnect } from '../../dist/functions/ws/disconnect/index.js';
import { handleNotify } from '../../dist/functions/ws/notify/index.js';

test('$connect rejects requests without an authentication token', async () => {
  const result = await handleConnect({
    requestContext: { connectionId: 'connection_1' },
    queryStringParameters: {}
  });

  assert.equal(result.statusCode, 401);
  assert.equal(result.body, 'Unauthorized');
});

test('$connect maps super_admin to admin role and rejects suspended profiles', async () => {
  const savedItems = [];
  const okResult = await handleConnect(
    {
      requestContext: { connectionId: 'conn_admin' },
      queryStringParameters: { token: 'valid-jwt' }
    },
    {
      tableName: 'test-table',
      verifier: {
        async verify() {
          return { sub: 'adm_1', 'cognito:groups': ['super_admin'], 'custom:token_version': '1' };
        }
      },
      docClient: {
        async send(command) {
          if (command.constructor.name === 'GetCommand') {
            return { Item: { userId: 'adm_1', platformRole: 'super_admin', accountStatus: 'ACTIVE', tokenVersion: 1 } };
          }
          if (command.constructor.name === 'PutCommand') {
            savedItems.push(command.input.Item);
          }
          return {};
        }
      }
    }
  );
  assert.equal(okResult.statusCode, 200);
  assert.equal(savedItems.length, 1);
  assert.equal(savedItems[0].role, 'admin');

  const suspendedResult = await handleConnect(
    {
      requestContext: { connectionId: 'conn_susp' },
      queryStringParameters: { token: 'valid-jwt' }
    },
    {
      tableName: 'test-table',
      verifier: {
        async verify() {
          return { sub: 'usr_susp', 'cognito:groups': ['candidate'] };
        }
      },
      docClient: {
        async send(command) {
          if (command.constructor.name === 'GetCommand') {
            return { Item: { userId: 'usr_susp', accountStatus: 'SUSPENDED' } };
          }
          return {};
        }
      }
    }
  );
  assert.equal(suspendedResult.statusCode, 401);
});

test('$disconnect removes both WSCONN# and WSCONN_COMP# metadata from DynamoDB', async () => {
  const deletedKeys = [];
  const result = await handleDisconnect(
    { requestContext: { connectionId: 'conn_1' } },
    {
      tableName: 'test-table',
      docClient: {
        async send(command) {
          assert.equal(command.constructor.name, 'DeleteCommand');
          assert.equal(command.input.TableName, 'test-table');
          deletedKeys.push(command.input.Key);
          return {};
        }
      }
    }
  );

  assert.equal(result.statusCode, 200);
  assert.deepEqual(deletedKeys, [
    { PK: 'WSCONN#conn_1', SK: 'METADATA' },
    { PK: 'WSCONN_COMP#conn_1', SK: 'METADATA' }
  ]);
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
  const deleteKeys = ddbCommands
    .filter((command) => command.constructor.name === 'DeleteCommand')
    .map((command) => command.input.Key);
  assert.deepEqual(deleteKeys, [
    { PK: 'WSCONN#conn_gone', SK: 'METADATA' },
    { PK: 'WSCONN_COMP#conn_gone', SK: 'METADATA' }
  ]);
});

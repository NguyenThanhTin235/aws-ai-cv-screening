const test = require('node:test');
const assert = require('node:assert/strict');
const { handleUsers } = require('../../../dist/functions/api/users/index.js');

test('GET /users/me/permissions returns effective company-role permissions', async () => {
  const ddb = {
    async send(command) {
      if (command.constructor.name !== 'GetCommand') throw new Error(`Unexpected command ${command.constructor.name}`);
      if (command.input.Key.SK === 'PROFILE') {
        return { Item: { platformRole: 'recruiter', companyRole: 'interviewer', accountStatus: 'ACTIVE', tokenVersion: 2 } };
      }
      return {};
    }
  };
  const response = await handleUsers({
    httpMethod: 'GET',
    path: '/api/v1/users/me/permissions',
    headers: {
      'x-mock-user-id': 'usr_interviewer_1',
      'x-mock-platform-role': 'recruiter',
      'x-mock-company-role': 'interviewer',
      'x-mock-company-id': 'comp_1'
    }
  }, { docClient: ddb, tableName: 'test-table' });

  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.body).data;
  assert.equal(payload.companyRole, 'interviewer');
  assert.ok(payload.permissions.includes('applications:read'));
  assert.ok(payload.permissions.includes('applications:review'));
  assert.ok(!payload.permissions.includes('applications:decide'));
  assert.ok(!payload.permissions.includes('applications:rescore'));
});

test('POST /users/me/logout-all signs out Cognito username and increments token version', async () => {
  const cognitoCommands = [];
  const ddbCommands = [];
  const response = await handleUsers({
    httpMethod: 'POST',
    path: '/api/v1/users/me/logout-all',
    requestContext: {
      authorizer: {
        claims: {
          sub: 'user-sub-123',
          username: 'cognito-login-name',
          email: 'candidate@example.test',
          'custom:platform_role': 'candidate',
          'custom:token_version': '4'
        }
      }
    }
  }, {
    userPoolId: 'pool-test',
    cognitoClient: { async send(command) { cognitoCommands.push(command); return {}; } },
    docClient: { async send(command) { ddbCommands.push(command); return {}; } },
    tableName: 'test-table'
  });

  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.tokenVersion, 5);
  assert.equal(cognitoCommands.length, 1);
  assert.equal(cognitoCommands[0].input.UserPoolId, 'pool-test');
  assert.equal(cognitoCommands[0].input.Username, 'cognito-login-name');
  const updateCommands = ddbCommands.filter((cmd) => cmd.constructor.name === 'UpdateCommand');
  assert.equal(updateCommands.length, 1);
  assert.equal(updateCommands[0].input.Key.PK, 'USER#user-sub-123');
  assert.match(updateCommands[0].input.UpdateExpression, /tokenVersion/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { handleAccounts } = require('../../../dist/functions/api/accounts/index.js');

function profile(userId, platformRole, overrides = {}) {
  return {
    PK: `USER#${userId}`,
    SK: 'PROFILE',
    entityType: 'USER_PROFILE',
    userId,
    email: `${userId}@example.test`,
    fullName: userId,
    role: ['super_admin', 'ops_admin', 'moderator'].includes(platformRole) ? 'admin' : platformRole,
    platformRole,
    accountStatus: 'ACTIVE',
    tokenVersion: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

function makeDdb({ users = [], queryItems = [], auditItems = [], lockHeld = false } = {}) {
  const byId = new Map(users.map((item) => [item.userId, item]));
  const commands = [];
  return {
    commands,
    async send(command) {
      commands.push(command);
      const input = command.input || {};
      if (command.constructor.name === 'GetCommand') {
        const pk = input.Key?.PK || '';
        if (pk.startsWith('USER#')) return { Item: byId.get(pk.slice('USER#'.length)) };
        return {};
      }
      if (command.constructor.name === 'QueryCommand') {
        if (input.KeyConditionExpression?.includes('GSI1PK = :role')) return { Items: queryItems };
        if (input.ExpressionAttributeValues?.[':key'] === 'AUDIT#ACCOUNT' || input.ExpressionAttributeValues?.[':key']?.startsWith('TARGET_USER#')) return { Items: auditItems };
        return { Items: [] };
      }
      if (command.constructor.name === 'PutCommand' && input.Item?.SK === 'SUPER_ADMIN_MUTATION' && lockHeld) {
        const error = new Error('Lock already held');
        error.name = 'ConditionalCheckFailedException';
        throw error;
      }
      return {};
    }
  };
}

function event(method, path, actorId = 'admin-1', actorRole = 'super_admin', body, extra = {}) {
  return {
    httpMethod: method,
    path,
    pathParameters: {},
    headers: {
      'x-mock-user-id': actorId,
      'x-mock-platform-role': actorRole
    },
    body: body ? JSON.stringify(body) : null,
    ...extra
  };
}

async function expectForbidden(response, code = 'FORBIDDEN') {
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error.code, code);
}

test('Account routes deny users without accounts permission', async () => {
  const ddb = makeDdb({ users: [profile('candidate-1', 'candidate')] });
  const response = await handleAccounts(event('GET', '/api/v1/admin/accounts', 'candidate-1', 'candidate'), {
    docClient: ddb,
    tableName: 'test-table'
  });
  await expectForbidden(response);
});

test('ACTIVE account filter includes legacy profiles without accountStatus and normalizes the response', async () => {
  const legacyActive = profile('legacy-active', 'moderator', { accountStatus: undefined });
  const active = profile('active-user', 'recruiter');
  const suspended = profile('suspended-user', 'candidate', { accountStatus: 'SUSPENDED' });
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')], queryItems: [legacyActive, active, suspended] });
  const response = await handleAccounts(event('GET', '/api/v1/admin/accounts', 'admin-1', 'super_admin', undefined, {
    queryStringParameters: { status: 'ACTIVE' }
  }), { docClient: ddb, tableName: 'test-table' });

  assert.equal(response.statusCode, 200);
  const queries = ddb.commands.filter((command) => command.constructor.name === 'QueryCommand');
  assert.ok(queries.some((command) => command.input.FilterExpression?.includes('attribute_not_exists(#status)')));
  const accounts = JSON.parse(response.body).data;
  assert.deepEqual(accounts.map((account) => account.userId).sort(), ['active-user', 'legacy-active']);
  assert.ok(accounts.every((account) => account.accountStatus === 'ACTIVE'));
});

test('Account detail resolves user IDs through the consolidated admin proxy', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin'), profile('recruiter-1', 'recruiter')] });
  const response = await handleAccounts(event('GET', '/api/v1/admin/accounts/recruiter-1'), {
    docClient: ddb,
    tableName: 'test-table',
    pathParameters: { proxy: 'accounts/recruiter-1' }
  });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.userId, 'recruiter-1');
});

test('BR-RBAC-01 blocks suspending the last active super admin', async () => {
  const ddb = makeDdb({
    users: [profile('admin-1', 'super_admin'), profile('root-1', 'super_admin')],
    queryItems: [profile('root-1', 'super_admin')]
  });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/root-1/status', 'admin-1', 'super_admin', {
    status: 'SUSPENDED', reason: 'Security review'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'LAST_SUPER_ADMIN');
  assert.ok(!ddb.commands.some((command) => command.constructor.name === 'UpdateCommand'));
});

test('BR-RBAC-01 blocks demoting the last active super admin', async () => {
  const ddb = makeDdb({
    users: [profile('admin-1', 'super_admin'), profile('root-1', 'super_admin')],
    queryItems: [profile('root-1', 'super_admin')]
  });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/root-1/role', 'admin-1', 'super_admin', {
    platformRole: 'moderator', reason: 'Reduce privileges'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'LAST_SUPER_ADMIN');
});

test('Concurrent super-admin mutation is rejected while the global lock is held', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin'), profile('root-1', 'super_admin')], lockHeld: true });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/root-1/status', 'admin-1', 'super_admin', {
    status: 'SUSPENDED', reason: 'Security review'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'SUPER_ADMIN_MUTATION_IN_PROGRESS');
  assert.ok(!ddb.commands.some((command) => command.constructor.name === 'UpdateCommand'));
});

test('Legacy ROLE#ADMIN profile is included in the last super-admin check', async () => {
  const legacyAdmin = profile('legacy-admin', undefined, { role: 'admin', platformRole: undefined, GSI1PK: 'ROLE#ADMIN' });
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin'), legacyAdmin], queryItems: [legacyAdmin] });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/legacy-admin/status', 'admin-1', 'super_admin', {
    status: 'SUSPENDED', reason: 'Security review'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'LAST_SUPER_ADMIN');
});

test('Audit logs preserve DynamoDB newest-first ordering', async () => {
  const auditItems = [{ auditId: 'newest', timestamp: '2026-02-02' }, { auditId: 'older', timestamp: '2026-02-01' }];
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')], auditItems });
  const response = await handleAccounts(event('GET', '/api/v1/admin/audit-logs', 'admin-1', 'super_admin'), {
    docClient: ddb, tableName: 'test-table'
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body).data.map((item) => item.auditId), ['newest', 'older']);
  const query = ddb.commands.find((command) => command.constructor.name === 'QueryCommand');
  assert.equal(query.input.ScanIndexForward, false);
  assert.equal(query.input.Limit, 100);
});

test('BR-RBAC-02 blocks self-suspension and self-role changes', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')] });
  const suspension = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/admin-1/status', 'admin-1', 'super_admin', {
    status: 'SUSPENDED', reason: 'Test'
  }), { docClient: ddb, tableName: 'test-table' });
  const roleChange = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/admin-1/role', 'admin-1', 'super_admin', {
    platformRole: 'moderator', reason: 'Test'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(suspension.statusCode, 409);
  assert.equal(JSON.parse(suspension.body).error.code, 'SELF_SUSPEND');
  assert.equal(roleChange.statusCode, 409);
  assert.equal(JSON.parse(roleChange.body).error.code, 'SELF_ROLE_CHANGE');
});

test('BR-RBAC-03 prevents moderators from mutating admin-tier accounts', async () => {
  const ddb = makeDdb({ users: [profile('mod-1', 'moderator'), profile('ops-1', 'ops_admin')] });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/ops-1/status', 'mod-1', 'moderator', {
    status: 'SUSPENDED', reason: 'Policy violation'
  }), { docClient: ddb, tableName: 'test-table' });
  await expectForbidden(response);
  assert.ok(!ddb.commands.some((command) => command.constructor.name === 'UpdateCommand'));
});

test('Status mutation increments tokenVersion and writes an account audit log', async () => {
  const ddb = makeDdb({
    users: [profile('admin-1', 'super_admin'), profile('recruiter-1', 'recruiter')],
    queryItems: [profile('root-1', 'super_admin'), profile('admin-1', 'super_admin')]
  });
  const response = await handleAccounts(event('PATCH', '/api/v1/admin/accounts/recruiter-1/status', 'admin-1', 'super_admin', {
    status: 'SUSPENDED', reason: 'Repeated policy violations'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.tokenVersion, 2);
  const update = ddb.commands.find((command) => command.constructor.name === 'UpdateCommand');
  assert.ok(update.input.UpdateExpression.includes('tokenVersion'));
  const audit = ddb.commands.find((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'ACCOUNT_AUDIT');
  assert.ok(audit);
  assert.equal(audit.input.Item.reason, 'Repeated policy violations');
});

test('Role permission updates validate catalog and persist override with audit', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')] });
  const response = await handleAccounts(event('PUT', '/api/v1/admin/roles/interviewer/permissions', 'admin-1', 'super_admin', {
    permissions: ['company:read', 'applications:read'], reason: 'Align interviewer access'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 200);
  const override = ddb.commands.find((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'ROLE_PERMISSION_OVERRIDE');
  assert.ok(override);
  assert.deepEqual(override.input.Item.permissions, ['company:read', 'applications:read']);
  assert.ok(ddb.commands.some((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'ACCOUNT_AUDIT'));
});

test('Role matrix cannot remove critical super admin permissions', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')] });
  const response = await handleAccounts(event('PUT', '/api/v1/admin/roles/super_admin/permissions', 'admin-1', 'super_admin', {
    permissions: ['accounts:read'], reason: 'Reduce scope'
  }), { docClient: ddb, tableName: 'test-table' });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'CONFLICT');
});

test('Admin account creation uses Cognito user pool and records profile and audit', async () => {
  const ddb = makeDdb({ users: [profile('admin-1', 'super_admin')] });
  const cognitoCommands = [];
  const response = await handleAccounts(event('POST', '/api/v1/admin/accounts/admin', 'admin-1', 'super_admin', {
    email: 'new-admin@example.test', fullName: 'New Admin', platformRole: 'ops_admin', reason: 'On-call coverage'
  }), {
    docClient: ddb,
    cognitoClient: { async send(command) {
      cognitoCommands.push(command);
      if (command.constructor.name === 'AdminCreateUserCommand') {
        return { User: { Username: 'new-admin@example.test', Attributes: [{ Name: 'sub', Value: 'new-admin-sub' }] } };
      }
      return {};
    } },
    tableName: 'test-table',
    userPoolId: 'pool-test'
  });
  assert.equal(response.statusCode, 201);
  assert.equal(JSON.parse(response.body).data.userId, 'new-admin-sub');
  assert.ok(cognitoCommands.some((command) => command.constructor.name === 'AdminAddUserToGroupCommand'));
  assert.ok(ddb.commands.some((command) => command.constructor.name === 'PutCommand' && command.input.Item.PK === 'USER#new-admin-sub'));
  assert.ok(ddb.commands.some((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'ACCOUNT_AUDIT'));
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { handleCompanies } = require('../../../dist/functions/api/companies/index.js');

function makeProfile(userId, companyRole = 'company_owner', companyId = 'comp-1', email = `${userId}@example.test`) {
  return {
    PK: `USER#${userId}`, SK: 'PROFILE', entityType: 'USER_PROFILE', userId, email,
    role: 'recruiter', platformRole: 'recruiter', companyRole, companyId,
    accountStatus: 'ACTIVE', tokenVersion: 1, createdAt: '2026-01-01T00:00:00.000Z'
  };
}

function makeMember(userId, companyRole = 'company_owner', companyId = 'comp-1') {
  return {
    PK: `COMPANY#${companyId}`, SK: `MEMBER#${userId}`,
    GSI1PK: `USER#${userId}`, GSI1SK: `MEMBERSHIP#${companyId}`,
    GSI2PK: `COMPANY#${companyId}`, GSI2SK: `ROLE#${companyRole}#${userId}`,
    entityType: 'COMPANY_MEMBER', userId, email: `${userId}@example.test`, companyId,
    companyRole, accountStatus: 'ACTIVE'
  };
}

function makeDdb({ profiles = [], members = [], invitations = [], invite, company } = {}) {
  const profileMap = new Map(profiles.map((item) => [item.userId, item]));
  const commands = [];
  return {
    commands,
    async send(command) {
      commands.push(command);
      const input = command.input || {};
      const name = command.constructor.name;
      if (name === 'GetCommand') {
        const pk = input.Key?.PK || '';
        if (pk.startsWith('USER#') && input.Key.SK === 'PROFILE') return { Item: profileMap.get(pk.slice('USER#'.length)) };
        if (pk === 'RBAC#ROLE') return {};
        if (pk === `COMPANY#${input.Key?.PK?.slice('COMPANY#'.length)}` && input.Key.SK === 'METADATA') return { Item: company || { companyId: input.Key.PK.slice('COMPANY#'.length) } };
        if (pk.startsWith('COMPANY#') && input.Key.SK.startsWith('MEMBER#')) {
          return { Item: members.find((member) => member.PK === pk && member.SK === input.Key.SK) };
        }
        if (pk.startsWith('INVITE#')) return { Item: invite };
        return {};
      }
      if (name === 'QueryCommand') {
        if (input.KeyConditionExpression?.includes('begins_with(SK, :memberPrefix)')) return { Items: members };
        if (input.KeyConditionExpression?.includes('GSI1PK = :company')) return { Items: invitations };
        return { Items: [] };
      }
      return {};
    }
  };
}

function makeEvent(method, path, userId = 'owner-1', companyRole = 'company_owner', body, pathParameters = {}) {
  return {
    httpMethod: method,
    path,
    pathParameters,
    headers: {
      'x-mock-user-id': userId,
      'x-mock-user-email': `${userId}@example.test`,
      'x-mock-platform-role': 'recruiter',
      'x-mock-company-role': companyRole,
      'x-mock-company-id': 'comp-1'
    },
    body: body ? JSON.stringify(body) : null
  };
}

test('GET company members queries the company partition and membership sort keys', async () => {
  const members = [makeMember('owner-1'), makeMember('member-1', 'interviewer')];
  const ddb = makeDdb({ profiles: [makeProfile('owner-1')], members });
  const response = await handleCompanies(
    makeEvent('GET', '/api/v1/companies/comp-1/members', 'owner-1', 'company_owner', undefined, { id: 'comp-1' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.length, 2);
  const query = ddb.commands.find((command) => command.constructor.name === 'QueryCommand');
  assert.equal(query.input.KeyConditionExpression, 'PK = :company AND begins_with(SK, :memberPrefix)');
  assert.equal(query.input.ExpressionAttributeValues[':company'], 'COMPANY#comp-1');
});

test('Company owner can create a seven-day invitation and audit it', async () => {
  const ddb = makeDdb({ profiles: [makeProfile('owner-1')] });
  const response = await handleCompanies(
    makeEvent('POST', '/api/v1/companies/comp-1/invitations', 'owner-1', 'company_owner', {
      email: 'new-member@example.test', companyRole: 'interviewer', reason: 'Add interview capacity'
    }, { id: 'comp-1' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 201);
  const payload = JSON.parse(response.body).data;
  assert.equal(payload.status, 'PENDING');
  assert.ok(Date.parse(payload.expiresAt) - Date.now() > 6 * 24 * 60 * 60 * 1000);
  const invitation = ddb.commands.find((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'COMPANY_INVITATION');
  const audit = ddb.commands.find((command) => command.constructor.name === 'PutCommand' && command.input.Item.entityType === 'ACCOUNT_AUDIT');
  assert.ok(invitation);
  assert.ok(audit);
  assert.equal(invitation.input.Item.email, 'new-member@example.test');
});

test('Invitation accept requires matching email and transactionally creates membership', async () => {
  const invitation = {
    inviteId: 'invite-1', companyId: 'comp-1', email: 'joiner@example.test', companyRole: 'interviewer',
    status: 'PENDING', expiresAt: new Date(Date.now() + 60_000).toISOString()
  };
  const ddb = makeDdb({ profiles: [makeProfile('joiner-1', undefined, undefined, 'joiner@example.test')], invite: invitation });
  const response = await handleCompanies(
    makeEvent('POST', '/api/v1/companies/invitations/invite-1/accept', 'joiner-1', 'recruiter_member', undefined, { proxy: 'invitations/invite-1/accept' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 200);
  const tx = ddb.commands.find((command) => command.constructor.name === 'TransactWriteCommand');
  assert.equal(tx.input.TransactItems.length, 3);
  assert.equal(tx.input.TransactItems[1].Put.Item.SK, 'MEMBER#joiner-1');
  assert.equal(tx.input.TransactItems[1].Put.Item.companyRole, 'interviewer');
});

test('Invitation cannot be accepted by a different email', async () => {
  const ddb = makeDdb({
    profiles: [makeProfile('joiner-1', 'recruiter_member', undefined, 'other@example.test')],
    invite: { inviteId: 'invite-1', companyId: 'comp-1', email: 'expected@example.test', companyRole: 'interviewer', status: 'PENDING', expiresAt: new Date(Date.now() + 60_000).toISOString() }
  });
  const response = await handleCompanies(
    makeEvent('POST', '/api/v1/companies/invitations/invite-1/accept', 'joiner-1', 'recruiter_member', undefined, { proxy: 'invitations/invite-1/accept' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error.code, 'FORBIDDEN');
  assert.ok(!ddb.commands.some((command) => command.constructor.name === 'TransactWriteCommand'));
});

test('BR-RBAC-04 blocks removing the last active company owner', async () => {
  const members = [makeMember('owner-1')];
  const ddb = makeDdb({ profiles: [makeProfile('owner-1')], members });
  const response = await handleCompanies(
    makeEvent('DELETE', '/api/v1/companies/comp-1/members/owner-1', 'owner-1', 'company_owner', { reason: 'Transfer account' }, { id: 'comp-1', proxy: 'owner-1' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).error.code, 'LAST_COMPANY_OWNER');
  assert.ok(!ddb.commands.some((command) => command.constructor.name === 'TransactWriteCommand'));
});

test('BR-RBAC-04 allows demoting an owner when another active owner remains', async () => {
  const members = [makeMember('owner-1'), makeMember('owner-2')];
  const ddb = makeDdb({ profiles: [makeProfile('owner-1'), makeProfile('owner-2')], members });
  const response = await handleCompanies(
    makeEvent('PATCH', '/api/v1/companies/comp-1/members/owner-2/role', 'owner-1', 'company_owner', {
      companyRole: 'hiring_manager', reason: 'Delegate ownership'
    }, { id: 'comp-1', proxy: 'owner-2/role' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 200);
  const tx = ddb.commands.find((command) => command.constructor.name === 'TransactWriteCommand');
  assert.ok(tx);
  assert.equal(tx.input.TransactItems[0].Update.ExpressionAttributeValues[':role'], 'hiring_manager');
});

test('Company creation atomically stores the company name on the owner profile', async () => {
  const ddb = makeDdb({ profiles: [makeProfile('owner-1', undefined, undefined)] });
  const response = await handleCompanies(
    makeEvent('POST', '/api/v1/companies', 'owner-1', undefined, {
      companyName: 'Techcombank', companyScale: '100 - 500 nhân viên'
    }),
    { docClient: ddb, tableName: 'test-table' }
  );

  assert.equal(response.statusCode, 201);
  const tx = ddb.commands.find((command) => command.constructor.name === 'TransactWriteCommand');
  assert.ok(tx);
  const profileUpdate = tx.input.TransactItems.find((item) => item.Update?.Key?.PK === 'USER#owner-1').Update;
  assert.match(profileUpdate.UpdateExpression, /companyName = :companyName/);
  assert.equal(profileUpdate.ExpressionAttributeValues[':companyName'], 'Techcombank');
  assert.equal(JSON.parse(response.body).data.companyName, 'Techcombank');
});

test('Company profile update only writes whitelisted fields', async () => {
  const ddb = makeDdb({ profiles: [makeProfile('owner-1')] });
  const response = await handleCompanies(
    makeEvent('PUT', '/api/v1/companies/comp-1', 'owner-1', 'company_owner', {
      companyName: 'CloudJob Labs', ownerId: 'attacker-controlled', companyId: 'other-company'
    }, { id: 'comp-1' }),
    { docClient: ddb, tableName: 'test-table' }
  );
  assert.equal(response.statusCode, 200);
  const update = ddb.commands.find((command) => command.constructor.name === 'UpdateCommand');
  assert.deepEqual(update.input.ExpressionAttributeNames, { '#updatedAt': 'updatedAt', '#field0': 'companyName' });
  assert.ok(!Object.values(update.input.ExpressionAttributeValues).includes('attacker-controlled'));
});

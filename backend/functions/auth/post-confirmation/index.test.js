const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { handlePostConfirmation } = require('../../../dist/functions/auth/post-confirmation/index.js');

const authContextPath = path.resolve(__dirname, '../../../../frontend/src/context/AuthContext.tsx');

test('recruiter confirmation provisions a company and links its owner profile atomically', async () => {
  const ddbCommands = [];
  const cognitoCommands = [];
  const event = {
    userPoolId: 'pool-test',
    userName: 'recruiter@example.com',
    request: {
      userAttributes: { sub: 'user-123', email: 'recruiter@example.com', name: 'Recruiter Name' },
      clientMetadata: { role: 'recruiter', companyName: 'CloudJob Labs' }
    }
  };

  await handlePostConfirmation(event, {
    tableName: 'test-table',
    docClient: { async send(command) { ddbCommands.push(command); return {}; } },
    cognitoClient: { async send(command) { cognitoCommands.push(command); return {}; } }
  });

  const transaction = ddbCommands.find((command) => command.input?.TransactItems);
  assert.ok(transaction, 'expected one atomic DynamoDB transaction');
  const items = transaction.input.TransactItems.flatMap((item) => item.Put ? [item.Put.Item] : []);
  const profile = items.find((item) => item.entityType === 'USER_PROFILE');
  const company = items.find((item) => item.entityType === 'COMPANY');
  const membership = items.find((item) => item.entityType === 'COMPANY_MEMBER');

  assert.ok(profile?.companyId, 'recruiter profile must receive a company ID');
  assert.equal(profile.companyName, 'CloudJob Labs');
  assert.equal(profile.companyRole, 'company_owner');
  assert.equal(company?.companyId, profile.companyId);
  assert.equal(company?.companyName, 'CloudJob Labs');
  assert.equal(membership?.companyId, profile.companyId);
  assert.equal(membership?.userId, 'user-123');
  assert.equal(membership?.companyRole, 'company_owner');
  assert.equal(cognitoCommands.length, 1);
});

test('recruiter confirmation rejects a missing company name instead of creating an unlinked account', async () => {
  let ddbCalls = 0;
  let cognitoCalls = 0;
  const event = {
    userPoolId: 'pool-test',
    userName: 'recruiter@example.com',
    request: {
      userAttributes: { sub: 'user-123', email: 'recruiter@example.com' },
      clientMetadata: { role: 'recruiter' }
    }
  };

  await assert.rejects(
    handlePostConfirmation(event, {
      tableName: 'test-table',
      docClient: { async send() { ddbCalls += 1; return {}; } },
      cognitoClient: { async send() { cognitoCalls += 1; return {}; } }
    }),
    /company name/i
  );
  assert.equal(ddbCalls, 0);
  assert.equal(cognitoCalls, 0);
});

test('OTP confirmation forwards the registered company name to the post-confirmation trigger', async () => {
  const authContext = await readFile(authContextPath, 'utf8');
  const metadataBlock = authContext.match(/ClientMetadata:\s*\{([^}]+)\}/s)?.[1] || '';
  assert.match(metadataBlock, /companyName\s*:/);
  assert.match(metadataBlock, /pendingProfile\.companyName/);
});

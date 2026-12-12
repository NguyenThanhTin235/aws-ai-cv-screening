const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveEffectivePermissions } = require('../../dist/shared/rbac/permissions.js');
const { requireAuth, requireActiveAuth, assertPermission, AuthError } = require('../../dist/shared/tenant-guard.js');

test('effective permissions combine platform and tenant roles without crossing scopes', () => {
  const permissions = resolveEffectivePermissions('recruiter', 'company_owner');
  assert.ok(permissions.includes('company_members:manage'));
  assert.ok(permissions.includes('jobs:manage_company'));
  assert.ok(!permissions.includes('accounts:assign_role'));
});

test('moderator claims resolve to limited platform permissions and deny role assignment', () => {
  const user = requireAuth({
    requestContext: { authorizer: { claims: { sub: 'mod-1', email: 'mod@example.test', 'custom:platform_role': 'moderator' } } }
  });
  assert.strictEqual(user.platformRole, 'moderator');
  assert.throws(() => assertPermission(user, 'accounts:assign_role'), (error) =>
    error instanceof AuthError && error.statusCode === 403
  );
});

function activeAuthEvent(claimOverrides = {}) {
  return {
    requestContext: {
      authorizer: {
        claims: {
          sub: 'usr_live_1',
          username: 'login-live-1',
          email: 'live@example.test',
          'custom:platform_role': 'super_admin',
          'custom:token_version': '4',
          ...claimOverrides
        }
      }
    }
  };
}

test('requireActiveAuth rejects a suspended live profile', async () => {
  const ddb = { async send() { return { Item: { accountStatus: 'SUSPENDED', platformRole: 'super_admin', tokenVersion: 4 } }; } };
  await assert.rejects(
    requireActiveAuth(activeAuthEvent(), ddb, 'test-table'),
    (error) => error instanceof AuthError && error.statusCode === 403 && error.code === 'ACCOUNT_SUSPENDED'
  );
});

test('requireActiveAuth rejects a token version revoked by account mutation', async () => {
  const ddb = { async send() { return { Item: { accountStatus: 'ACTIVE', platformRole: 'super_admin', tokenVersion: 5 } }; } };
  await assert.rejects(
    requireActiveAuth(activeAuthEvent(), ddb, 'test-table'),
    (error) => error instanceof AuthError && error.statusCode === 401 && error.code === 'TOKEN_REVOKED'
  );
});

test('requireActiveAuth reflects live role demotions and role permission overrides', async () => {
  const ddb = {
    async send(command) {
      if (command.input.Key.SK === 'PROFILE') {
        return { Item: { entityType: 'USER_PROFILE', platformRole: 'moderator', accountStatus: 'ACTIVE', tokenVersion: 4 } };
      }
      if (command.input.Key.SK === 'ROLE#moderator') {
        return { Item: { permissions: ['moderation:jobs'] } };
      }
      return {};
    }
  };
  const user = await requireActiveAuth(activeAuthEvent(), ddb, 'test-table');
  assert.equal(user.platformRole, 'moderator');
  assert.equal(user.role, 'admin');
  assert.deepEqual(user.permissions, ['moderation:jobs']);
});

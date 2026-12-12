import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminResetUserPasswordCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { errorResponse, successResponse } from '../../../shared/response.js';
import { writeAccountAuditLog } from '../../../shared/rbac/audit.js';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  isAdminPlatformRole,
  type AccountStatus,
  type Permission,
  type PlatformRole,
  type RoleCode
} from '../../../shared/rbac/permissions.js';
import { AuthError, assertPermission, requireActiveAuth } from '../../../shared/tenant-guard.js';

const region = process.env.AWS_REGION || 'us-east-1';
const USER_POOL_ID = process.env.USER_POOL_ID || '';
const defaultCognito = new CognitoIdentityProviderClient({ region });

const PLATFORM_ROLES: readonly PlatformRole[] = ['super_admin', 'ops_admin', 'moderator', 'recruiter', 'candidate'];
const ROLE_CODES: readonly RoleCode[] = [
  'super_admin', 'ops_admin', 'moderator', 'recruiter', 'candidate',
  'company_owner', 'hiring_manager', 'recruiter_member', 'interviewer'
];
const ADMIN_TIER_ROLES = new Set<PlatformRole>(['super_admin', 'ops_admin', 'moderator']);
const COGNITO_GROUPS = ['super_admin', 'admin', 'ops_admin', 'moderator', 'recruiter', 'candidate'];

export interface AccountsDeps {
  docClient?: { send: (command: unknown) => Promise<Record<string, unknown>> };
  cognitoClient?: { send: (command: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  userPoolId?: string;
}

function normalizePlatformRole(value: unknown): PlatformRole | undefined {
  return typeof value === 'string' && PLATFORM_ROLES.includes(value as PlatformRole)
    ? value as PlatformRole
    : undefined;
}

function normalizeRoleCode(value: unknown): RoleCode | undefined {
  return typeof value === 'string' && ROLE_CODES.includes(value as RoleCode)
    ? value as RoleCode
    : undefined;
}

function getTargetUserId(event: APIGatewayProxyEvent, path: string): string {
  const proxy = event.pathParameters?.proxy;
  const explicit = event.pathParameters?.userId;
  const rest = path.split('/admin/accounts/')[1]?.split('/')[0];
  const proxyId = typeof proxy === 'string'
    ? (proxy.startsWith('accounts/') ? proxy.slice('accounts/'.length).split('/')[0] : proxy.split('/')[0])
    : '';
  return String(explicit || rest || proxyId || '');
}

function parseBody(event: APIGatewayProxyEvent): Record<string, unknown> | undefined {
  if (!event.body) return undefined;
  try {
    const value = JSON.parse(event.body) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function requiredReason(body: Record<string, unknown> | undefined): string | undefined {
  return typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim() : undefined;
}

async function queryAll(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  input: Record<string, unknown>
): Promise<Array<Record<string, unknown>>> {
  const items: Array<Record<string, unknown>> = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const result = await ddb.send(new QueryCommand({
      TableName: tableName,
      ...input,
      ...(ExclusiveStartKey ? { ExclusiveStartKey } : {})
    }));
    items.push(...((result.Items as Array<Record<string, unknown>> | undefined) || []));
    ExclusiveStartKey = result.LastEvaluatedKey as Record<string, unknown> | undefined;
  } while (ExclusiveStartKey);
  return items;
}

async function getProfile(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  userId: string
): Promise<Record<string, unknown> | undefined> {
  const result = await ddb.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
  }));
  return result.Item as Record<string, unknown> | undefined;
}

async function withSuperAdminMutationLock<T>(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  operation: () => Promise<T>
): Promise<T> {
  const key = { PK: 'RBAC#LOCK', SK: 'SUPER_ADMIN_MUTATION' };
  const now = Math.floor(Date.now() / 1000);
  try {
    await ddb.send(new PutCommand({
      TableName: tableName,
      Item: { ...key, entityType: 'RBAC_MUTATION_LOCK', expire_at: now + 30 },
      ConditionExpression: 'attribute_not_exists(PK) OR expire_at < :now',
      ExpressionAttributeValues: { ':now': now }
    }));
  } catch (error) {
    if ((error as { name?: string }).name === 'ConditionalCheckFailedException') {
      throw new AuthError('Đang xử lý thay đổi quản trị viên cấp cao khác. Vui lòng thử lại.', 409, 'SUPER_ADMIN_MUTATION_IN_PROGRESS');
    }
    throw error;
  }
  try {
    return await operation();
  } finally {
    await ddb.send(new DeleteCommand({ TableName: tableName, Key: key })).catch(() => undefined);
  }
}

async function ensureNotLastSuperAdmin(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  targetId: string,
  target: Record<string, unknown>
): Promise<void> {
  const isSuperAdmin = target.platformRole === 'super_admin' || target.GSI1PK === 'ROLE#ADMIN';
  const targetIsActive = target.accountStatus === 'ACTIVE' || (!target.accountStatus && target.role === 'admin');
  if (!isSuperAdmin || !targetIsActive) return;
  const roleRows = await Promise.all(['ROLE#SUPER_ADMIN', 'ROLE#ADMIN'].map((role) => queryAll(ddb, tableName, {
    IndexName: 'GSI1',
    KeyConditionExpression: 'GSI1PK = :role',
    ExpressionAttributeValues: { ':role': role }
  })));
  const activeById = new Map<string, Record<string, unknown>>();
  for (const item of roleRows.flat()) {
    const isActive = item.accountStatus === 'ACTIVE' || (!item.accountStatus && item.role === 'admin');
    if (isActive && item.userId) activeById.set(String(item.userId), item);
  }
  if (activeById.size <= 1 && activeById.has(targetId)) {
    throw new AuthError('Không thể khóa hoặc hạ quyền quản trị viên cấp cao cuối cùng (BR-RBAC-01).', 409, 'LAST_SUPER_ADMIN');
  }
}

function assertCanMutateTarget(actorRole: PlatformRole, targetRole: unknown): void {
  if (actorRole === 'moderator' && typeof targetRole === 'string' && ADMIN_TIER_ROLES.has(targetRole as PlatformRole)) {
    throw new AuthError('Moderator không được thay đổi tài khoản thuộc nhóm quản trị (BR-RBAC-03).', 403, 'FORBIDDEN');
  }
}

function usernameFor(profile: Record<string, unknown>): string {
  return String(profile.cognitoUsername || profile.username || profile.email || profile.userId || '');
}

async function syncCognitoRole(
  cognito: { send: (command: unknown) => Promise<Record<string, unknown>> },
  userPoolId: string,
  username: string,
  role: PlatformRole
): Promise<void> {
  const groupResult = await cognito.send(new AdminListGroupsForUserCommand({ UserPoolId: userPoolId, Username: username }));
  const groups = (groupResult.Groups as Array<{ GroupName?: string }> | undefined) || [];
  for (const group of groups) {
    const name = group.GroupName || '';
    if (COGNITO_GROUPS.includes(name)) {
      await cognito.send(new AdminRemoveUserFromGroupCommand({ UserPoolId: userPoolId, Username: username, GroupName: name }));
    }
  }
  await cognito.send(new AdminAddUserToGroupCommand({
    UserPoolId: userPoolId,
    Username: username,
    GroupName: role
  }));
  await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username }));
}

export async function handleAccounts(
  event: APIGatewayProxyEvent,
  deps: AccountsDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (command: unknown) => Promise<Record<string, unknown>> });
  const cognito = deps.cognitoClient || (defaultCognito as unknown as { send: (command: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const userPoolId = deps.userPoolId ?? USER_POOL_ID;
  const method = event.httpMethod || 'GET';
  const path = event.path || '';

  try {
    const actor = await requireActiveAuth(event, ddb, tableName);

    if (method === 'GET' && path.endsWith('/admin/accounts')) {
      assertPermission(actor, 'accounts:read');
      const roleFilter = event.queryStringParameters?.role;
      if (roleFilter && !normalizePlatformRole(roleFilter)) {
        return errorResponse('BAD_REQUEST', 'Vai trò nền tảng không hợp lệ.', 400);
      }
      const statusFilter = event.queryStringParameters?.status;
      if (statusFilter && statusFilter !== 'ACTIVE' && statusFilter !== 'SUSPENDED') {
        return errorResponse('BAD_REQUEST', 'Trạng thái tài khoản không hợp lệ.', 400);
      }
      const roleKeys = roleFilter
        ? [`ROLE#${String(roleFilter).toUpperCase()}`, ...(roleFilter === 'super_admin' ? ['ROLE#ADMIN'] : [])]
        : ['ROLE#SUPER_ADMIN', 'ROLE#ADMIN', 'ROLE#OPS_ADMIN', 'ROLE#MODERATOR', 'ROLE#RECRUITER', 'ROLE#CANDIDATE'];
      const queryItems = await Promise.all(roleKeys.map((roleKey) => queryAll(ddb, tableName, {
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :role',
        ...(statusFilter ? {
          FilterExpression: statusFilter === 'ACTIVE'
            ? 'attribute_not_exists(#status) OR #status = :status'
            : '#status = :status',
          ExpressionAttributeNames: { '#status': 'accountStatus' }
        } : {}),
        ExpressionAttributeValues: { ':role': roleKey, ...(statusFilter ? { ':status': statusFilter } : {}) },
        Limit: 100
      })));
      const unique = new Map<string, Record<string, unknown>>();
      for (const item of queryItems.flat()) {
        if (item.entityType !== 'USER_PROFILE' && !item.userId) continue;
        const userId = String(item.userId || '');
        if (userId) unique.set(userId, item);
      }
      const q = String(event.queryStringParameters?.q || '').trim().toLowerCase();
      const accounts = Array.from(unique.values()).map((item): Record<string, unknown> & { accountStatus: AccountStatus } => {
        const effectiveStatus: AccountStatus = item.accountStatus === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
        return { ...item, accountStatus: effectiveStatus };
      }).filter((item) => {
        if (statusFilter && item.accountStatus !== statusFilter) return false;
        if (roleFilter && item.platformRole !== roleFilter && !(roleFilter === 'super_admin' && item.GSI1PK === 'ROLE#ADMIN')) return false;
        return !q || [item.userId, item.email, item.fullName].some((value) => String(value || '').toLowerCase().includes(q));
      });
      return successResponse(accounts);
    }

    if (method === 'GET' && path.includes('/admin/accounts/')) {
      assertPermission(actor, 'accounts:read');
      const userId = getTargetUserId(event, path);
      if (!userId || userId === 'admin') return errorResponse('BAD_REQUEST', 'Thiếu mã tài khoản.', 400);
      const profile = await getProfile(ddb, tableName, userId);
      if (!profile) return errorResponse('NOT_FOUND', 'Không tìm thấy tài khoản.', 404);
      const [membershipRes, auditRes] = await Promise.all([
        ddb.send(new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :user AND begins_with(GSI1SK, :prefix)',
          ExpressionAttributeValues: { ':user': `USER#${userId}`, ':prefix': 'MEMBERSHIP#' }
        })),
        ddb.send(new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :target',
          ExpressionAttributeValues: { ':target': `TARGET_USER#${userId}` },
          ScanIndexForward: false,
          Limit: 50
        }))
      ]);
      return successResponse({
        ...profile,
        memberships: (membershipRes.Items as Array<Record<string, unknown>> | undefined) || [],
        auditLogs: (auditRes.Items as Array<Record<string, unknown>> | undefined) || []
      });
    }

    if (method === 'POST' && path.endsWith('/admin/accounts/admin')) {
      assertPermission(actor, 'accounts:create_admin');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const email = String(body?.email || '').trim().toLowerCase();
      const fullName = String(body?.fullName || '').trim();
      const platformRole = normalizePlatformRole(body?.platformRole);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do tạo tài khoản quản trị.', 400);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName || !platformRole || !isAdminPlatformRole(platformRole)) {
        return errorResponse('BAD_REQUEST', 'Email, họ tên và vai trò quản trị hợp lệ là bắt buộc.', 400);
      }
      if (platformRole === 'super_admin' && actor.platformRole !== 'super_admin') {
        return errorResponse('FORBIDDEN', 'Chỉ super_admin mới được tạo super_admin.', 403);
      }
      const now = new Date().toISOString();
      let userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      let cognitoUsername = email;
      if (userPoolId) {
        const createResult = await cognito.send(new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: email,
          MessageAction: 'SUPPRESS',
          UserAttributes: [
            { Name: 'email', Value: email },
            { Name: 'email_verified', Value: 'true' },
            { Name: 'name', Value: fullName },
            { Name: 'custom:platform_role', Value: platformRole }
          ]
        }));
        const cognitoUser = createResult.User as { Username?: string; Attributes?: Array<{ Name?: string; Value?: string }> } | undefined;
        cognitoUsername = String(cognitoUser?.Username || email);
        userId = String(cognitoUser?.Attributes?.find((attribute) => attribute.Name === 'sub')?.Value || userId);
        await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: userPoolId, Username: cognitoUsername, GroupName: platformRole }));
      }
      const profile = {
        PK: `USER#${userId}`,
        SK: 'PROFILE',
        GSI1PK: `ROLE#${platformRole.toUpperCase()}`,
        GSI1SK: `STATUS#ACTIVE#CREATED#${now}`,
        entityType: 'USER_PROFILE',
        userId,
        cognitoUsername,
        email,
        fullName,
        role: 'admin',
        platformRole,
        accountStatus: 'ACTIVE' as AccountStatus,
        tokenVersion: 1,
        createdAt: now,
        updatedAt: now
      };
      await ddb.send(new PutCommand({ TableName: tableName, Item: profile, ConditionExpression: 'attribute_not_exists(PK)' }));
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: userId,
        action: 'ADMIN_ACCOUNT_CREATED',
        reason,
        after: { email, fullName, platformRole, accountStatus: 'ACTIVE' }
      });
      return successResponse(profile, undefined, 201);
    }

    if (method === 'PATCH' && path.endsWith('/status')) {
      assertPermission(actor, 'accounts:update_status');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const nextStatus = body?.status;
      const targetId = getTargetUserId(event, path);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do thay đổi trạng thái.', 400);
      if (nextStatus !== 'ACTIVE' && nextStatus !== 'SUSPENDED') return errorResponse('BAD_REQUEST', 'Trạng thái tài khoản không hợp lệ.', 400);
      if (actor.userId === targetId && nextStatus === 'SUSPENDED') {
        throw new AuthError('Không thể tự khóa tài khoản (BR-RBAC-02).', 409, 'SELF_SUSPEND');
      }
      const target = await getProfile(ddb, tableName, targetId);
      if (!target) return errorResponse('NOT_FOUND', 'Không tìm thấy tài khoản.', 404);
      assertCanMutateTarget(actor.platformRole, target.platformRole);
      const now = new Date().toISOString();
      const username = usernameFor(target);
      const mutateStatus = async () => {
        if (nextStatus === 'SUSPENDED') await ensureNotLastSuperAdmin(ddb, tableName, targetId, target);
        await ddb.send(new UpdateCommand({
          TableName: tableName,
          Key: { PK: `USER#${targetId}`, SK: 'PROFILE' },
          UpdateExpression: 'SET accountStatus = :status, tokenVersion = if_not_exists(tokenVersion, :zero) + :one, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updatedAt = :now',
          ExpressionAttributeValues: {
            ':status': nextStatus,
            ':zero': 0,
            ':one': 1,
            ':gsi1pk': `ROLE#${String(target.platformRole || 'candidate').toUpperCase()}`,
            ':gsi1sk': `STATUS#${nextStatus}#CREATED#${String(target.createdAt || now)}`,
            ':now': now
          }
        }));
      };
      const targetIsSuperAdmin = target.platformRole === 'super_admin' || target.GSI1PK === 'ROLE#ADMIN';
      if (nextStatus === 'SUSPENDED' && targetIsSuperAdmin) {
        await withSuperAdminMutationLock(ddb, tableName, mutateStatus);
      } else {
        await mutateStatus();
      }
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: targetId,
        action: nextStatus === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_REACTIVATED',
        reason,
        before: { accountStatus: target.accountStatus },
        after: { accountStatus: nextStatus, tokenVersion: Number(target.tokenVersion || 0) + 1 }
      });
      if (userPoolId) {
        if (nextStatus === 'SUSPENDED') {
          await cognito.send(new AdminDisableUserCommand({ UserPoolId: userPoolId, Username: username }));
          await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: username }));
        } else {
          await cognito.send(new AdminEnableUserCommand({ UserPoolId: userPoolId, Username: username }));
        }
      }
      return successResponse({ userId: targetId, accountStatus: nextStatus, tokenVersion: Number(target.tokenVersion || 0) + 1 });
    }

    if (method === 'PATCH' && path.endsWith('/role')) {
      assertPermission(actor, 'accounts:assign_role');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const nextRole = normalizePlatformRole(body?.platformRole);
      const targetId = getTargetUserId(event, path);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do thay đổi vai trò.', 400);
      if (!nextRole) return errorResponse('BAD_REQUEST', 'Vai trò nền tảng không hợp lệ.', 400);
      if (actor.userId === targetId) throw new AuthError('Không thể tự thay đổi vai trò nền tảng (BR-RBAC-02).', 409, 'SELF_ROLE_CHANGE');
      const target = await getProfile(ddb, tableName, targetId);
      if (!target) return errorResponse('NOT_FOUND', 'Không tìm thấy tài khoản.', 404);
      assertCanMutateTarget(actor.platformRole, target.platformRole);
      if (nextRole === 'super_admin' && actor.platformRole !== 'super_admin') {
        return errorResponse('FORBIDDEN', 'Chỉ super_admin mới được gán vai trò super_admin.', 403);
      }
      const now = new Date().toISOString();
      const username = usernameFor(target);
      const coarseRole = isAdminPlatformRole(nextRole) ? 'admin' : nextRole;
      const mutateRole = async () => {
        if (nextRole !== 'super_admin') await ensureNotLastSuperAdmin(ddb, tableName, targetId, target);
        await ddb.send(new UpdateCommand({
          TableName: tableName,
          Key: { PK: `USER#${targetId}`, SK: 'PROFILE' },
          UpdateExpression: 'SET platformRole = :platformRole, #role = :role, tokenVersion = if_not_exists(tokenVersion, :zero) + :one, GSI1PK = :gsi1pk, GSI1SK = :gsi1sk, updatedAt = :now',
          ExpressionAttributeNames: { '#role': 'role' },
          ExpressionAttributeValues: {
            ':platformRole': nextRole,
            ':role': coarseRole,
            ':zero': 0,
            ':one': 1,
            ':gsi1pk': `ROLE#${nextRole.toUpperCase()}`,
            ':gsi1sk': `STATUS#${String(target.accountStatus || 'ACTIVE')}#CREATED#${String(target.createdAt || now)}`,
            ':now': now
          }
        }));
      };
      const targetIsSuperAdmin = target.platformRole === 'super_admin' || target.GSI1PK === 'ROLE#ADMIN';
      if (nextRole !== 'super_admin' && targetIsSuperAdmin) {
        await withSuperAdminMutationLock(ddb, tableName, mutateRole);
      } else {
        await mutateRole();
      }
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: targetId,
        action: 'PLATFORM_ROLE_CHANGED',
        reason,
        before: { platformRole: target.platformRole, role: target.role },
        after: { platformRole: nextRole, role: coarseRole, tokenVersion: Number(target.tokenVersion || 0) + 1 }
      });
      if (userPoolId) await syncCognitoRole(cognito, userPoolId, username, nextRole);
      return successResponse({ userId: targetId, platformRole: nextRole, role: coarseRole, tokenVersion: Number(target.tokenVersion || 0) + 1 });
    }

    if (method === 'POST' && path.endsWith('/force-logout')) {
      assertPermission(actor, 'accounts:force_logout');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const targetId = getTargetUserId(event, path);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do đăng xuất.', 400);
      const target = await getProfile(ddb, tableName, targetId);
      if (!target) return errorResponse('NOT_FOUND', 'Không tìm thấy tài khoản.', 404);
      assertCanMutateTarget(actor.platformRole, target.platformRole);
      const nextVersion = Number(target.tokenVersion || 0) + 1;
      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${targetId}`, SK: 'PROFILE' },
        UpdateExpression: 'SET tokenVersion = :version, updatedAt = :now',
        ExpressionAttributeValues: { ':version': nextVersion, ':now': new Date().toISOString() }
      }));
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: targetId,
        action: 'ACCOUNT_FORCE_LOGOUT',
        reason,
        before: { tokenVersion: target.tokenVersion },
        after: { tokenVersion: nextVersion }
      });
      if (userPoolId) await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: usernameFor(target) }));
      return successResponse({ userId: targetId, tokenVersion: nextVersion, loggedOutEverywhere: true });
    }

    if (method === 'POST' && path.endsWith('/reset-password')) {
      assertPermission(actor, 'accounts:reset_password');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const targetId = getTargetUserId(event, path);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do yêu cầu đặt lại mật khẩu.', 400);
      if (!userPoolId) return errorResponse('SERVICE_UNAVAILABLE', 'Dịch vụ xác thực chưa được cấu hình.', 503);
      const target = await getProfile(ddb, tableName, targetId);
      if (!target) return errorResponse('NOT_FOUND', 'Không tìm thấy tài khoản.', 404);
      assertCanMutateTarget(actor.platformRole, target.platformRole);
      await cognito.send(new AdminResetUserPasswordCommand({ UserPoolId: userPoolId, Username: usernameFor(target) }));
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: targetId,
        action: 'ACCOUNT_PASSWORD_RESET_REQUESTED',
        reason
      });
      return successResponse({ userId: targetId, resetRequested: true });
    }

    if (method === 'GET' && path.endsWith('/admin/roles')) {
      assertPermission(actor, 'roles:read');
      const items = await queryAll(ddb, tableName, {
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'RBAC#ROLE' }
      });
      const overrides = Object.fromEntries(items.map((item) => [String(item.roleCode || String(item.SK || '').replace('ROLE#', '')), item.permissions || []]));
      return successResponse({ catalog: PERMISSION_CATALOG, defaults: DEFAULT_ROLE_PERMISSIONS, overrides });
    }

    if (method === 'PUT' && path.endsWith('/permissions') && path.includes('/admin/roles/')) {
      assertPermission(actor, 'roles:write');
      const roleCode = normalizeRoleCode(path.split('/admin/roles/')[1]?.split('/')[0] || event.pathParameters?.roleCode);
      const body = parseBody(event);
      const reason = requiredReason(body);
      const permissions = body?.permissions;
      if (!roleCode) return errorResponse('BAD_REQUEST', 'Vai trò không hợp lệ.', 400);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do thay đổi quyền.', 400);
      if (!Array.isArray(permissions) || permissions.some((code) => typeof code !== 'string' || !PERMISSION_CATALOG.some((item) => item.code === code))) {
        return errorResponse('BAD_REQUEST', 'Danh sách quyền chứa mã không hợp lệ.', 400);
      }
      const normalizedPermissions = Array.from(new Set(permissions as Permission[]));
      if (roleCode === 'super_admin' && (!normalizedPermissions.includes('roles:write') || !normalizedPermissions.includes('accounts:assign_role'))) {
        return errorResponse('CONFLICT', 'Không thể gỡ quyền quản trị vai trò hoặc gán vai trò khỏi super_admin.', 409);
      }
      const key = { PK: 'RBAC#ROLE', SK: `ROLE#${roleCode}` };
      const oldRes = await ddb.send(new GetCommand({ TableName: tableName, Key: key }));
      const previous = oldRes.Item as Record<string, unknown> | undefined;
      const now = new Date().toISOString();
      await ddb.send(new PutCommand({
        TableName: tableName,
        Item: { ...key, entityType: 'ROLE_PERMISSION_OVERRIDE', roleCode, permissions: normalizedPermissions, updatedAt: now, updatedBy: actor.userId }
      }));
      await writeAccountAuditLog(ddb, tableName, {
        actorId: actor.userId,
        actorRole: actor.platformRole,
        targetUserId: `ROLE#${roleCode}`,
        action: 'ROLE_PERMISSIONS_CHANGED',
        reason,
        before: { permissions: previous?.permissions },
        after: { permissions: normalizedPermissions }
      });
      return successResponse({ roleCode, permissions: normalizedPermissions, updatedAt: now });
    }

    if (method === 'GET' && path.endsWith('/admin/audit-logs')) {
      assertPermission(actor, 'audit:read');
      const targetUserId = event.queryStringParameters?.targetUserId;
      const actorId = event.queryStringParameters?.actorId;
      const query = targetUserId
        ? { IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :key', ExpressionAttributeValues: { ':key': `TARGET_USER#${targetUserId}` } }
        : actorId
          ? { IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :key', ExpressionAttributeValues: { ':key': `ACTOR#${actorId}` } }
          : { KeyConditionExpression: 'PK = :key', ExpressionAttributeValues: { ':key': 'AUDIT#ACCOUNT' } };
      const result = await ddb.send(new QueryCommand({ TableName: tableName, ...query, ScanIndexForward: false, Limit: 100 }));
      return successResponse((result.Items as Array<Record<string, unknown>> | undefined) || []);
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (error) {
    if (error instanceof AuthError) return errorResponse(error.code, error.message, error.statusCode);
    console.error('[AccountsHandler Error]:', error);
    return errorResponse('INTERNAL_ERROR', 'Không thể xử lý yêu cầu quản lý tài khoản.', 500);
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => handleAccounts(event);

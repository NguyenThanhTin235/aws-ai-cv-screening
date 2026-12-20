import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { randomUUID } from 'crypto';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { errorResponse, successResponse } from '../../../shared/response.js';
import { writeAccountAuditLog } from '../../../shared/rbac/audit.js';
import type { CompanyRole } from '../../../shared/rbac/permissions.js';
import {
  AuthError,
  assertCompanyAccess,
  assertPermission,
  assertRole,
  requireActiveAuth
} from '../../../shared/tenant-guard.js';
import type { NotificationEventPayload } from '../../../shared/notifications/types.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';

export interface CompanyEntity {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'COMPANY';
  companyId: string;
  ownerId?: string;
  companyName: string;
  companyScale?: string;
  website?: string;
  logoUrl?: string;
  description?: string;
  address?: string;
  status: 'ACTIVE' | 'PENDING' | 'SUSPENDED';
  isVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompaniesDeps {
  docClient?: { send: (command: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  publishNotification?: (payload: NotificationEventPayload) => Promise<boolean>;
}

const COMPANY_ROLES: readonly CompanyRole[] = ['company_owner', 'hiring_manager', 'recruiter_member', 'interviewer'];
const INVITABLE_ROLES: readonly CompanyRole[] = ['hiring_manager', 'recruiter_member', 'interviewer'];
const PROFILE_FIELDS = ['companyName', 'companyScale', 'website', 'logoUrl', 'description', 'address'] as const;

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

function getCompanyId(event: APIGatewayProxyEvent, path: string): string {
  const pathMatch = path.match(/\/companies\/([^/]+)/);
  return String(event.pathParameters?.id || pathMatch?.[1] || '');
}

function getMemberId(event: APIGatewayProxyEvent, path: string): string {
  const proxy = event.pathParameters?.proxy;
  const pathMatch = path.match(/\/companies\/[^/]+\/members\/([^/]+)/);
  return String(event.pathParameters?.memberId || pathMatch?.[1] || (typeof proxy === 'string' ? proxy.split('/').slice(-2)[0] : '') || '');
}

function getInviteId(event: APIGatewayProxyEvent, path: string): string {
  const proxy = event.pathParameters?.proxy;
  const pathMatch = path.match(/\/companies\/invitations\/([^/]+)/);
  return String(event.pathParameters?.inviteId || pathMatch?.[1] || (typeof proxy === 'string' ? proxy.split('/').slice(-2)[0] : '') || '');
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

async function getCompanyMembers(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  companyId: string
): Promise<Array<Record<string, unknown>>> {
  return queryAll(ddb, tableName, {
    KeyConditionExpression: 'PK = :company AND begins_with(SK, :memberPrefix)',
    ExpressionAttributeValues: { ':company': `COMPANY#${companyId}`, ':memberPrefix': 'MEMBER#' }
  });
}

async function ensureNotLastCompanyOwner(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  companyId: string,
  memberId: string
): Promise<void> {
  const members = await getCompanyMembers(ddb, tableName, companyId);
  const owners = members.filter((member) => member.companyRole === 'company_owner' && member.accountStatus === 'ACTIVE');
  if (owners.length <= 1 && owners.some((owner) => owner.userId === memberId)) {
    throw new AuthError('Không thể hạ quyền hoặc xóa chủ sở hữu cuối cùng của doanh nghiệp (BR-RBAC-04).', 409, 'LAST_COMPANY_OWNER');
  }
}

async function withOwnerMutationLock<T>(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  companyId: string,
  operation: () => Promise<T>
): Promise<T> {
  const key = { PK: `COMPANY#${companyId}`, SK: 'LOCK#OWNER_MUTATION' };
  const now = Math.floor(Date.now() / 1000);
  try {
    await ddb.send(new PutCommand({
      TableName: tableName,
      Item: { ...key, entityType: 'OWNER_MUTATION_LOCK', expire_at: now + 30 },
      ConditionExpression: 'attribute_not_exists(PK) OR expire_at < :now',
      ExpressionAttributeValues: { ':now': now }
    }));
  } catch (error) {
    if ((error as { name?: string }).name === 'ConditionalCheckFailedException') {
      throw new AuthError('Đang xử lý thay đổi chủ sở hữu khác. Vui lòng thử lại.', 409, 'OWNER_MUTATION_IN_PROGRESS');
    }
    throw error;
  }
  try {
    return await operation();
  } finally {
    await ddb.send(new DeleteCommand({ TableName: tableName, Key: key })).catch(() => undefined);
  }
}

async function auditCompanyChange(
  ddb: { send: (command: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  actor: { userId: string; platformRole: string; companyRole?: string },
  targetUserId: string,
  companyId: string,
  action: string,
  reason: string,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>
): Promise<void> {
  await writeAccountAuditLog(ddb, tableName, {
    actorId: actor.userId,
    actorRole: `${actor.platformRole}${actor.companyRole ? `:${actor.companyRole}` : ''}`,
    targetUserId,
    action,
    reason,
    before,
    after,
    details: { companyId }
  });
}

export async function handleCompanies(
  event: APIGatewayProxyEvent,
  deps: CompaniesDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (command: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const notify = deps.publishNotification || publishNotificationEvent;
  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    if (method === 'GET' && path.endsWith('/companies/my')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'company:read');
      if (!user.companyId) return errorResponse('NOT_FOUND', 'Tài khoản chưa được gắn với hồ sơ doanh nghiệp nào.', 404);
      assertCompanyAccess(user, user.companyId);
      const res = await ddb.send(new GetCommand({
        TableName: tableName,
        Key: { PK: `COMPANY#${user.companyId}`, SK: 'METADATA' }
      }));
      if (!res.Item) return errorResponse('NOT_FOUND', `Không tìm thấy hồ sơ doanh nghiệp: ${user.companyId}`, 404);
      return successResponse(res.Item);
    }

    if (path.includes('/companies/invitations/') && path.endsWith('/accept') && method === 'POST') {
      const user = await requireActiveAuth(event, ddb, tableName);
      const inviteId = getInviteId(event, path);
      if (!inviteId) return errorResponse('BAD_REQUEST', 'Thiếu mã lời mời.', 400);
      if (user.platformRole !== 'recruiter') {
        return errorResponse('FORBIDDEN', 'Chỉ tài khoản nhà tuyển dụng mới có thể tham gia đội ngũ doanh nghiệp.', 403);
      }
      const inviteRes = await ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `INVITE#${inviteId}`, SK: 'METADATA' } }));
      const invite = inviteRes.Item as Record<string, unknown> | undefined;
      if (!invite || invite.status !== 'PENDING') return errorResponse('NOT_FOUND', 'Lời mời không tồn tại hoặc đã được sử dụng.', 404);
      if (String(invite.email || '').toLowerCase() !== user.email.toLowerCase()) {
        return errorResponse('FORBIDDEN', 'Lời mời này không được gửi đến địa chỉ email của tài khoản hiện tại.', 403);
      }
      if (Date.parse(String(invite.expiresAt || '')) <= Date.now()) {
        return errorResponse('CONFLICT', 'Lời mời đã hết hạn.', 409);
      }
      const companyId = String(invite.companyId || '');
      const companyRole = invite.companyRole as CompanyRole;
      const now = new Date().toISOString();
      const membership = {
        PK: `COMPANY#${companyId}`,
        SK: `MEMBER#${user.userId}`,
        GSI1PK: `USER#${user.userId}`,
        GSI1SK: `MEMBERSHIP#${companyId}`,
        GSI2PK: `COMPANY#${companyId}`,
        GSI2SK: `ROLE#${companyRole}#${user.userId}`,
        entityType: 'COMPANY_MEMBER',
        userId: user.userId,
        email: user.email,
        companyId,
        companyRole,
        accountStatus: 'ACTIVE',
        joinedAt: now,
        updatedAt: now
      };
      try {
        await ddb.send(new TransactWriteCommand({
          TransactItems: [
            { Update: {
              TableName: tableName,
              Key: { PK: `INVITE#${inviteId}`, SK: 'METADATA' },
              UpdateExpression: 'SET #status = :accepted, acceptedBy = :userId, acceptedAt = :now',
              ConditionExpression: '#status = :pending AND expiresAt > :now',
              ExpressionAttributeNames: { '#status': 'status' },
              ExpressionAttributeValues: { ':accepted': 'ACCEPTED', ':pending': 'PENDING', ':userId': user.userId, ':now': now }
            } },
            { Put: { TableName: tableName, Item: membership, ConditionExpression: 'attribute_not_exists(PK)' } },
            { Update: {
              TableName: tableName,
              Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' },
              UpdateExpression: 'SET companyId = :companyId, companyRole = :companyRole, GSI2PK = :gsi2pk, GSI2SK = :gsi2sk, tokenVersion = if_not_exists(tokenVersion, :zero) + :one, updatedAt = :now',
              ConditionExpression: 'attribute_not_exists(companyId)',
              ExpressionAttributeValues: {
                ':companyId': companyId, ':companyRole': companyRole,
                ':gsi2pk': `COMPANY#${companyId}`, ':gsi2sk': `MEMBER#${user.userId}`,
                ':zero': 0, ':one': 1, ':now': now
              }
            } }
          ]
        }));
      } catch (error) {
        if ((error as { name?: string }).name === 'TransactionCanceledException') {
          return errorResponse('CONFLICT', 'Tài khoản đã thuộc về doanh nghiệp khác hoặc lời mời vừa được sử dụng.', 409);
        }
        throw error;
      }
      await auditCompanyChange(ddb, tableName, user, user.userId, companyId, 'COMPANY_INVITATION_ACCEPTED', 'Chấp nhận lời mời doanh nghiệp', undefined, { companyRole });
      await notify({
        eventType: 'COMPANY_MEMBER_JOINED',
        idempotencyKey: `company_member_joined_${companyId}_${user.userId}_${now}`,
        recipientRole: 'recruiter',
        companyId,
        title: 'Thành viên mới tham gia doanh nghiệp',
        summary: `${user.fullName || user.email} đã tham gia đội ngũ doanh nghiệp.`,
        body: `${user.fullName || user.email} đã chấp nhận lời mời với vai trò ${companyRole}.`,
        category: 'SYSTEM',
        severity: 'INFO',
        sendEmail: false,
        metadata: { userId: user.userId, companyRole }
      });
      return successResponse({ companyId, companyRole, joinedAt: now });
    }

    if (path.includes('/companies/') && path.endsWith('/members') && method === 'GET') {
      const user = await requireActiveAuth(event, ddb, tableName);
      const companyId = getCompanyId(event, path);
      if (!companyId) return errorResponse('BAD_REQUEST', 'Thiếu mã công ty trong URL.', 400);
      assertPermission(user, 'company_members:read');
      assertCompanyAccess(user, companyId);
      const members = await getCompanyMembers(ddb, tableName, companyId);
      return successResponse(members.filter((member) => member.entityType === 'COMPANY_MEMBER'));
    }

    if (path.includes('/companies/') && path.includes('/members/') && (method === 'PATCH' || method === 'DELETE')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      const companyId = getCompanyId(event, path);
      const memberId = getMemberId(event, path);
      if (!companyId || !memberId) return errorResponse('BAD_REQUEST', 'Thiếu mã công ty hoặc thành viên.', 400);
      assertPermission(user, 'company_members:manage');
      assertCompanyAccess(user, companyId);
      const body = parseBody(event);
      const reason = requiredReason(body);
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do thay đổi thành viên.', 400);
      const memberRes = await ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `COMPANY#${companyId}`, SK: `MEMBER#${memberId}` } }));
      const member = memberRes.Item as Record<string, unknown> | undefined;
      if (!member || member.entityType !== 'COMPANY_MEMBER') return errorResponse('NOT_FOUND', 'Không tìm thấy thành viên doanh nghiệp.', 404);
      if (user.companyRole !== 'company_owner' && member.companyRole === 'company_owner') {
        return errorResponse('FORBIDDEN', 'Chỉ chủ sở hữu mới có thể thay đổi vai trò hoặc xóa chủ sở hữu khác.', 403);
      }

      if (method === 'PATCH') {
        const nextRole = body?.companyRole;
        if (typeof nextRole !== 'string' || !COMPANY_ROLES.includes(nextRole as CompanyRole)) {
          return errorResponse('BAD_REQUEST', 'Vai trò doanh nghiệp không hợp lệ.', 400);
        }
        if (nextRole === 'company_owner' && user.companyRole !== 'company_owner') {
          return errorResponse('FORBIDDEN', 'Chỉ chủ sở hữu mới có thể chỉ định chủ sở hữu khác.', 403);
        }
        const update = async () => {
          if (member.companyRole === 'company_owner' && nextRole !== 'company_owner') {
            await ensureNotLastCompanyOwner(ddb, tableName, companyId, memberId);
          }
          const now = new Date().toISOString();
          await ddb.send(new TransactWriteCommand({
            TransactItems: [
              { Update: {
                TableName: tableName,
                Key: { PK: `COMPANY#${companyId}`, SK: `MEMBER#${memberId}` },
                UpdateExpression: 'SET companyRole = :role, GSI2SK = :gsi2sk, updatedAt = :now',
                ConditionExpression: 'companyRole = :oldRole AND accountStatus = :active',
                ExpressionAttributeValues: { ':role': nextRole, ':oldRole': member.companyRole, ':active': 'ACTIVE', ':gsi2sk': `ROLE#${nextRole}#${memberId}`, ':now': now }
              } },
              { Update: {
                TableName: tableName,
                Key: { PK: `USER#${memberId}`, SK: 'PROFILE' },
                UpdateExpression: 'SET companyRole = :role, tokenVersion = if_not_exists(tokenVersion, :zero) + :one, updatedAt = :now',
                ExpressionAttributeValues: { ':role': nextRole, ':zero': 0, ':one': 1, ':now': now }
              } }
            ]
          }));
          await auditCompanyChange(ddb, tableName, user, memberId, companyId, 'COMPANY_MEMBER_ROLE_CHANGED', reason, { companyRole: member.companyRole }, { companyRole: nextRole });
          return successResponse({ companyId, userId: memberId, companyRole: nextRole, updatedAt: now });
        };
        const result = member.companyRole === 'company_owner' && nextRole !== 'company_owner'
          ? await withOwnerMutationLock(ddb, tableName, companyId, update)
          : await update();
        return result;
      }

      const remove = async () => {
        if (member.companyRole === 'company_owner') await ensureNotLastCompanyOwner(ddb, tableName, companyId, memberId);
        const now = new Date().toISOString();
        await ddb.send(new TransactWriteCommand({
          TransactItems: [
            { Delete: {
              TableName: tableName,
              Key: { PK: `COMPANY#${companyId}`, SK: `MEMBER#${memberId}` },
              ConditionExpression: 'entityType = :member AND accountStatus = :active',
              ExpressionAttributeValues: { ':member': 'COMPANY_MEMBER', ':active': 'ACTIVE' }
            } },
            { Update: {
              TableName: tableName,
              Key: { PK: `USER#${memberId}`, SK: 'PROFILE' },
              UpdateExpression: 'SET tokenVersion = if_not_exists(tokenVersion, :zero) + :one, updatedAt = :now REMOVE companyId, companyRole, GSI2PK, GSI2SK',
              ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':now': now }
            } }
          ]
        }));
        await auditCompanyChange(ddb, tableName, user, memberId, companyId, 'COMPANY_MEMBER_REMOVED', reason, { companyRole: member.companyRole }, { removed: true });
        return successResponse({ companyId, userId: memberId, removed: true, updatedAt: now });
      };
      return member.companyRole === 'company_owner'
        ? await withOwnerMutationLock(ddb, tableName, companyId, remove)
        : await remove();
    }

    if (path.includes('/companies/') && path.endsWith('/invitations') && (method === 'GET' || method === 'POST')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      const companyId = getCompanyId(event, path);
      if (!companyId) return errorResponse('BAD_REQUEST', 'Thiếu mã công ty trong URL.', 400);
      assertCompanyAccess(user, companyId);
      if (method === 'GET') {
        assertPermission(user, 'company_members:read');
        const invitations = await queryAll(ddb, tableName, {
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :company AND begins_with(GSI1SK, :prefix)',
          ExpressionAttributeValues: { ':company': `COMPANY#${companyId}`, ':prefix': 'INVITE#' },
          ScanIndexForward: false
        });
        return successResponse(invitations.filter((item) => item.status === 'PENDING'));
      }
      assertPermission(user, 'company_members:manage');
      const body = parseBody(event);
      const reason = requiredReason(body);
      const email = String(body?.email || '').trim().toLowerCase();
      const companyRole = body?.companyRole;
      if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng cung cấp lý do mời thành viên.', 400);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof companyRole !== 'string' || !INVITABLE_ROLES.includes(companyRole as CompanyRole)) {
        return errorResponse('BAD_REQUEST', 'Email hoặc vai trò thành viên không hợp lệ.', 400);
      }
      const inviteId = randomUUID();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const invitation = {
        PK: `INVITE#${inviteId}`,
        SK: 'METADATA',
        GSI1PK: `COMPANY#${companyId}`,
        GSI1SK: `INVITE#${now.toISOString()}#${inviteId}`,
        entityType: 'COMPANY_INVITATION',
        inviteId,
        companyId,
        email,
        companyRole,
        status: 'PENDING',
        invitedBy: user.userId,
        createdAt: now.toISOString(),
        expiresAt,
        expire_at: Math.floor(Date.parse(expiresAt) / 1000)
      };
      await ddb.send(new PutCommand({ TableName: tableName, Item: invitation, ConditionExpression: 'attribute_not_exists(PK)' }));
      await auditCompanyChange(ddb, tableName, user, email, companyId, 'COMPANY_INVITATION_CREATED', reason, undefined, { email, companyRole, inviteId });
      return successResponse({ inviteId, companyId, email, companyRole, status: 'PENDING', expiresAt }, undefined, 201);
    }

    if (method === 'PUT' && path.includes('/companies/') && !path.endsWith('/members') && !path.endsWith('/invitations')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      const companyId = getCompanyId(event, path);
      if (!companyId || companyId === 'my') return errorResponse('BAD_REQUEST', 'Thiếu mã công ty.', 400);
      assertPermission(user, 'company:update_profile');
      assertCompanyAccess(user, companyId);
      const body = parseBody(event);
      if (!body) return errorResponse('BAD_REQUEST', 'Dữ liệu hồ sơ doanh nghiệp không hợp lệ.', 400);
      const updates = PROFILE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(body, field));
      if (updates.length === 0) return errorResponse('BAD_REQUEST', 'Không có trường hợp lệ để cập nhật.', 400);
      if (typeof body.companyName === 'string' && !body.companyName.trim()) return errorResponse('BAD_REQUEST', 'Tên doanh nghiệp không được để trống.', 400);
      const now = new Date().toISOString();
      const names: Record<string, string> = { '#updatedAt': 'updatedAt' };
      const values: Record<string, unknown> = { ':updatedAt': now };
      const assignments = updates.map((field, index) => {
        const value = body[field];
        if (typeof value !== 'string') throw new AuthError(`Trường ${field} phải là chuỗi.`, 400, 'BAD_REQUEST');
        const name = `#field${index}`;
        const token = `:field${index}`;
        names[name] = field;
        values[token] = value.trim();
        return `${name} = ${token}`;
      });
      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: `COMPANY#${companyId}`, SK: 'METADATA' },
        UpdateExpression: `SET ${assignments.join(', ')}, #updatedAt = :updatedAt`,
        ExpressionAttributeNames: names,
        ConditionExpression: 'entityType = :company',
        ExpressionAttributeValues: { ...values, ':company': 'COMPANY' }
      }));
      return successResponse({ companyId, updatedAt: now });
    }

    if (method === 'GET' && pathParams.id) {
      const companyId = pathParams.id;
      const res = await ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `COMPANY#${companyId}`, SK: 'METADATA' } }));
      if (!res.Item) return errorResponse('NOT_FOUND', `Không tìm thấy doanh nghiệp: ${companyId}`, 404);
      return successResponse(res.Item);
    }

    if (method === 'POST' && path.endsWith('/companies')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertRole(user, ['recruiter', 'admin']);
      if (!event.body) return errorResponse('BAD_REQUEST', 'Thiếu nội dung yêu cầu (body empty).', 400);
      const body = parseBody(event);
      const companyName = String(body?.companyName || '').trim();
      if (!companyName) return errorResponse('BAD_REQUEST', 'Tên doanh nghiệp (companyName) là bắt buộc.', 400);
      const companyScale = typeof body?.companyScale === 'string' ? body.companyScale : '50-100 nhân sự';
      const website = typeof body?.website === 'string' ? body.website : '';
      const logoUrl = typeof body?.logoUrl === 'string' ? body.logoUrl : '';
      const description = typeof body?.description === 'string' ? body.description : '';
      const address = typeof body?.address === 'string' ? body.address : '';
      const companyId = `comp_${Date.now()}_${randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const newCompany: CompanyEntity & { ownerCount: number } = {
        PK: `COMPANY#${companyId}`, SK: 'METADATA',
        GSI1PK: 'COMPANIES', GSI1SK: `NAME#${companyName}`,
        GSI2PK: 'STATUS#ACTIVE', GSI2SK: `CREATED#${now}`,
        entityType: 'COMPANY', companyId, ownerId: user.userId, ownerCount: 1,
        companyName, companyScale, website, logoUrl, description, address,
        status: 'ACTIVE', isVerified: true, createdAt: now, updatedAt: now
      };
      const membership = {
        PK: `COMPANY#${companyId}`, SK: `MEMBER#${user.userId}`,
        GSI1PK: `USER#${user.userId}`, GSI1SK: `MEMBERSHIP#${companyId}`,
        GSI2PK: `COMPANY#${companyId}`, GSI2SK: `ROLE#company_owner#${user.userId}`,
        entityType: 'COMPANY_MEMBER', userId: user.userId, email: user.email, companyId,
        companyRole: 'company_owner', accountStatus: 'ACTIVE', joinedAt: now, updatedAt: now
      };
      try {
        await ddb.send(new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: newCompany, ConditionExpression: 'attribute_not_exists(PK)' } },
            { Put: { TableName: tableName, Item: membership, ConditionExpression: 'attribute_not_exists(PK)' } },
            { Update: {
              TableName: tableName,
              Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' },
              UpdateExpression: 'SET companyId = :companyId, companyName = :companyName, companyRole = :companyRole, GSI2PK = :gsi2pk, GSI2SK = :gsi2sk, tokenVersion = if_not_exists(tokenVersion, :zero) + :one, updatedAt = :now',
              ConditionExpression: 'attribute_not_exists(companyId)',
              ExpressionAttributeValues: {
                ':companyId': companyId, ':companyName': companyName, ':companyRole': 'company_owner',
                ':gsi2pk': `COMPANY#${companyId}`, ':gsi2sk': `MEMBER#${user.userId}`,
                ':zero': 0, ':one': 1, ':now': now
              }
            } }
          ]
        }));
      } catch (error) {
        if ((error as { name?: string }).name === 'TransactionCanceledException') {
          return errorResponse('CONFLICT', 'Tài khoản đã thuộc về một doanh nghiệp hoặc mã doanh nghiệp đã tồn tại.', 409);
        }
        throw error;
      }
      return successResponse({ ...newCompany, companyRole: 'company_owner' }, undefined, 201);
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (error) {
    if (error instanceof AuthError) return errorResponse(error.code, error.message, error.statusCode);
    console.error('[CompaniesHandler Error]:', error);
    return errorResponse('INTERNAL_ERROR', 'Không thể xử lý yêu cầu doanh nghiệp.', 500);
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => handleCompanies(event);

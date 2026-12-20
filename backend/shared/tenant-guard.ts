import type { APIGatewayProxyEvent } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { setRequestOriginFromEvent } from './response.js';
import {
  AccountStatus,
  CompanyRole,
  Permission,
  PERMISSION_CATALOG,
  PlatformRole,
  RolePermissionOverrides,
  resolveEffectivePermissions,
  toCoarseRole
} from './rbac/permissions.js';

export type UserRole = 'candidate' | 'recruiter' | 'admin';

export interface AuthUser {
  userId: string;
  cognitoUsername?: string;
  email: string;
  role: UserRole;
  platformRole: PlatformRole;
  companyRole?: CompanyRole;
  accountStatus: AccountStatus;
  permissions: Permission[];
  tokenVersion?: number;
  companyId?: string;
  groups: string[];
  fullName?: string;
}

export class AuthError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 401, code = 'UNAUTHORIZED') {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const PLATFORM_ROLES: readonly PlatformRole[] = ['super_admin', 'ops_admin', 'moderator', 'recruiter', 'candidate'];
const COMPANY_ROLES: readonly CompanyRole[] = ['company_owner', 'hiring_manager', 'recruiter_member', 'interviewer'];
const ACCOUNT_STATUSES: readonly AccountStatus[] = ['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'PENDING_DELETION', 'ANONYMIZED'];

export function normalizePlatformRole(value: unknown): PlatformRole | undefined {
  return typeof value === 'string' && PLATFORM_ROLES.includes(value as PlatformRole)
    ? value as PlatformRole
    : value === 'admin' ? 'super_admin' : undefined;
}

function roleFromGroups(groups: string[], claims?: Record<string, unknown>): PlatformRole {
  const claimed = normalizePlatformRole(claims?.['custom:platform_role'] ?? claims?.['custom:role']);
  if (claimed) return claimed;
  if (groups.includes('super_admin') || groups.includes('admin')) return 'super_admin';
  if (groups.includes('ops_admin')) return 'ops_admin';
  if (groups.includes('moderator')) return 'moderator';
  if (groups.includes('recruiter')) return 'recruiter';
  return 'candidate';
}

function normalizeCompanyRole(value: unknown): CompanyRole | undefined {
  return typeof value === 'string' && COMPANY_ROLES.includes(value as CompanyRole)
    ? value as CompanyRole
    : undefined;
}

function normalizeAccountStatus(value: unknown): AccountStatus {
  return typeof value === 'string' && ACCOUNT_STATUSES.includes(value as AccountStatus)
    ? value as AccountStatus
    : 'ACTIVE';
}

function parseGroups(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return value.split(',').map((group) => group.trim()).filter(Boolean);
  return [];
}

function userFromRole(input: {
  userId: string;
  cognitoUsername?: string;
  email: string;
  platformRole: PlatformRole;
  companyId?: string;
  companyRole?: CompanyRole;
  accountStatus?: AccountStatus;
  tokenVersion?: number;
  groups: string[];
  fullName?: string;
  permissions?: Permission[];
}): AuthUser {
  const companyRole = input.companyRole || (input.platformRole === 'recruiter' && input.companyId ? 'recruiter_member' : undefined);
  return {
    userId: input.userId,
    cognitoUsername: input.cognitoUsername || input.userId,
    email: input.email,
    role: toCoarseRole(input.platformRole),
    platformRole: input.platformRole,
    companyRole,
    accountStatus: input.accountStatus || 'ACTIVE',
    permissions: input.permissions || resolveEffectivePermissions(input.platformRole, companyRole),
    tokenVersion: input.tokenVersion,
    companyId: input.companyId,
    groups: input.groups,
    fullName: input.fullName
  };
}

/** Extract the authenticated principal from verified Cognito authorizer claims or local-only mock headers. */
export function extractUserFromEvent(event: APIGatewayProxyEvent): AuthUser | null {
  setRequestOriginFromEvent(event);
  const authorizer = event.requestContext?.authorizer;
  const claims = (authorizer?.claims || {}) as Record<string, unknown>;

  if (Object.keys(claims).length > 0) {
    const groups = parseGroups(claims['cognito:groups'] || claims.groups);
    const platformRole = roleFromGroups(groups, claims);
    const userId = String(
      claims.sub || claims.username ||
      (event.requestContext.identity as { cognitoIdentityId?: string } | undefined)?.cognitoIdentityId || ''
    );
    const companyId = String(claims['custom:company_id'] || '').trim() || undefined;
    const companyRole = normalizeCompanyRole(claims['custom:company_role']);
    const tokenVersionValue = Number(claims['custom:token_version']);
    const rawPermissions = parseGroups(claims['custom:permissions']);
    const customPermissions = rawPermissions.filter((value): value is Permission =>
      PERMISSION_CATALOG.some((permission) => permission.code === value)
    );

    return userFromRole({
      userId,
      cognitoUsername: String(claims.username || claims['cognito:username'] || userId),
      email: String(claims.email || ''),
      platformRole,
      companyId,
      companyRole,
      accountStatus: normalizeAccountStatus(claims['custom:account_status']),
      tokenVersion: Number.isFinite(tokenVersionValue) ? tokenVersionValue : undefined,
      groups,
      fullName: String(claims.name || claims['custom:full_name'] || '') || undefined,
      permissions: customPermissions.length ? customPermissions : undefined
    });
  }

  const canUseMockAuth =
    (!process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.ALLOW_MOCK_AUTH === 'true') &&
    process.env.STAGE !== 'prod';
  if (!canUseMockAuth) return null;

  const headers = event.headers || {};
  const mockUserId = headers['x-mock-user-id'] || headers['X-Mock-User-Id'];
  if (!mockUserId) return null;
  const rawRole = headers['x-mock-platform-role'] || headers['X-Mock-Platform-Role'] ||
    headers['x-mock-role'] || headers['X-Mock-Role'] || 'candidate';
  const platformRole = normalizePlatformRole(rawRole) || 'candidate';
  const companyRole = normalizeCompanyRole(headers['x-mock-company-role'] || headers['X-Mock-Company-Role']);
  const mockPermissions = parseGroups(headers['x-mock-permissions'] || headers['X-Mock-Permissions'])
    .filter((value): value is Permission => PERMISSION_CATALOG.some((permission) => permission.code === value));

  return userFromRole({
    userId: mockUserId,
    email: headers['x-mock-user-email'] || headers['X-Mock-User-Email'] || `${mockUserId}@portal.local`,
    platformRole,
    companyRole,
    companyId: headers['x-mock-company-id'] || headers['X-Mock-Company-Id'],
    groups: [platformRole],
    fullName: `Mock User (${mockUserId})`,
    permissions: mockPermissions.length ? mockPermissions : undefined
  });
}

export function requireAuth(event: APIGatewayProxyEvent): AuthUser {
  const user = extractUserFromEvent(event);
  if (!user || !user.userId) {
    throw new AuthError('Yêu cầu xác thực tài khoản để truy cập tài nguyên này.', 401, 'UNAUTHORIZED');
  }
  if (user.accountStatus !== 'ACTIVE') {
    throw new AuthError('Tài khoản hiện không hoạt động.', 403, 'ACCOUNT_SUSPENDED');
  }
  return user;
}

export async function requireActiveAuth(
  event: APIGatewayProxyEvent,
  ddb: { send(command: unknown): Promise<Record<string, unknown>> },
  tableName: string
): Promise<AuthUser> {
  const user = requireAuth(event);
  const profileRes = await ddb.send(new GetCommand({
    TableName: tableName,
    Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' }
  }));
  const profile = profileRes.Item as Record<string, unknown> | undefined;
  if (!profile) return user;

  if (typeof profile.accountStatus === 'string' && profile.accountStatus !== 'ACTIVE') {
    throw new AuthError('Tài khoản hiện không hoạt động.', 403, 'ACCOUNT_SUSPENDED');
  }

  const liveTokenVersion = Number(profile.tokenVersion || 1);
  if (user.tokenVersion !== undefined && Number.isFinite(liveTokenVersion) && liveTokenVersion > user.tokenVersion) {
    throw new AuthError('Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.', 401, 'TOKEN_REVOKED');
  }

  const platformRole = normalizePlatformRole(profile.platformRole) || user.platformRole;
  const companyRole = Object.prototype.hasOwnProperty.call(profile, 'companyRole')
    ? normalizeCompanyRole(profile.companyRole)
    : user.companyRole;
  const companyId = Object.prototype.hasOwnProperty.call(profile, 'companyId')
    ? (typeof profile.companyId === 'string' && profile.companyId ? profile.companyId : undefined)
    : user.companyId;
  const accountStatus = typeof profile.accountStatus === 'string'
    ? normalizeAccountStatus(profile.accountStatus)
    : user.accountStatus;

  const [platformRoleRes, companyRoleRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: tableName, Key: { PK: 'RBAC#ROLE', SK: `ROLE#${platformRole}` } })),
    companyRole
      ? ddb.send(new GetCommand({ TableName: tableName, Key: { PK: 'RBAC#ROLE', SK: `ROLE#${companyRole}` } }))
      : Promise.resolve({ Item: undefined })
  ]);
  const knownPermissions = new Set(PERMISSION_CATALOG.map(({ code }) => code));
  const overrides: RolePermissionOverrides = {};
  const platformPermissions = (platformRoleRes.Item as Record<string, unknown> | undefined)?.permissions;
  const companyPermissions = (companyRoleRes.Item as Record<string, unknown> | undefined)?.permissions;
  if (Array.isArray(platformPermissions)) {
    overrides[platformRole] = platformPermissions.filter((code): code is Permission =>
      typeof code === 'string' && knownPermissions.has(code as Permission)
    );
  }
  if (companyRole && Array.isArray(companyPermissions)) {
    overrides[companyRole] = companyPermissions.filter((code): code is Permission =>
      typeof code === 'string' && knownPermissions.has(code as Permission)
    );
  }

  return {
    ...user,
    email: typeof profile.email === 'string' ? profile.email : user.email,
    fullName: typeof profile.fullName === 'string' ? profile.fullName : user.fullName,
    platformRole,
    companyRole,
    companyId,
    accountStatus,
    role: toCoarseRole(platformRole),
    permissions: resolveEffectivePermissions(platformRole, companyRole, overrides),
    tokenVersion: Number.isFinite(liveTokenVersion) ? liveTokenVersion : user.tokenVersion
  };
}

export function assertRole(user: AuthUser, allowedRoles: UserRole[]): void {
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError(
      `Vai trò '${user.role}' không có quyền truy cập endpoint này. Quyền yêu cầu: [${allowedRoles.join(', ')}]`,
      403,
      'FORBIDDEN'
    );
  }
}

/** Every permission in the list must be present. */
export function assertPermission(user: AuthUser, required: Permission | Permission[]): void {
  const permissions = Array.isArray(required) ? required : [required];
  if (!permissions.every((permission) => user.permissions.includes(permission))) {
    throw new AuthError('Tài khoản không có đủ quyền để thực hiện thao tác này.', 403, 'FORBIDDEN');
  }
}

/** Enforce tenant boundary and the requested company-scoped capability. */
export function assertCompanyPermission(user: AuthUser, targetCompanyId: string, permission: Permission): void {
  assertCompanyAccess(user, targetCompanyId);
  assertPermission(user, permission);
}

/** Enforce tenant isolation (Anti-IDOR) between recruiters. */
export function assertCompanyAccess(user: AuthUser, targetCompanyId: string): void {
  if (user.platformRole === 'super_admin') return;
  if (user.platformRole !== 'recruiter') {
    throw new AuthError('Chỉ thành viên doanh nghiệp hoặc quản trị viên cấp cao mới có quyền truy cập dữ liệu công ty.', 403, 'FORBIDDEN');
  }
  if (!user.companyId || user.companyId !== targetCompanyId) {
    throw new AuthError('Từ chối truy cập: Người dùng không thuộc doanh nghiệp được yêu cầu. Vi phạm cách ly dữ liệu Multi-Tenant (IDOR Guard).', 403, 'FORBIDDEN');
  }
}

/** Allow authorized company roles to manage job resources, with ownership for recruiter members. */
export function assertJobOwnership(user: AuthUser, job: Record<string, unknown>): void {
  if (user.platformRole === 'super_admin') return;
  if (user.platformRole !== 'recruiter') {
    throw new AuthError('Vai trò hiện tại không có quyền quản lý tin tuyển dụng.', 403, 'FORBIDDEN');
  }

  const companyId = typeof job.companyId === 'string' ? job.companyId : '';
  if (companyId) assertCompanyAccess(user, companyId);
  else if (user.companyRole !== 'company_owner' && user.companyRole !== 'hiring_manager') {
    throw new AuthError('Không thể xác minh quyền sở hữu tin tuyển dụng này.', 403, 'FORBIDDEN');
  }

  if (user.companyRole === 'company_owner' || user.companyRole === 'hiring_manager') return;
  const ownerId = typeof job.createdBy === 'string' ? job.createdBy : '';
  if (user.companyRole === 'recruiter_member' && ownerId && ownerId === user.userId) return;
  throw new AuthError('Bạn không có quyền quản lý tin tuyển dụng của thành viên khác.', 403, 'FORBIDDEN');
}

/** Restrict job reads by company membership and allow interviewers read-only access. */
export function assertJobReadAccess(user: AuthUser, job: Record<string, unknown>): void {
  if (user.platformRole === 'super_admin') return;
  if (user.platformRole !== 'recruiter') {
    throw new AuthError('Vai trò hiện tại không có quyền xem hồ sơ tuyển dụng.', 403, 'FORBIDDEN');
  }
  const companyId = typeof job.companyId === 'string' ? job.companyId : '';
  if (companyId) assertCompanyAccess(user, companyId);
  else if (user.companyRole !== 'company_owner' && user.companyRole !== 'hiring_manager') {
    throw new AuthError('Không thể xác minh quyền truy cập vào tin tuyển dụng này.', 403, 'FORBIDDEN');
  }
  if (user.companyRole === 'company_owner' || user.companyRole === 'hiring_manager' || user.companyRole === 'interviewer') return;
  if (user.companyRole === 'recruiter_member' && job.createdBy === user.userId) return;
  throw new AuthError('Bạn không có quyền xem tin tuyển dụng của thành viên khác.', 403, 'FORBIDDEN');
}

/** Enforce strict candidate ownership on CV and candidate-owned resources. */
export function assertCandidateOwnership(user: AuthUser, ownerUserId: string): void {
  if (user.platformRole === 'super_admin') return;
  if (user.platformRole !== 'candidate' || !user.userId || user.userId !== ownerUserId) {
    throw new AuthError('Bạn không có quyền truy cập hồ sơ CV của người dùng khác.', 403, 'FORBIDDEN');
  }
}

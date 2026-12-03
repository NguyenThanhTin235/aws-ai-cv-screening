import type { APIGatewayProxyEvent } from 'aws-lambda';

export type UserRole = 'candidate' | 'recruiter' | 'admin';

export interface AuthUser {
  userId: string;
  email: string;
  role: UserRole;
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

/**
 * Extract authenticated user from API Gateway Event (Cognito Authorizer claims or dev headers)
 */
export function extractUserFromEvent(event: APIGatewayProxyEvent): AuthUser | null {
  const authorizer = event.requestContext?.authorizer;
  const claims = authorizer?.claims;

  if (claims) {
    const rawGroups = claims['cognito:groups'] || claims['groups'] || '';
    const groups: string[] = Array.isArray(rawGroups)
      ? rawGroups
      : typeof rawGroups === 'string'
      ? rawGroups.split(',').map((g) => g.trim()).filter(Boolean)
      : [];

    let role: UserRole = 'candidate';
    if (groups.includes('admin') || claims['custom:role'] === 'admin') {
      role = 'admin';
    } else if (groups.includes('recruiter') || claims['custom:role'] === 'recruiter') {
      role = 'recruiter';
    }

    const userId =
      claims.sub ||
      claims.username ||
      (event.requestContext.identity as { cognitoIdentityId?: string })?.cognitoIdentityId ||
      '';
    const derivedCompanyId =
      claims['custom:company_id'] || (role === 'recruiter' && userId ? `comp_${userId}` : undefined);

    return {
      userId,
      email: claims.email || '',
      role,
      companyId: derivedCompanyId,
      groups,
      fullName: claims.name || claims['custom:full_name'] || undefined
    };
  }

  // Development / Local Testing fallback support via headers (blocked on deployed AWS Lambda unless explicitly allowed)
  const canUseMockAuth =
    (!process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.ALLOW_MOCK_AUTH === 'true') &&
    process.env.STAGE !== 'prod';
  const mockUserId = canUseMockAuth
    ? event.headers?.['x-mock-user-id'] || event.headers?.['X-Mock-User-Id']
    : undefined;
  if (mockUserId) {
    const mockRole = (event.headers?.['x-mock-role'] || event.headers?.['X-Mock-Role'] || 'candidate') as UserRole;
    const mockCompanyId = event.headers?.['x-mock-company-id'] || event.headers?.['X-Mock-Company-Id'];
    const mockEmail = event.headers?.['x-mock-email'] || event.headers?.['X-Mock-Email'] || `${mockUserId}@portal.local`;

    return {
      userId: mockUserId,
      email: mockEmail,
      role: mockRole,
      companyId: mockCompanyId,
      groups: [mockRole],
      fullName: `Mock User (${mockUserId})`
    };
  }

  return null;
}

/**
 * Require authenticated user or throw AuthError
 */
export function requireAuth(event: APIGatewayProxyEvent): AuthUser {
  const user = extractUserFromEvent(event);
  if (!user || !user.userId) {
    throw new AuthError('Yêu cầu xác thực tài khoản để truy cập tài nguyên này.', 401, 'UNAUTHORIZED');
  }
  return user;
}

/**
 * Enforce RBAC allowed roles
 */
export function assertRole(user: AuthUser, allowedRoles: UserRole[]): void {
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError(
      `Vai trò '${user.role}' không có quyền truy cập endpoint này. Quyền yêu cầu: [${allowedRoles.join(', ')}]`,
      403,
      'FORBIDDEN'
    );
  }
}

/**
 * Enforce Tenant Isolation (Anti-IDOR) between recruiters
 */
export function assertCompanyAccess(user: AuthUser, targetCompanyId: string): void {
  // Admin has global tenant access
  if (user.role === 'admin') {
    return;
  }

  if (user.role !== 'recruiter') {
    throw new AuthError('Chỉ nhà tuyển dụng hoặc quản trị viên mới có quyền thao tác dữ liệu công ty.', 403, 'FORBIDDEN');
  }

  if (!user.companyId || user.companyId !== targetCompanyId) {
    throw new AuthError(
      `Từ chối truy cập: Người dùng không thuộc doanh nghiệp '${targetCompanyId}'. Vi phạm cách ly dữ liệu Multi-Tenant (IDOR Guard).`,
      403,
      'FORBIDDEN'
    );
  }
}

/**
 * Enforce strict per-recruiter ownership on a Job record (prevents viewing/editing/deleting other recruiters' jobs)
 */
export function assertJobOwnership(user: AuthUser, job: Record<string, unknown>): void {
  if (user.role === 'admin') {
    return;
  }

  if (user.role !== 'recruiter') {
    throw new AuthError('Chỉ nhà tuyển dụng hoặc quản trị viên mới có quyền thao tác tin tuyển dụng.', 403, 'FORBIDDEN');
  }

  const ownerId = typeof job.createdBy === 'string' ? job.createdBy : '';
  if (ownerId) {
    if (ownerId !== user.userId) {
      throw new AuthError(
        'Từ chối truy cập: Bạn không có quyền xem, sửa, xóa hoặc cập nhật tin tuyển dụng của nhà tuyển dụng khác.',
        403,
        'FORBIDDEN'
      );
    }
    return;
  }

  // Fallback for legacy jobs created before createdBy was recorded
  assertCompanyAccess(user, String(job.companyId || ''));
}

/**
 * Enforce strict candidate ownership on CV / CV Version / Analysis / Optimization resources
 */
export function assertCandidateOwnership(user: AuthUser, ownerUserId: string): void {
  if (user.role === 'admin') {
    return;
  }

  if (user.role !== 'candidate' || !user.userId || user.userId !== ownerUserId) {
    throw new AuthError(
      'Bạn không có quyền truy cập hồ sơ CV của người dùng khác.',
      403,
      'FORBIDDEN'
    );
  }
}

export type PlatformRole = 'super_admin' | 'ops_admin' | 'moderator' | 'recruiter' | 'candidate';
export type CompanyRole = 'company_owner' | 'hiring_manager' | 'recruiter_member' | 'interviewer';
export type AccountStatus = 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'PENDING_DELETION' | 'ANONYMIZED';
export type PermissionScope = 'PLATFORM' | 'COMPANY';

export const PERMISSION_CATALOG = [
  { code: 'accounts:read', label: 'Xem tài khoản', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'accounts:create_admin', label: 'Tạo tài khoản quản trị', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'accounts:update_status', label: 'Khóa hoặc mở tài khoản', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'accounts:assign_role', label: 'Gán vai trò nền tảng', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'accounts:force_logout', label: 'Đăng xuất tài khoản trên mọi thiết bị', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'accounts:reset_password', label: 'Yêu cầu đặt lại mật khẩu', category: 'Quản lý tài khoản', scope: 'PLATFORM' },
  { code: 'roles:read', label: 'Xem ma trận vai trò', category: 'Phân quyền', scope: 'PLATFORM' },
  { code: 'roles:write', label: 'Cập nhật ma trận vai trò', category: 'Phân quyền', scope: 'PLATFORM' },
  { code: 'audit:read', label: 'Xem nhật ký kiểm toán', category: 'Kiểm toán', scope: 'PLATFORM' },
  { code: 'moderation:jobs', label: 'Kiểm duyệt tin tuyển dụng', category: 'Kiểm duyệt', scope: 'PLATFORM' },
  { code: 'moderation:companies', label: 'Kiểm duyệt doanh nghiệp', category: 'Kiểm duyệt', scope: 'PLATFORM' },
  { code: 'dsr:read', label: 'Xem yêu cầu dữ liệu cá nhân', category: 'Tuân thủ dữ liệu', scope: 'PLATFORM' },
  { code: 'dsr:approve', label: 'Phê duyệt yêu cầu dữ liệu cá nhân', category: 'Tuân thủ dữ liệu', scope: 'PLATFORM' },
  { code: 'ops:overview', label: 'Xem tổng quan vận hành', category: 'Vận hành', scope: 'PLATFORM' },
  { code: 'ops:dlq', label: 'Quản lý hàng đợi lỗi', category: 'Vận hành', scope: 'PLATFORM' },
  { code: 'ops:dlq_destructive', label: 'Xử lý hàng loạt và xóa sạch hàng đợi lỗi', category: 'Vận hành', scope: 'PLATFORM' },
  { code: 'monitoring:read', label: 'Xem giám sát hạ tầng và AI Pipeline', category: 'Giám sát hệ thống', scope: 'PLATFORM' },
  { code: 'monitoring:incidents_manage', label: 'Quản lý và xử lý sự cố vận hành', category: 'Giám sát hệ thống', scope: 'PLATFORM' },
  { code: 'monitoring:security_read', label: 'Xem sự kiện bảo mật AWS CloudTrail', category: 'Giám sát hệ thống', scope: 'PLATFORM' },
  { code: 'monitoring:finops_read', label: 'Xem chi phí và ngân sách AWS FinOps', category: 'Giám sát hệ thống', scope: 'PLATFORM' },
  { code: 'system:site_config', label: 'Cấu hình website', category: 'Cấu hình hệ thống', scope: 'PLATFORM' },
  { code: 'cms:manage', label: 'Quản lý nội dung website', category: 'Nội dung', scope: 'PLATFORM' },
  { code: 'company:read', label: 'Xem hồ sơ doanh nghiệp', category: 'Doanh nghiệp', scope: 'COMPANY' },
  { code: 'company:update_profile', label: 'Cập nhật hồ sơ doanh nghiệp', category: 'Doanh nghiệp', scope: 'COMPANY' },
  { code: 'company_members:read', label: 'Xem thành viên doanh nghiệp', category: 'Đội ngũ tuyển dụng', scope: 'COMPANY' },
  { code: 'company_members:manage', label: 'Quản lý thành viên doanh nghiệp', category: 'Đội ngũ tuyển dụng', scope: 'COMPANY' },
  { code: 'jobs:create', label: 'Tạo tin tuyển dụng', category: 'Tuyển dụng', scope: 'COMPANY' },
  { code: 'jobs:manage_own', label: 'Quản lý tin do mình tạo', category: 'Tuyển dụng', scope: 'COMPANY' },
  { code: 'jobs:manage_company', label: 'Quản lý tin của doanh nghiệp', category: 'Tuyển dụng', scope: 'COMPANY' },
  { code: 'applications:read', label: 'Xem hồ sơ ứng tuyển', category: 'Ứng viên', scope: 'COMPANY' },
  { code: 'applications:decide', label: 'Cập nhật quyết định tuyển dụng', category: 'Ứng viên', scope: 'COMPANY' },
  { code: 'applications:review', label: 'Đánh giá hồ sơ ứng tuyển', category: 'Ứng viên', scope: 'COMPANY' },
  { code: 'applications:rescore', label: 'Chạy lại phân tích hồ sơ', category: 'Ứng viên', scope: 'COMPANY' },
  { code: 'talent_pool:manage', label: 'Quản lý kho ứng viên', category: 'Kho ứng viên', scope: 'COMPANY' },
  { code: 'candidate:cv_vault', label: 'Quản lý kho CV cá nhân', category: 'Tài khoản ứng viên', scope: 'PLATFORM' },
  { code: 'candidate:apply', label: 'Ứng tuyển công việc', category: 'Tài khoản ứng viên', scope: 'PLATFORM' },
  { code: 'candidate:privacy', label: 'Quản lý quyền riêng tư cá nhân', category: 'Tài khoản ứng viên', scope: 'PLATFORM' }
] as const satisfies ReadonlyArray<{ code: string; label: string; category: string; scope: PermissionScope }>;

export type Permission = (typeof PERMISSION_CATALOG)[number]['code'];
export type RoleCode = PlatformRole | CompanyRole;
export type RolePermissionOverrides = Partial<Record<RoleCode, Permission[]>>;

export const DEFAULT_ROLE_PERMISSIONS: Readonly<Record<RoleCode, readonly Permission[]>> = {
  super_admin: PERMISSION_CATALOG.map(({ code }) => code),
  ops_admin: [
    'accounts:read', 'accounts:force_logout', 'roles:read', 'ops:overview', 'ops:dlq', 'ops:dlq_destructive',
    'monitoring:read', 'monitoring:incidents_manage', 'monitoring:finops_read', 'audit:read', 'system:site_config'
  ],
  moderator: [
    'accounts:read', 'accounts:update_status', 'moderation:jobs', 'moderation:companies',
    'dsr:read', 'dsr:approve', 'ops:overview', 'cms:manage'
  ],
  recruiter: [],
  candidate: ['candidate:cv_vault', 'candidate:apply', 'candidate:privacy'],
  company_owner: [
    'company:read', 'company:update_profile', 'company_members:read', 'company_members:manage',
    'jobs:create', 'jobs:manage_own', 'jobs:manage_company', 'applications:read',
    'applications:decide', 'applications:review', 'applications:rescore', 'talent_pool:manage'
  ],
  hiring_manager: [
    'company:read', 'company_members:read', 'jobs:create', 'jobs:manage_company',
    'applications:read', 'applications:decide', 'applications:review', 'applications:rescore', 'talent_pool:manage'
  ],
  recruiter_member: [
    'company:read', 'jobs:create', 'jobs:manage_own', 'applications:read', 'applications:decide', 'applications:review', 'talent_pool:manage'
  ],
  interviewer: ['company:read', 'applications:read', 'applications:review']
};

export function resolveEffectivePermissions(
  platformRole: PlatformRole,
  companyRole?: CompanyRole,
  customRolePermissions?: RolePermissionOverrides
): Permission[] {
  const platformPermissions = customRolePermissions?.[platformRole] ?? DEFAULT_ROLE_PERMISSIONS[platformRole];
  const companyPermissions = companyRole
    ? customRolePermissions?.[companyRole] ?? DEFAULT_ROLE_PERMISSIONS[companyRole]
    : [];
  return [...new Set<Permission>([...platformPermissions, ...companyPermissions])];
}

export function toCoarseRole(platformRole: PlatformRole): 'admin' | 'recruiter' | 'candidate' {
  if (platformRole === 'super_admin' || platformRole === 'ops_admin' || platformRole === 'moderator') return 'admin';
  return platformRole;
}

export function isAdminPlatformRole(platformRole: PlatformRole): boolean {
  return platformRole === 'super_admin' || platformRole === 'ops_admin' || platformRole === 'moderator';
}

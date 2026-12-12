import type { CompanyRole, Permission, PlatformRole } from '../types';

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  super_admin: 'Quản trị viên cấp cao',
  ops_admin: 'Quản trị vận hành',
  moderator: 'Điều phối nội dung',
  recruiter: 'Nhà tuyển dụng',
  candidate: 'Ứng viên'
};

export const COMPANY_ROLE_LABELS: Record<CompanyRole, string> = {
  company_owner: 'Chủ sở hữu',
  hiring_manager: 'Quản lý tuyển dụng',
  recruiter_member: 'Chuyên viên tuyển dụng',
  interviewer: 'Người phỏng vấn'
};

export function hasPermission(permissions: readonly Permission[] | undefined, permission: Permission): boolean {
  return !!permissions?.includes(permission);
}

export function hasAnyPermission(permissions: readonly Permission[] | undefined, required: readonly Permission[]): boolean {
  return required.some((permission) => hasPermission(permissions, permission));
}

/**
 * Shared Vietnamese display label formatters for domain enums and statuses.
 */

export function formatJobStatus(status?: string): string {
  const s = (status || 'OPEN').trim().toUpperCase();
  if (s === 'OPEN') return 'Đang mở';
  if (s === 'CLOSED') return 'Đã đóng';
  if (s === 'DRAFT') return 'Bản nháp';
  return status || 'Đang mở';
}

export function formatModerationStatus(status?: string): string {
  const s = (status || 'APPROVED').trim().toUpperCase();
  if (s === 'APPROVED') return 'Đã duyệt';
  if (s === 'SUSPENDED') return 'Tạm khóa';
  if (s === 'HIDDEN') return 'Đã ẩn';
  if (s === 'REJECTED') return 'Từ chối';
  if (s === 'PENDING') return 'Chờ duyệt';
  return status || 'Đã duyệt';
}

export function formatMatchLevel(level?: string): string {
  const s = (level || 'PENDING').trim().toUpperCase();
  if (s === 'STRONG_MATCH') return 'Rất phù hợp';
  if (s === 'GOOD_MATCH') return 'Phù hợp tốt';
  if (s === 'POTENTIAL_MATCH') return 'Tiềm năng';
  if (s === 'PARTIAL_MATCH') return 'Phù hợp một phần';
  if (s === 'WEAK_MATCH' || s === 'LOW_MATCH') return 'Ít phù hợp';
  if (s === 'NO_MATCH' || s === 'NOT_MATCH') return 'Chưa phù hợp';
  if (s === 'PENDING') return 'Đang chờ đánh giá';
  return level || 'Đang chờ đánh giá';
}

export function formatApplicationStatus(status?: string): string {
  const s = (status || 'SUBMITTED').trim().toUpperCase();
  if (s === 'SUBMITTED' || s === 'PENDING_SCAN' || s === 'RECEIVED') return 'Tiếp nhận';
  if (s === 'VIEWED') return 'Đã xem';
  if (s === 'IN_REVIEW' || s === 'REVIEWING' || s === 'CONSIDERING') return 'Đang xem xét';
  if (s === 'SHORTLISTED' || s === 'APPROVED' || s === 'ACCEPTED') return 'Duyệt hồ sơ';
  if (s === 'INTERVIEWING' || s === 'INVITED') return 'Mời phỏng vấn';
  if (s === 'OFFERED') return 'Đề nghị nhận việc';
  if (s === 'HIRED') return 'Đã tuyển';
  if (s === 'REJECTED' || s === 'FAILED') return 'Chưa phù hợp';
  if (s === 'WITHDRAWN') return 'Đã rút đơn';
  return status || 'Tiếp nhận';
}

export function formatAiStatus(status?: string): string {
  const s = (status || 'PENDING').trim().toUpperCase();
  if (s === 'COMPLETED') return 'Đã chấm điểm AI';
  if (s === 'NEEDS_MANUAL_REVIEW') return 'Cần chấm thủ công';
  if (s === 'FAILED') return 'Lỗi xử lý';
  if (s === 'PROCESSING' || s === 'IN_PROGRESS') return 'Đang phân tích AI';
  if (s === 'PENDING') return 'Chờ xử lý';
  return status || 'Chờ xử lý';
}

export function formatJobLevel(level?: string): string {
  const s = (level || '').trim().toUpperCase();
  if (s === 'INTERN') return 'Thực tập sinh';
  if (s === 'FRESHER') return 'Mới tốt nghiệp';
  if (s === 'JUNIOR') return 'Sơ cấp (Junior)';
  if (s === 'MIDDLE') return 'Trung cấp (Middle)';
  if (s === 'SENIOR') return 'Cao cấp (Senior)';
  if (s === 'LEAD' || s === 'LEAD_ARCHITECT' || s === 'ARCHITECT') return 'Trưởng nhóm / Kiến trúc sư';
  if (s === 'MANAGER') return 'Quản lý';
  return level || 'Chưa cập nhật';
}

export function formatWorkplaceType(workplace?: string): string {
  const s = (workplace || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (s === 'ONSITE' || s === 'ON_SITE') return 'Tại văn phòng';
  if (s === 'HYBRID') return 'Linh hoạt (Hybrid)';
  if (s === 'REMOTE' || s === 'WORK_FROM_HOME') return 'Làm việc từ xa';
  return workplace || 'Linh hoạt';
}

export function formatDsrStatus(status?: string): string {
  const s = (status || 'PENDING_APPROVAL').trim().toUpperCase();
  if (s === 'PENDING_APPROVAL') return 'Chờ phê duyệt';
  if (s === 'APPROVED') return 'Đã phê duyệt';
  if (s === 'COMPLETED') return 'Đã hoàn tất';
  if (s === 'REJECTED') return 'Đã từ chối';
  return status || 'Chờ phê duyệt';
}

export function formatRoleLabel(role?: string): string {
  const s = (role || '').trim().toLowerCase();
  if (s === 'candidate') return 'Ứng viên';
  if (s === 'recruiter') return 'Nhà tuyển dụng';
  if (s === 'admin') return 'Quản trị viên';
  if (s === 'system') return 'Hệ thống AI';
  if (s === 'super_admin') return 'Quản trị cấp cao';
  if (s === 'ops_admin') return 'Quản trị vận hành';
  if (s === 'moderator') return 'Kiểm duyệt viên';
  if (s === 'company_owner') return 'Chủ sở hữu doanh nghiệp';
  if (s === 'hiring_manager') return 'Quản lý tuyển dụng';
  if (s === 'recruiter_member') return 'Thành viên tuyển dụng';
  if (s === 'interviewer') return 'Người phỏng vấn';
  return role || 'Hệ thống';
}

export function formatReviewDecision(decision?: string): string {
  const s = (decision || '').trim().toUpperCase();
  if (s === 'SHORTLIST' || s === 'SHORTLISTED' || s === 'APPROVE') return 'Đưa vào danh sách ngắn';
  if (s === 'CONSIDER' || s === 'HOLD') return 'Cân nhắc thêm';
  if (s === 'REJECT' || s === 'REJECTED') return 'Không phù hợp';
  return decision || 'Đã đánh giá';
}

export function formatAuditAction(action?: string): string {
  const s = (action || '').trim().toUpperCase();
  if (s === 'AI_SCREENING_COMPLETED' || s === 'AI_SCORING_COMPLETED') return 'Hệ thống AI hoàn tất chấm điểm';
  if (s === 'PRESIGNED_GET_ISSUED') return 'Cấp quyền xem tệp CV gốc';
  if (s === 'HR_REVIEW_SUBMITTED' || s === 'MANUAL_REVIEW_SUBMITTED') return 'Nhà tuyển dụng lưu đánh giá';
  if (s === 'MANUAL_REVIEW_SCORED') return 'Nhà tuyển dụng chấm điểm thủ công';
  if (s === 'STATUS_UPDATED') return 'Cập nhật trạng thái hồ sơ';
  if (s === 'TALENT_POOL_INVITE_SENT' || s === 'TALENT_POOL_INVITED') return 'Gửi lời mời từ Kho tài năng';
  if (s === 'AI_RESCORE_REQUESTED') return 'Yêu cầu AI chấm điểm lại';
  if (s === 'DSR_ANONYMIZED') return 'Ẩn danh hóa dữ liệu theo yêu cầu DSR';
  if (s === 'ADMIN_ACCOUNT_CREATED') return 'Tạo tài khoản quản trị';
  if (s === 'ACCOUNT_SUSPENDED') return 'Khóa tài khoản';
  if (s === 'ACCOUNT_REACTIVATED') return 'Mở khóa tài khoản';
  if (s === 'PLATFORM_ROLE_CHANGED') return 'Thay đổi vai trò nền tảng';
  if (s === 'ACCOUNT_FORCE_LOGOUT') return 'Đăng xuất tài khoản trên mọi thiết bị';
  if (s === 'ACCOUNT_PASSWORD_RESET_REQUESTED') return 'Yêu cầu đặt lại mật khẩu';
  if (s === 'ROLE_PERMISSIONS_CHANGED') return 'Cập nhật ma trận quyền vai trò';
  if (s === 'COMPANY_INVITATION_SENT' || s === 'COMPANY_INVITED') return 'Gửi lời mời tham gia doanh nghiệp';
  if (s === 'COMPANY_INVITATION_ACCEPTED') return 'Chấp nhận lời mời doanh nghiệp';
  if (s === 'COMPANY_MEMBER_ROLE_CHANGED') return 'Thay đổi vai trò thành viên doanh nghiệp';
  if (s === 'COMPANY_MEMBER_REMOVED') return 'Gỡ thành viên khỏi doanh nghiệp';
  if (s === 'DLQ_REDRIVE_ALL') return 'Đẩy lại toàn bộ thông điệp DLQ';
  if (s === 'DLQ_REDRIVE_SINGLE') return 'Đẩy lại thông điệp DLQ';
  if (s === 'DLQ_PURGE') return 'Xóa toàn bộ hàng đợi DLQ';
  if (s === 'DLQ_DELETE') return 'Xóa thông điệp DLQ';
  if (s === 'INCIDENT_ACKNOWLEDGED') return 'Xác nhận tiếp nhận sự cố';
  if (s === 'INCIDENT_RESOLVED') return 'Đánh dấu đã xử lý sự cố';
  if (s === 'INCIDENT_OPEN') return 'Mở sự cố mới';
  return action || 'Thao tác hệ thống';
}

export function formatAlarmState(state?: string): string {
  const s = (state || '').trim().toUpperCase();
  if (s === 'OK') return 'Bình thường';
  if (s === 'ALARM') return 'Đang cảnh báo';
  if (s === 'INSUFFICIENT_DATA') return 'Chưa đủ dữ liệu';
  return state || 'Không xác định';
}

export function formatAlarmName(name?: string): string {
  const raw = (name || '').trim();
  if (!raw) return 'Cảnh báo hệ thống';
  if (raw.includes('dlq-not-empty')) return 'Hàng đợi lỗi (DLQ) có thông điệp tồn đọng';
  if (raw.includes('notification-dlq')) return 'Hàng đợi thông báo lỗi có thông điệp tồn đọng';
  if (raw.includes('sfn-executions-failed')) return 'Quy trình chấm điểm AI (Step Functions) gặp lỗi';
  if (raw.includes('api-5xx-spike')) return 'Tỷ lệ lỗi máy chủ API (5xx) tăng cao';
  if (raw.includes('lambda-errors')) return 'Lambda phát sinh lỗi';
  return raw;
}

export function formatExecutionStatus(status?: string): string {
  const s = (status || '').trim().toUpperCase();
  if (s === 'SUCCEEDED') return 'Thành công';
  if (s === 'FAILED') return 'Thất bại';
  if (s === 'RUNNING') return 'Đang chạy';
  if (s === 'TIMED_OUT') return 'Hết thời gian';
  if (s === 'ABORTED') return 'Đã hủy';
  if (s === 'PENDING_REDRIVE') return 'Chờ chạy lại';
  return status || 'Không xác định';
}

export function formatSeverity(severity?: string): string {
  const s = (severity || '').trim().toUpperCase();
  if (s === 'CRITICAL') return 'Nghiêm trọng';
  if (s === 'HIGH') return 'Cao';
  if (s === 'WARNING' || s === 'MEDIUM') return 'Cảnh báo';
  if (s === 'LOW') return 'Thấp';
  if (s === 'INFO') return 'Thông tin';
  if (s === 'SUCCESS') return 'Thành công';
  return severity || 'Cảnh báo';
}

export function formatIncidentStatus(status?: string): string {
  const s = (status || '').trim().toUpperCase();
  if (s === 'OPEN') return 'Đang mở';
  if (s === 'ACKNOWLEDGED') return 'Đã tiếp nhận';
  if (s === 'RESOLVED') return 'Đã xử lý';
  if (s === 'CLOSED') return 'Đã đóng';
  return status || 'Đang mở';
}

export function formatAccountStatus(status?: string | null): string {
  const s = (status || '').trim().toUpperCase();
  if (!s || s === 'ACTIVE') return 'Đang hoạt động';
  if (s === 'SUSPENDED') return 'Đã khóa';
  if (s === 'DISABLED') return 'Đã vô hiệu hóa';
  if (s === 'LOCKED') return 'Tạm khóa';
  if (s === 'PENDING' || s === 'UNCONFIRMED') return 'Chờ xác nhận';
  if (s === 'ANONYMIZED') return 'Đã ẩn danh';
  return status || 'Đang hoạt động';
}

export function formatMonitoringRange(range?: string): string {
  const s = (range || '').trim().toLowerCase();
  if (s === '1h') return '1 giờ';
  if (s === '6h') return '6 giờ';
  if (s === '24h') return '24 giờ';
  if (s === '7d') return '7 ngày';
  if (s === '30d') return '30 ngày';
  return range || '24 giờ';
}

export function formatMetricStatusCode(code?: string): string {
  const s = (code || '').trim().toUpperCase().replace(/[_\s-]+/g, '');
  if (s === 'COMPLETE') return 'Dữ liệu đầy đủ';
  if (s === 'PARTIALDATA') return 'Dữ liệu một phần';
  if (s === 'INTERNALERROR') return 'Lỗi nội bộ';
  if (s === 'FORBIDDEN') return 'Không có quyền';
  return 'Chỉ số CloudWatch';
}

export function formatAlarmHistoryType(type?: string): string {
  const s = (type || '').trim().toUpperCase().replace(/[_\s-]+/g, '');
  if (s === 'STATEUPDATE') return 'Cập nhật trạng thái';
  if (s === 'CONFIGURATIONUPDATE') return 'Cập nhật cấu hình';
  if (s === 'ACTION') return 'Thực thi hành động';
  return type || 'Thay đổi trạng thái';
}

export function formatStepEventType(type?: string): string {
  const s = (type || '').trim().toUpperCase().replace(/[_\s-]+/g, '');
  const labels: Record<string, string> = {
    EXECUTIONSTARTED: 'Bắt đầu quy trình',
    EXECUTIONSUCCEEDED: 'Quy trình hoàn tất thành công',
    EXECUTIONFAILED: 'Quy trình thất bại',
    EXECUTIONABORTED: 'Quy trình đã hủy',
    EXECUTIONTIMEDOUT: 'Quy trình hết thời gian',
    TASKSTATEENTERED: 'Bắt đầu bước xử lý',
    TASKSTATEEXITED: 'Hoàn tất bước xử lý',
    TASKSCHEDULED: 'Đã lên lịch bước xử lý',
    TASKSTARTED: 'Bắt đầu bước xử lý',
    TASKSUCCEEDED: 'Bước xử lý thành công',
    TASKFAILED: 'Bước xử lý thất bại',
    TASKTIMEDOUT: 'Bước xử lý hết thời gian',
    LAMBDAFUNCTIONSCHEDULED: 'Đã lên lịch hàm Lambda',
    LAMBDAFUNCTIONSTARTED: 'Bắt đầu hàm Lambda',
    LAMBDAFUNCTIONSUCCEEDED: 'Hàm Lambda chạy thành công',
    LAMBDAFUNCTIONFAILED: 'Hàm Lambda chạy thất bại',
    LAMBDAFUNCTIONTIMEDOUT: 'Hàm Lambda hết thời gian',
    CHOICESTATEENTERED: 'Bắt đầu bước lựa chọn nhánh',
    CHOICESTATEEXITED: 'Hoàn tất bước lựa chọn nhánh',
    PASSSTATEENTERED: 'Bắt đầu bước chuyển tiếp',
    PASSSTATEEXITED: 'Hoàn tất bước chuyển tiếp',
    FAILSTATEENTERED: 'Bắt đầu bước báo lỗi',
    SUCCEEDSTATEENTERED: 'Bắt đầu bước kết thúc thành công'
  };
  return labels[s] || type || 'Sự kiện';
}

export function formatCvVersionType(versionType?: string): string {
  const s = (versionType || 'ORIGINAL').trim().toUpperCase();
  if (s === 'ORIGINAL') return 'Bản gốc';
  if (s === 'GENERAL_IMPROVED') return 'Cải thiện tổng thể';
  if (s === 'JOB_OPTIMIZED') return 'Tối ưu theo việc làm';
  if (s === 'RESTORED') return 'Bản khôi phục';
  return versionType || 'Bản gốc';
}

export function formatCvSection(section?: string): string {
  const s = (section || '').trim().toUpperCase();
  if (s === 'SUMMARY') return 'Tóm tắt chuyên môn';
  if (s === 'WORK_EXPERIENCE') return 'Kinh nghiệm làm việc';
  if (s === 'PROJECTS') return 'Dự án tiêu biểu';
  if (s === 'SKILLS') return 'Kỹ năng';
  if (s === 'EDUCATION') return 'Học vấn';
  if (s === 'CERTIFICATIONS') return 'Chứng chỉ';
  if (s === 'HEADER') return 'Thông tin đầu trang';
  return section || 'Nội dung CV';
}

export function formatConsentStatus(status?: string): string {
  const s = (status || '').trim().toUpperCase();
  if (s === 'GRANTED') return 'Đã đồng ý';
  if (s === 'REVOKED') return 'Đã thu hồi';
  if (s === 'WITHDRAWN') return 'Đã rút lại';
  if (s === 'ACTIVE') return 'Đang hiệu lực';
  return status || 'Đã cập nhật';
}

export function formatConsentPurpose(purpose?: string): string {
  const s = (purpose || '').trim().toUpperCase();
  if (s === 'AI_SCREENING') return 'Sàng lọc và đánh giá CV bằng AI';
  if (s === 'ACCOUNT_REGISTRATION') return 'Đăng ký tài khoản';
  if (s === 'DATA_PROCESSING') return 'Xử lý dữ liệu cá nhân';
  if (s === 'MARKETING') return 'Nhận thông báo tuyển dụng';
  return purpose || 'Xử lý dữ liệu';
}

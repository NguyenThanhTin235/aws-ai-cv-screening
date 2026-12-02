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
  if (raw.includes('sfn-executions-failed')) return 'Quy trình chấm điểm AI (Step Functions) gặp lỗi';
  if (raw.includes('api-5xx-spike')) return 'Tỷ lệ lỗi máy chủ API (5xx) tăng cao';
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

import { randomUUID } from 'node:crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';

export interface OpsAuditEntry {
  actorId: string;
  actorEmail?: string;
  actorRole: string;
  action: string;
  target: string;
  reason: string;
  result: string;
  details?: Record<string, unknown>;
  timestamp?: string;
}

export async function writeOpsAuditLog(
  ddb: { send(command: unknown): Promise<unknown> },
  tableName: string,
  entry: OpsAuditEntry
): Promise<Record<string, unknown>> {
  if (!entry.actorId || !entry.action || !entry.target || !entry.reason.trim()) {
    throw new Error('Ops audit requires actor, action, target, and reason.');
  }
  const timestamp = entry.timestamp || new Date().toISOString();
  const auditId = randomUUID();
  const item = {
    PK: 'AUDIT#OPS',
    SK: `${timestamp}#${auditId}`,
    GSI1PK: `OPS_ACTION#${entry.action}`,
    GSI1SK: `AUDIT#${timestamp}`,
    GSI2PK: `ACTOR#${entry.actorId}`,
    GSI2SK: `AUDIT#${timestamp}`,
    entityType: 'OPS_AUDIT',
    auditId,
    ...entry,
    reason: entry.reason.trim(),
    timestamp
  };
  await ddb.send(new PutCommand({
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
  }));
  return item;
}

export const ALARM_RUNBOOKS: Record<string, {
  title: string;
  severity: 'CRITICAL' | 'WARNING';
  probableCauses: string[];
  remediationSteps: string[];
  drillDownPath: string;
}> = {
  'dlq-not-empty': {
    title: 'Hàng đợi CV lỗi có thông điệp tồn đọng', severity: 'CRITICAL',
    probableCauses: ['Lỗi đọc PDF hoặc OCR', 'Bedrock bị giới hạn lưu lượng', 'Lỗi dữ liệu đầu vào'],
    remediationSteps: ['Mở chi tiết thông điệp DLQ', 'Kiểm tra nguyên nhân và trạng thái hồ sơ', 'Chỉ redrive sau khi xác định đã khắc phục nguyên nhân'],
    drillDownPath: '/admin/monitoring/dlq'
  },
  'notification-dlq': {
    title: 'Hàng đợi thông báo lỗi có thông điệp tồn đọng', severity: 'WARNING',
    probableCauses: ['Lỗi gửi email', 'WebSocket không khả dụng', 'Payload thông báo không hợp lệ'],
    remediationSteps: ['Kiểm tra lỗi dispatcher và log sự kiện', 'Xác nhận cấu hình SES hoặc WebSocket', 'Thử redrive sau khi xử lý'],
    drillDownPath: '/admin/monitoring/dlq?queue=notification'
  },
  'api-5xx-spike': {
    title: 'Lỗi máy chủ API tăng cao', severity: 'CRITICAL',
    probableCauses: ['Lỗi Lambda tích hợp', 'Dịch vụ phụ thuộc không khả dụng', 'Tăng đột biến lưu lượng'],
    remediationSteps: ['Kiểm tra log Lambda tương ứng', 'Đối chiếu lỗi dịch vụ phụ thuộc', 'Theo dõi tỷ lệ 5XX và độ trễ sau khắc phục'],
    drillDownPath: '/admin/monitoring/infrastructure?tab=apigateway'
  },
  'sfn-executions-failed': {
    title: 'AI Pipeline có lượt chạy thất bại', severity: 'CRITICAL',
    probableCauses: ['Lỗi Textract hoặc Bedrock', 'Lambda pipeline timeout', 'Dữ liệu hồ sơ không hợp lệ'],
    remediationSteps: ['Mở execution thất bại', 'Kiểm tra state lỗi và log Lambda', 'Xác minh trạng thái hồ sơ trước khi chạy lại'],
    drillDownPath: '/admin/monitoring/ai-pipeline'
  },
  'lambda-errors': {
    title: 'Lambda phát sinh lỗi', severity: 'WARNING',
    probableCauses: ['Ngoại lệ ứng dụng', 'Timeout', 'Lỗi quyền truy cập hoặc dịch vụ phụ thuộc'],
    remediationSteps: ['Xác định hàm có lỗi cao nhất', 'Đối chiếu CloudWatch Logs theo requestId', 'Theo dõi tỷ lệ lỗi sau khi xử lý'],
    drillDownPath: '/admin/monitoring/infrastructure?tab=lambda'
  }
};

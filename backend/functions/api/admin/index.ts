import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  SQSClient,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  DeleteMessageCommand,
  StartMessageMoveTaskCommand,
  PurgeQueueCommand
} from '@aws-sdk/client-sqs';
import { SFNClient, ListExecutionsCommand } from '@aws-sdk/client-sfn';
import { CloudWatchClient, DescribeAlarmsCommand } from '@aws-sdk/client-cloudwatch';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import {
  GetCommand,
  PutCommand,
  DeleteCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse, setRequestOriginFromEvent } from '../../../shared/response.js';
import { requireActiveAuth, assertPermission, AuthError } from '../../../shared/tenant-guard.js';
import type { Permission } from '../../../shared/rbac/permissions.js';
import { logInfo } from '../../../shared/logger.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';
import { withMonitoringCache } from '../../../shared/monitoring/cache.js';
import { writeOpsAuditLog } from '../../../shared/monitoring/ops-audit.js';

const region = process.env.AWS_REGION || 'us-east-1';
const CV_QUEUE_URL = process.env.CV_QUEUE_URL || '';
const CV_QUEUE_ARN = process.env.CV_QUEUE_ARN || '';
const CV_DLQ_URL = process.env.CV_DLQ_URL || '';
const CV_DLQ_ARN = process.env.CV_DLQ_ARN || '';
const NOTIFICATION_QUEUE_URL = process.env.NOTIFICATION_QUEUE_URL || '';
const NOTIFICATION_QUEUE_ARN = process.env.NOTIFICATION_QUEUE_ARN || '';
const NOTIFICATION_DLQ_URL = process.env.NOTIFICATION_DLQ_URL || '';
const NOTIFICATION_DLQ_ARN = process.env.NOTIFICATION_DLQ_ARN || '';
const NOTIFICATION_DLQ_NAME = process.env.NOTIFICATION_DLQ_NAME || '';
const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN || '';
const DSR_ANONYMIZE_FUNCTION_NAME = process.env.DSR_ANONYMIZE_FUNCTION_NAME || '';
const PROJECT_NAME = process.env.PROJECT_NAME || 'cv-portal';
const STAGE = process.env.STAGE || 'dev';

const defaultSqs = new SQSClient({ region });
const defaultSfn = new SFNClient({ region });
const defaultCw = new CloudWatchClient({ region });
const defaultLambda = new LambdaClient({ region });

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_FONTS = ['Plus Jakarta Sans', 'Be Vietnam Pro', 'Inter', 'Roboto', 'System UI'] as const;

const DEFAULT_SITE_CONFIG = {
  theme: {
    primaryColor: '#095744',
    accentColor: '#1b6e66',
    surfaceColor: '#f8fafc',
    fontFamily: 'Plus Jakarta Sans',
    baseFontSize: 16,
    headingScale: 1.0
  },
  maintenance: {
    enabled: false,
    title: 'Hệ thống đang bảo trì định kỳ',
    message: 'Chúng tôi đang nâng cấp hệ thống để phục vụ tốt hơn. Vui lòng quay lại sau.',
    expectedEndAt: '',
    contactEmail: 'support@cloudjob.vn'
  }
};

const DEFAULT_CONTACT_PAGE = {
  pageKey: 'CONTACT',
  title: 'Liên hệ CloudJob',
  subtitle: 'Đội ngũ hỗ trợ ứng viên và doanh nghiệp tuyển dụng',
  companyName: 'Nền tảng Tuyển dụng CloudJob',
  email: 'support@cloudjob.vn',
  hotline: '1900 6868',
  address: 'Tầng 12, Tòa nhà Công nghệ, Quận 1, TP. Hồ Chí Minh',
  workingHours: 'Thứ 2 - Thứ 6: 08:30 - 17:30',
  responseSla: '24h',
  note: 'Đối với yêu cầu doanh nghiệp hoặc hợp tác tích hợp, vui lòng gửi email kèm thông tin công ty.'
};

function slugifyVietnamese(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function isArticlePubliclyVisible(article: Record<string, unknown>, nowMs = Date.now()): boolean {
  if (article.status === 'PUBLISHED') return true;
  if (article.status === 'SCHEDULED' && typeof article.publishAt === 'string' && article.publishAt.trim()) {
    const publishTime = Date.parse(article.publishAt);
    return !Number.isNaN(publishTime) && publishTime <= nowMs;
  }
  return false;
}

function normalizeArticle(article: Record<string, unknown>) {
  return {
    ...article,
    viewCount: Number(article.viewCount || 0)
  };
}

function mergeSiteConfig(item?: Record<string, unknown>) {
  const rawTheme = (item?.theme as Record<string, unknown>) || {};
  const rawMaint = (item?.maintenance as Record<string, unknown>) || {};
  return {
    theme: {
      primaryColor:
        typeof rawTheme.primaryColor === 'string' && HEX_COLOR_RE.test(rawTheme.primaryColor)
          ? rawTheme.primaryColor
          : DEFAULT_SITE_CONFIG.theme.primaryColor,
      accentColor:
        typeof rawTheme.accentColor === 'string' && HEX_COLOR_RE.test(rawTheme.accentColor)
          ? rawTheme.accentColor
          : DEFAULT_SITE_CONFIG.theme.accentColor,
      surfaceColor:
        typeof rawTheme.surfaceColor === 'string' && HEX_COLOR_RE.test(rawTheme.surfaceColor)
          ? rawTheme.surfaceColor
          : DEFAULT_SITE_CONFIG.theme.surfaceColor,
      fontFamily:
        typeof rawTheme.fontFamily === 'string' && (ALLOWED_FONTS as readonly string[]).includes(rawTheme.fontFamily)
          ? rawTheme.fontFamily
          : DEFAULT_SITE_CONFIG.theme.fontFamily,
      baseFontSize:
        typeof rawTheme.baseFontSize === 'number' && rawTheme.baseFontSize >= 14 && rawTheme.baseFontSize <= 18
          ? rawTheme.baseFontSize
          : DEFAULT_SITE_CONFIG.theme.baseFontSize,
      headingScale:
        typeof rawTheme.headingScale === 'number' && rawTheme.headingScale >= 0.9 && rawTheme.headingScale <= 1.15
          ? rawTheme.headingScale
          : DEFAULT_SITE_CONFIG.theme.headingScale
    },
    maintenance: {
      enabled: Boolean(rawMaint.enabled),
      title: typeof rawMaint.title === 'string' && rawMaint.title.trim() ? rawMaint.title : DEFAULT_SITE_CONFIG.maintenance.title,
      message:
        typeof rawMaint.message === 'string' && rawMaint.message.trim()
          ? rawMaint.message
          : DEFAULT_SITE_CONFIG.maintenance.message,
      expectedEndAt: typeof rawMaint.expectedEndAt === 'string' ? rawMaint.expectedEndAt : '',
      contactEmail:
        typeof rawMaint.contactEmail === 'string' && rawMaint.contactEmail.trim()
          ? rawMaint.contactEmail
          : DEFAULT_SITE_CONFIG.maintenance.contactEmail
    },
    updatedAt: item?.updatedAt || null,
    updatedBy: item?.updatedBy || null
  };
}

export function classifyDlqMessage(body: string): {
  applicationId?: string;
  s3Key?: string;
  documentId?: string;
  errorCategory: 'OCR_ERROR' | 'BEDROCK_THROTTLE' | 'TIMEOUT' | 'INVALID_PAYLOAD' | 'NOTIFICATION_ERROR' | 'UNKNOWN';
  errorSummary: string;
} {
  let parsed: Record<string, unknown> = {};
  let malformed = false;
  try {
    const value: unknown = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value as Record<string, unknown>;
    else malformed = true;
  } catch {
    malformed = true;
  }
  const text = `${body} ${String(parsed.error || '')} ${String(parsed.failureReason || '')} ${String(parsed.errorName || '')}`.toLowerCase();
  const errorCategory = /throttl|rate.?limit/.test(text) ? 'BEDROCK_THROTTLE'
    : /timeout|timed.?out/.test(text) ? 'TIMEOUT'
    : /textract|ocr|unsupporteddocument|invalid pdf/.test(text) ? 'OCR_ERROR'
    : /notification|ses|websocket/.test(text) ? 'NOTIFICATION_ERROR'
    : malformed ? 'INVALID_PAYLOAD' : 'UNKNOWN';
  const summary = String(parsed.error || parsed.failureReason || parsed.errorMessage || parsed.cause || 'Không có mô tả lỗi trong payload.');
  return {
    applicationId: typeof parsed.applicationId === 'string' ? parsed.applicationId : undefined,
    s3Key: typeof parsed.s3Key === 'string' ? parsed.s3Key : undefined,
    documentId: typeof parsed.documentId === 'string' ? parsed.documentId : undefined,
    errorCategory,
    errorSummary: summary.slice(0, 500)
  };
}

export interface AdminDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sqsClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sfnClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  cwClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  lambdaClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  cvQueueUrl?: string;
  cvQueueArn?: string;
  cvDlqUrl?: string;
  cvDlqArn?: string;
  notificationQueueUrl?: string;
  notificationQueueArn?: string;
  notificationDlqUrl?: string;
  notificationDlqArn?: string;
  notificationQueueName?: string;
  notificationDlqName?: string;
  stateMachineArn?: string;
  dsrFunctionName?: string;
}

export async function handleAdmin(
  event: APIGatewayProxyEvent,
  deps: AdminDeps = {}
): Promise<APIGatewayProxyResult> {
  setRequestOriginFromEvent(event);
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const sqs = deps.sqsClient || (defaultSqs as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const sfn = deps.sfnClient || (defaultSfn as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const cw = deps.cwClient || (defaultCw as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const lambda =
    deps.lambdaClient || (defaultLambda as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });

  const tableName = deps.tableName || TABLE_NAME;
  const cvQueueUrl = deps.cvQueueUrl ?? CV_QUEUE_URL;
  const cvQueueArn = deps.cvQueueArn ?? CV_QUEUE_ARN;
  const cvDlqUrl = deps.cvDlqUrl ?? CV_DLQ_URL;
  const cvDlqArn = deps.cvDlqArn ?? CV_DLQ_ARN;
  const notificationQueueUrl = deps.notificationQueueUrl ?? NOTIFICATION_QUEUE_URL;
  const notificationQueueArn = deps.notificationQueueArn ?? NOTIFICATION_QUEUE_ARN;
  const notificationDlqUrl = deps.notificationDlqUrl ?? NOTIFICATION_DLQ_URL;
  const notificationDlqArn = deps.notificationDlqArn ?? NOTIFICATION_DLQ_ARN;
  const notificationDlqName = deps.notificationDlqName ?? NOTIFICATION_DLQ_NAME;
  const stateMachineArn = deps.stateMachineArn ?? STATE_MACHINE_ARN;
  const dsrFunctionName = deps.dsrFunctionName ?? DSR_ANONYMIZE_FUNCTION_NAME;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    // 0. Public Routes (No Auth Required)
    if (method === 'GET' && path.endsWith('/public/site-config')) {
      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: 'SYSTEM#CONFIG', SK: 'SITE_SETTINGS' }
        })
      );
      return successResponse(mergeSiteConfig(res.Item as Record<string, unknown> | undefined));
    }

    if (method === 'GET' && path.endsWith('/public/cms/contact')) {
      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: 'CMS#PAGE', SK: 'CONTACT' }
        })
      );
      const item = (res.Item as Record<string, unknown> | undefined) || {};
      return successResponse({ ...DEFAULT_CONTACT_PAGE, ...item });
    }

    if (method === 'GET' && path.endsWith('/public/cms/articles')) {
      const category = String(event.queryStringParameters?.category || '').toUpperCase();
      const keyCond =
        category === 'BLOG' || category === 'HANDBOOK'
          ? 'PK = :pk AND begins_with(SK, :prefix)'
          : 'PK = :pk';
      const exprValues: Record<string, unknown> = { ':pk': 'CMS#ARTICLE' };
      if (category === 'BLOG' || category === 'HANDBOOK') {
        exprValues[':prefix'] = `${category}#`;
      }
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: keyCond,
          ExpressionAttributeValues: exprValues
        })
      );
      const published = ((res.Items as Array<Record<string, unknown>>) || [])
        .filter((a) => isArticlePubliclyVisible(a))
        .map(normalizeArticle)
        .sort((a, b) => String((b as Record<string, unknown>).updatedAt || '').localeCompare(String((a as Record<string, unknown>).updatedAt || '')));
      return successResponse(published);
    }

    if (method === 'POST' && path.includes('/public/cms/articles/') && path.endsWith('/view')) {
      const rawId = decodeURIComponent(
        pathParams.id || path.split('/public/cms/articles/')[1]?.split('/')[0] || ''
      );
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': 'CMS#ARTICLE' }
        })
      );
      const found = ((res.Items as Array<Record<string, unknown>>) || []).find(
        (a) => isArticlePubliclyVisible(a) && (a.articleId === rawId || a.slug === rawId)
      );
      if (!found) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy bài viết.', 404);
      }

      const updRes = await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: 'CMS#ARTICLE', SK: String(found.SK) },
          UpdateExpression: 'SET viewCount = if_not_exists(viewCount, :zero) + :one',
          ExpressionAttributeValues: { ':zero': 0, ':one': 1 },
          ReturnValues: 'UPDATED_NEW'
        })
      );
      const nextCount = Number((updRes.Attributes as Record<string, unknown> | undefined)?.viewCount || 1);
      return successResponse({ articleId: found.articleId, viewCount: nextCount });
    }

    if (method === 'GET' && path.includes('/public/cms/articles/')) {
      const rawId = decodeURIComponent(
        pathParams.id || path.split('/public/cms/articles/')[1]?.split('/')[0] || ''
      );
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': 'CMS#ARTICLE' }
        })
      );
      const found = ((res.Items as Array<Record<string, unknown>>) || []).find(
        (a) => isArticlePubliclyVisible(a) && (a.articleId === rawId || a.slug === rawId)
      );
      if (!found) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy bài viết.', 404);
      }
      return successResponse(normalizeArticle(found));
    }

    const user = await requireActiveAuth(event, ddb, tableName);
    if (path.includes('/admin/')) {
      let required: Permission | Permission[] | undefined;
      if (path.endsWith('/admin/overview')) required = 'ops:overview';
      else if (path.includes('/admin/moderation/')) {
        required = method === 'GET' && path.endsWith('/admin/moderation/jobs')
          ? ['moderation:jobs', 'moderation:companies']
          : 'moderation:jobs';
      } else if (path.includes('/admin/dlq/')) required = 'ops:dlq';
      else if (path.includes('/admin/dsr-requests')) {
        required = method === 'GET' ? 'dsr:read' : 'dsr:approve';
      } else if (path.endsWith('/admin/system/site-config')) required = 'system:site_config';
      else if (path.includes('/admin/system/cms/')) required = 'cms:manage';
      if (!required) throw new AuthError('Không có quyền truy cập chức năng quản trị này.', 403, 'FORBIDDEN');
      assertPermission(user, required);
    }

    // 1. GET /api/v1/admin/overview
    if (method === 'GET' && path.endsWith('/admin/overview')) {
      const range = event.queryStringParameters?.range || '24h';
      const knownRanges = new Set(['1h', '6h', '24h', '7d', '30d']);
      if (!knownRanges.has(range)) return errorResponse('BAD_REQUEST', 'Khoảng thời gian không hợp lệ.', 400);

      const countCache = await withMonitoringCache({
        ddb,
        tableName,
        cacheKey: 'overview:counts',
        ttlSeconds: 60,
        fetcher: async () => {
          const items: Array<Record<string, unknown>> = [];
          let exclusiveStartKey: Record<string, unknown> | undefined;
          do {
            const scanRes = await ddb.send(new ScanCommand({
              TableName: tableName,
              ProjectionExpression: 'entityType, #st, aiStatus, matchLevel, moderationStatus',
              ExpressionAttributeNames: { '#st': 'status' },
              ExclusiveStartKey: exclusiveStartKey
            }));
            if (Array.isArray(scanRes.Items)) items.push(...(scanRes.Items as Array<Record<string, unknown>>));
            exclusiveStartKey = scanRes.LastEvaluatedKey as Record<string, unknown> | undefined;
          } while (exclusiveStartKey);
          const jobs = items.filter((i) => i.entityType === 'JOB');
          const companies = items.filter((i) => i.entityType === 'COMPANY');
          const apps = items.filter((i) => i.entityType === 'APPLICATION');
          const dsrReqs = items.filter((i) => i.entityType === 'DSR_REQUEST');
          return {
            totalJobs: jobs.length,
            openJobs: jobs.filter((j) => j.status === 'OPEN').length,
            suspendedJobs: jobs.filter((j) => j.moderationStatus === 'SUSPENDED').length,
            totalCompanies: companies.length,
            totalApplications: apps.length,
            aiCompleted: apps.filter((a) => a.aiStatus === 'COMPLETED').length,
            strongMatches: apps.filter((a) => a.matchLevel === 'STRONG_MATCH').length,
            needsManualReview: apps.filter((a) => a.aiStatus === 'NEEDS_MANUAL_REVIEW').length,
            pendingDsrRequests: dsrReqs.filter((d) => d.status === 'PENDING_APPROVAL').length
          };
        }
      });

      const getQueueAttributes = (url: string) => url
        ? sqs.send(new GetQueueAttributesCommand({
            QueueUrl: url,
            AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible']
          })).catch(() => ({ Attributes: {} }))
        : Promise.resolve({ Attributes: {} });
      const [cvQueueRes, cvDlqRes, notificationQueueRes, notificationDlqRes, sfnList, alarmsRes, finopsRes] = await Promise.all([
        getQueueAttributes(cvQueueUrl),
        getQueueAttributes(cvDlqUrl),
        getQueueAttributes(notificationQueueUrl),
        getQueueAttributes(notificationDlqUrl),
        stateMachineArn ? sfn.send(new ListExecutionsCommand({ stateMachineArn, maxResults: 10 })).catch(() => ({ executions: [] })) : Promise.resolve({ executions: [] }),
        cw.send(new DescribeAlarmsCommand({ AlarmNamePrefix: `${PROJECT_NAME}-${STAGE}-` })).catch(() => ({ MetricAlarms: [] })),
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: 'CACHE#MONITORING', SK: 'finops:summary' } })).catch(() => ({}))
      ]);

      const attrs = (res: unknown) => (res as { Attributes?: Record<string, string> }).Attributes || {};
      const cvAttrs = attrs(cvQueueRes);
      const cvDlqAttrs = attrs(cvDlqRes);
      const notificationAttrs = attrs(notificationQueueRes);
      const notificationDlqAttrs = attrs(notificationDlqRes);
      const executions = ((sfnList as { executions?: Array<Record<string, unknown>> }).executions || []).map((ex) => ({
        name: ex.name, status: ex.status, startDate: ex.startDate, stopDate: ex.stopDate
      }));
      const alarmRecords = (alarmsRes as { MetricAlarms?: Array<Record<string, unknown>> }).MetricAlarms || [];
      const alarms = alarmRecords.map((al) => ({
        alarmName: al.AlarmName, stateValue: al.StateValue, stateReason: al.StateReason,
        stateUpdatedTimestamp: al.StateUpdatedTimestamp
      }));
      const activeAlarms = alarmRecords.filter((alarm) => alarm.StateValue === 'ALARM').length;
      const dlqVisible = Number(cvDlqAttrs.ApproximateNumberOfMessages || 0) + Number(notificationDlqAttrs.ApproximateNumberOfMessages || 0);
      const systemStatus = dlqVisible > 0 && activeAlarms > 0 ? 'CRITICAL' : activeAlarms > 0 || dlqVisible > 0 ? 'DEGRADED' : 'HEALTHY';
      const finopsItem = (finopsRes as { Item?: Record<string, unknown> }).Item;
      const finops = finopsItem?.payload as Record<string, unknown> | undefined;
      const fallbackBudget = Number(process.env.AWS_MONTHLY_BUDGET_USD || 0);

      return successResponse({
        systemStatus,
        range,
        counts: countCache.data,
        queues: {
          cvQueueVisible: Number(cvAttrs.ApproximateNumberOfMessages || 0),
          cvQueueInFlight: Number(cvAttrs.ApproximateNumberOfMessagesNotVisible || 0),
          dlqVisible: Number(cvDlqAttrs.ApproximateNumberOfMessages || 0),
          notificationQueueVisible: Number(notificationAttrs.ApproximateNumberOfMessages || 0),
          notificationDlqVisible: Number(notificationDlqAttrs.ApproximateNumberOfMessages || 0)
        },
        recentExecutions: executions,
        alarms,
        finops: finops || {
          monthlyBudgetUsd: fallbackBudget,
          architectureMode: 'Pure Serverless (Zero-VPC)',
          networkSavingsMonthlyUsd: 0,
          isEstimated: true,
          cachedAt: null
        },
        cachedAt: countCache.cachedAt,
        stale: countCache.stale,
        warnings: countCache.warning ? [countCache.warning] : []
      });
    }

    // 2. GET /api/v1/admin/moderation/jobs
    if (method === 'GET' && path.endsWith('/admin/moderation/jobs')) {
      const items: Array<Record<string, unknown>> = [];
      let exclusiveStartKey: Record<string, unknown> | undefined;
      do {
        const scanRes = await ddb.send(
          new ScanCommand({
            TableName: tableName,
            FilterExpression: 'entityType IN (:job, :comp)',
            ExpressionAttributeValues: { ':job': 'JOB', ':comp': 'COMPANY' },
            ExclusiveStartKey: exclusiveStartKey
          })
        );
        if (Array.isArray(scanRes.Items)) {
          items.push(...(scanRes.Items as Array<Record<string, unknown>>));
        }
        exclusiveStartKey = scanRes.LastEvaluatedKey as Record<string, unknown> | undefined;
      } while (exclusiveStartKey);

      return successResponse({
        jobs: items.filter((i) => i.entityType === 'JOB'),
        companies: items.filter((i) => i.entityType === 'COMPANY')
      });
    }

    // 3. PATCH /api/v1/admin/moderation/jobs/{id}
    if (method === 'PATCH' && path.includes('/admin/moderation/jobs/')) {
      const rawId = pathParams.id || path.split('/admin/moderation/jobs/')[1]?.split('/')[0] || '';
      const jobId = rawId.startsWith('job_') ? rawId : `job_${rawId}`;
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const moderationStatus = String(body.moderationStatus || '').toUpperCase();
      if (moderationStatus !== 'APPROVED' && moderationStatus !== 'SUSPENDED') {
        return errorResponse('BAD_REQUEST', 'moderationStatus phải là APPROVED hoặc SUSPENDED', 400);
      }

      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );
      if (!jobRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      const nextStatus = moderationStatus === 'SUSPENDED' ? 'CLOSED' : 'OPEN';
      const moderationReason =
        moderationStatus === 'SUSPENDED'
          ? String(body.reason || '').trim() || 'Vi phạm quy định đăng tin hoặc cần rà soát lại nội dung.'
          : '';
      const now = new Date().toISOString();
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' },
          UpdateExpression:
            'SET moderationStatus = :ms, moderationReason = :mr, #st = :st, GSI2PK = :gsi2pk, moderatedBy = :admin, moderatedAt = :now, updatedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':ms': moderationStatus,
            ':mr': moderationReason,
            ':st': nextStatus,
            ':gsi2pk': `JOBS#STATUS#${nextStatus}`,
            ':admin': user.userId,
            ':now': now
          }
        })
      );

      logInfo('ADMIN_JOB_MODERATED', { userId: user.userId, jobId, moderationStatus, moderationReason });

      const jobItem = jobRes.Item as Record<string, unknown>;
      await publishNotificationEvent({
        eventType: moderationStatus === 'APPROVED' ? 'JOB_MODERATION_APPROVED' : 'JOB_MODERATION_SUSPENDED',
        idempotencyKey: `job_mod_${jobId}_${moderationStatus}_${now}`,
        recipientUserId: jobItem.createdBy ? String(jobItem.createdBy) : undefined,
        recipientRole: 'recruiter',
        recipientEmail: jobItem.createdByEmail ? String(jobItem.createdByEmail) : undefined,
        companyId: jobItem.companyId ? String(jobItem.companyId) : undefined,
        title:
          moderationStatus === 'APPROVED'
            ? `Tin tuyển dụng đã được duyệt: ${String(jobItem.title || '')}`
            : `Tin tuyển dụng bị tạm khóa: ${String(jobItem.title || '')}`,
        summary:
          moderationStatus === 'APPROVED'
            ? 'Tin tuyển dụng đã được phê duyệt và hiển thị công khai.'
            : `Lý do tạm khóa: ${moderationReason}`,
        body:
          moderationStatus === 'APPROVED'
            ? `Quản trị viên đã phê duyệt tin tuyển dụng "${String(jobItem.title || '')}" (${jobId}). Tin hiện đang mở và hiển thị trên cổng việc làm.`
            : `Tin tuyển dụng "${String(jobItem.title || '')}" (${jobId}) đã bị quản trị viên tạm khóa. Lý do: ${moderationReason}. Vui lòng chỉnh sửa nội dung và gửi duyệt lại.`,
        category: 'JOB_MODERATION',
        severity: moderationStatus === 'APPROVED' ? 'SUCCESS' : 'WARNING',
        sendEmail: true,
        mandatory: moderationStatus === 'SUSPENDED',
        actionUrl: '/recruiter',
        metadata: { jobId, title: jobItem.title, moderationStatus, moderationReason }
      });

      return successResponse({ jobId, moderationStatus, moderationReason, status: nextStatus, moderatedAt: now });
    }

    // 4. GET /api/v1/admin/dlq/messages
    if (method === 'GET' && path.endsWith('/admin/dlq/messages')) {
      const queueKey = event.queryStringParameters?.queue === 'notification' ? 'notification' : 'cv';
      const selectedDlqUrl = queueKey === 'notification' ? notificationDlqUrl : cvDlqUrl;
      const selectedDlqName = queueKey === 'notification'
        ? (notificationDlqName || selectedDlqUrl.split('/').pop() || 'notification-dlq')
        : (cvDlqUrl.split('/').pop() || 'cv-dlq');
      if (!selectedDlqUrl) return successResponse({ queueKey, queueName: selectedDlqName, approximateCount: 0, inFlightCount: 0, visibilityTimeoutSec: 30, messages: [] });
      const [attrRes, recvRes] = await Promise.all([
        sqs.send(new GetQueueAttributesCommand({
          QueueUrl: selectedDlqUrl,
          AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible']
        })),
        sqs.send(new ReceiveMessageCommand({
          QueueUrl: selectedDlqUrl,
          MaxNumberOfMessages: 10,
          VisibilityTimeout: 30,
          WaitTimeSeconds: 0,
          MessageSystemAttributeNames: ['All'],
          MessageAttributeNames: ['All']
        }))
      ]);
      const attrs = (attrRes.Attributes as Record<string, string>) || {};
      const msgs = ((recvRes.Messages as Array<Record<string, unknown>>) || []).map((m) => {
        const bodyText = String(m.Body || '');
        const messageAttributes = {
          ...((m.Attributes as Record<string, string>) || {}),
          ...((m.MessageAttributes as Record<string, unknown>) || {})
        };
        return {
          messageId: m.MessageId,
          receiptHandle: m.ReceiptHandle,
          body: bodyText,
          attributes: messageAttributes,
          parsed: { ...classifyDlqMessage(bodyText), sentTimestamp: messageAttributes.SentTimestamp || null }
        };
      });
      return successResponse({
        queueKey,
        queueName: selectedDlqName,
        approximateCount: Number(attrs.ApproximateNumberOfMessages || 0),
        inFlightCount: Number(attrs.ApproximateNumberOfMessagesNotVisible || 0),
        visibilityTimeoutSec: 30,
        messages: msgs
      });
    }

    // 5. POST /api/v1/admin/dlq/redrive
    if (method === 'POST' && path.endsWith('/admin/dlq/redrive')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const queueKey = body.queue === 'notification' ? 'notification' : 'cv';
      const sourceDlqUrl = queueKey === 'notification' ? notificationDlqUrl : cvDlqUrl;
      const targetQueueUrl = queueKey === 'notification' ? notificationQueueUrl : cvQueueUrl;
      const sourceDlqArn = queueKey === 'notification' ? notificationDlqArn : cvDlqArn;
      if (!sourceDlqUrl || !targetQueueUrl) return errorResponse('BAD_REQUEST', 'Chưa cấu hình hàng đợi SQS đã chọn.', 400);

      if (body.mode === 'ALL') {
        assertPermission(user, 'ops:dlq_destructive');
        const reason = String(body.reason || '').trim();
        if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng nhập lý do xử lý hàng loạt.', 400);
        let taskHandle: unknown;
        let movedCount: number | undefined;
        if (sourceDlqArn) {
          try {
            const taskRes = await sqs.send(new StartMessageMoveTaskCommand({ SourceArn: sourceDlqArn, DestinationArn: queueKey === 'notification' ? notificationQueueArn : cvQueueArn }));
            taskHandle = taskRes.TaskHandle;
          } catch (err) {
            logInfo('ADMIN_DLQ_MOVE_TASK_FALLBACK', { userId: user.userId, reason: err instanceof Error ? err.message : String(err) });
          }
        }
        if (!taskHandle) {
          movedCount = 0;
          for (let i = 0; i < 5; i++) {
            const recv = await sqs.send(new ReceiveMessageCommand({ QueueUrl: sourceDlqUrl, MaxNumberOfMessages: 10, VisibilityTimeout: 30 }));
            const batch = (recv.Messages as Array<{ ReceiptHandle?: string; Body?: string }>) || [];
            if (batch.length === 0) break;
            for (const msg of batch) {
              if (!msg.Body || !msg.ReceiptHandle) continue;
              await sqs.send(new SendMessageCommand({ QueueUrl: targetQueueUrl, MessageBody: msg.Body }));
              await sqs.send(new DeleteMessageCommand({ QueueUrl: sourceDlqUrl, ReceiptHandle: msg.ReceiptHandle }));
              movedCount += 1;
            }
          }
        }
        const audit = await writeOpsAuditLog(ddb, tableName, {
          actorId: user.userId, actorEmail: user.email, actorRole: user.platformRole,
          action: 'DLQ_REDRIVE_ALL', target: `${queueKey}:${sourceDlqUrl}`, reason,
          result: taskHandle ? 'STARTED' : 'COMPLETED', details: { queueKey, taskHandle, movedCount }
        });
        return successResponse({ mode: 'ALL', queueKey, taskHandle, movedCount, auditId: audit.auditId, message: 'Đã bắt đầu xử lý lại hàng đợi lỗi.' });
      }

      const receiptHandle = String(body.receiptHandle || '');
      const msgBody = String(body.body || '');
      const messageId = String(body.messageId || '');
      if (!receiptHandle || !msgBody) return errorResponse('BAD_REQUEST', 'Thiếu receiptHandle hoặc body để Redrive.', 400);
      const reason = String(body.reason || 'Xử lý lại thông điệp DLQ').trim();
      let lockKey: string | undefined;
      if (messageId) {
        lockKey = `MSG#${queueKey}#${messageId}`;
        try {
          await ddb.send(new PutCommand({
            TableName: tableName,
            Item: { PK: 'LOCK#DLQ_REDRIVE', SK: lockKey, expire_at: Math.floor(Date.now() / 1000) + 300, actorId: user.userId },
            ConditionExpression: 'attribute_not_exists(PK) OR expire_at < :now',
            ExpressionAttributeValues: { ':now': Math.floor(Date.now() / 1000) }
          }));
        } catch (err) {
          if ((err as { name?: string }).name === 'ConditionalCheckFailedException') return errorResponse('CONFLICT', 'Thông điệp này đang được quản trị viên khác xử lý.', 409);
          throw err;
        }
      }
      try {
        await sqs.send(new SendMessageCommand({ QueueUrl: targetQueueUrl, MessageBody: msgBody }));
        await sqs.send(new DeleteMessageCommand({ QueueUrl: sourceDlqUrl, ReceiptHandle: receiptHandle }));
      } catch (err) {
        if (lockKey) await ddb.send(new DeleteCommand({ TableName: tableName, Key: { PK: 'LOCK#DLQ_REDRIVE', SK: lockKey } })).catch(() => undefined);
        throw err;
      }
      const audit = await writeOpsAuditLog(ddb, tableName, {
        actorId: user.userId, actorEmail: user.email, actorRole: user.platformRole,
        action: 'DLQ_REDRIVE_SINGLE', target: `${queueKey}:${messageId || 'message'}`, reason, result: 'COMPLETED',
        details: { queueKey, messageId }
      });
      logInfo('ADMIN_DLQ_SINGLE_REDRIVE', { userId: user.userId, queueKey, messageId });
      return successResponse({ mode: 'SINGLE', queueKey, movedCount: 1, auditId: audit.auditId, message: 'Đã chuyển thông điệp về hàng đợi xử lý chính thành công.' });
    }

    // 6. DELETE /api/v1/admin/dlq/messages
    if (method === 'DELETE' && path.endsWith('/admin/dlq/messages')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const queueKey = body.queue === 'notification' ? 'notification' : 'cv';
      const selectedDlqUrl = queueKey === 'notification' ? notificationDlqUrl : cvDlqUrl;
      const selectedDlqName = queueKey === 'notification'
        ? (notificationDlqName || selectedDlqUrl.split('/').pop() || 'notification-dlq')
        : (selectedDlqUrl.split('/').pop() || 'cv-dlq');
      if (!selectedDlqUrl) return errorResponse('BAD_REQUEST', 'Chưa cấu hình hàng đợi SQS DLQ đã chọn.', 400);
      if (body.purgeAll === true) {
        assertPermission(user, 'ops:dlq_destructive');
        const reason = String(body.reason || '').trim();
        if (!reason) return errorResponse('BAD_REQUEST', 'Vui lòng nhập lý do xóa sạch hàng đợi.', 400);
        if (String(body.confirmQueueName || '') !== selectedDlqName) return errorResponse('BAD_REQUEST', 'Tên hàng đợi xác nhận không khớp.', 400);
        await sqs.send(new PurgeQueueCommand({ QueueUrl: selectedDlqUrl }));
        const audit = await writeOpsAuditLog(ddb, tableName, {
          actorId: user.userId, actorEmail: user.email, actorRole: user.platformRole,
          action: 'DLQ_PURGE', target: `${queueKey}:${selectedDlqName}`, reason, result: 'COMPLETED', details: { queueKey }
        });
        return successResponse({ purged: true, queueKey, auditId: audit.auditId });
      }
      const receiptHandle = String(body.receiptHandle || '');
      if (!receiptHandle) return errorResponse('BAD_REQUEST', 'Thiếu receiptHandle để xóa thông điệp.', 400);
      await sqs.send(new DeleteMessageCommand({ QueueUrl: selectedDlqUrl, ReceiptHandle: receiptHandle }));
      const audit = await writeOpsAuditLog(ddb, tableName, {
        actorId: user.userId, actorEmail: user.email, actorRole: user.platformRole,
        action: 'DLQ_DELETE', target: `${queueKey}:${String(body.messageId || 'message')}`,
        reason: String(body.reason || 'Xóa thông điệp DLQ').trim(), result: 'COMPLETED',
        details: { queueKey, messageId: body.messageId }
      });
      return successResponse({ deleted: true, queueKey, auditId: audit.auditId });
    }

    // 7. GET /api/v1/admin/dsr-requests
    if (method === 'GET' && path.endsWith('/admin/dsr-requests')) {
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: { ':pk': 'DSR#ALL' },
          ScanIndexForward: false
        })
      );
      return successResponse(res.Items || []);
    }

    // 8. POST /api/v1/admin/dsr-requests/{id}/approve
    if (method === 'POST' && path.includes('/admin/dsr-requests/') && path.endsWith('/approve')) {
      const requestId = pathParams.id || path.split('/admin/dsr-requests/')[1]?.split('/')[0] || '';
      const dsrRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `DSR#${requestId}`, SK: 'METADATA' }
        })
      );
      const dsr = dsrRes.Item as Record<string, unknown> | undefined;
      if (!dsr) {
        return errorResponse('NOT_FOUND', `Không tìm thấy yêu cầu DSR: ${requestId}`, 404);
      }
      if (dsr.status !== 'PENDING_APPROVAL') {
        return errorResponse('CONFLICT', `Yêu cầu DSR đã ở trạng thái ${String(dsr.status)}`, 409);
      }

      if (!dsrFunctionName) {
        return errorResponse('INTERNAL_ERROR', 'Chưa cấu hình DSR_ANONYMIZE_FUNCTION_NAME', 500);
      }

      const invokeRes = await lambda.send(
        new InvokeCommand({
          FunctionName: dsrFunctionName,
          InvocationType: 'RequestResponse',
          Payload: Buffer.from(
            JSON.stringify({
              requestId,
              userId: String(dsr.userId),
              cognitoUsername: dsr.cognitoUsername ? String(dsr.cognitoUsername) : undefined,
              approvedBy: user.userId
            })
          )
        })
      );

      const rawPayload = invokeRes.Payload
        ? Buffer.from(invokeRes.Payload as Uint8Array).toString('utf8')
        : '{}';
      const parsedPayload = JSON.parse(rawPayload) as Record<string, unknown>;
      if (invokeRes.FunctionError) {
        return errorResponse('INTERNAL_ERROR', `Lỗi thực thi DSR Anonymization: ${rawPayload}`, 500);
      }

      logInfo('ADMIN_DSR_APPROVED', { userId: user.userId, requestId });
      return successResponse(parsedPayload);
    }

    // 9. POST /api/v1/admin/dsr-requests/{id}/reject
    if (method === 'POST' && path.includes('/admin/dsr-requests/') && path.endsWith('/reject')) {
      const requestId = pathParams.id || path.split('/admin/dsr-requests/')[1]?.split('/')[0] || '';
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const rejectionReason = String(body.reason || 'Không đủ điều kiện xóa theo chính sách lưu trữ.').trim();

      const dsrRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `DSR#${requestId}`, SK: 'METADATA' }
        })
      );
      const dsr = dsrRes.Item as Record<string, unknown> | undefined;
      if (!dsr) {
        return errorResponse('NOT_FOUND', `Không tìm thấy yêu cầu DSR: ${requestId}`, 404);
      }

      const now = new Date().toISOString();
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `DSR#${requestId}`, SK: 'METADATA' },
          UpdateExpression:
            'SET #st = :rejected, GSI1SK = :gsi1sk, rejectionReason = :reason, reviewedBy = :admin, reviewedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':rejected': 'REJECTED',
            ':gsi1sk': `STATUS#REJECTED#${now}`,
            ':reason': rejectionReason,
            ':admin': user.userId,
            ':now': now
          }
        })
      );

      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `USER#${String(dsr.userId)}`, SK: `DSR#${requestId}` },
          UpdateExpression: 'SET #st = :rejected, rejectionReason = :reason, reviewedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':rejected': 'REJECTED',
            ':reason': rejectionReason,
            ':now': now
          }
        })
      );

      return successResponse({ requestId, status: 'REJECTED', rejectionReason, reviewedAt: now });
    }

    // 10. GET /api/v1/admin/system/site-config
    if (method === 'GET' && path.endsWith('/admin/system/site-config')) {
      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: 'SYSTEM#CONFIG', SK: 'SITE_SETTINGS' }
        })
      );
      return successResponse(mergeSiteConfig(res.Item as Record<string, unknown> | undefined));
    }

    // 11. PUT /api/v1/admin/system/site-config
    if (method === 'PUT' && path.endsWith('/admin/system/site-config')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const inTheme = (body.theme as Record<string, unknown>) || {};
      const inMaint = (body.maintenance as Record<string, unknown>) || {};

      const primaryColor = String(inTheme.primaryColor || DEFAULT_SITE_CONFIG.theme.primaryColor);
      const accentColor = String(inTheme.accentColor || DEFAULT_SITE_CONFIG.theme.accentColor);
      const surfaceColor = String(inTheme.surfaceColor || DEFAULT_SITE_CONFIG.theme.surfaceColor);
      if (!HEX_COLOR_RE.test(primaryColor) || !HEX_COLOR_RE.test(accentColor) || !HEX_COLOR_RE.test(surfaceColor)) {
        return errorResponse('BAD_REQUEST', 'Mã màu phải đúng định dạng hex #RRGGBB.', 400);
      }

      const fontFamily = String(inTheme.fontFamily || DEFAULT_SITE_CONFIG.theme.fontFamily);
      if (!(ALLOWED_FONTS as readonly string[]).includes(fontFamily)) {
        return errorResponse('BAD_REQUEST', 'Font chữ không nằm trong danh sách hỗ trợ.', 400);
      }

      const baseFontSize = Number(inTheme.baseFontSize ?? DEFAULT_SITE_CONFIG.theme.baseFontSize);
      if (Number.isNaN(baseFontSize) || baseFontSize < 14 || baseFontSize > 18) {
        return errorResponse('BAD_REQUEST', 'Cỡ chữ cơ bản phải từ 14px đến 18px.', 400);
      }

      const headingScale = Number(inTheme.headingScale ?? DEFAULT_SITE_CONFIG.theme.headingScale);
      if (Number.isNaN(headingScale) || headingScale < 0.9 || headingScale > 1.15) {
        return errorResponse('BAD_REQUEST', 'Tỷ lệ tiêu đề phải từ 0.9 đến 1.15.', 400);
      }

      const now = new Date().toISOString();
      const configItem = {
        PK: 'SYSTEM#CONFIG',
        SK: 'SITE_SETTINGS',
        entityType: 'SITE_SETTINGS',
        theme: {
          primaryColor,
          accentColor,
          surfaceColor,
          fontFamily,
          baseFontSize: Math.round(baseFontSize),
          headingScale: Math.round(headingScale * 100) / 100
        },
        maintenance: {
          enabled: Boolean(inMaint.enabled),
          title: String(inMaint.title || DEFAULT_SITE_CONFIG.maintenance.title).trim(),
          message: String(inMaint.message || DEFAULT_SITE_CONFIG.maintenance.message).trim(),
          expectedEndAt: String(inMaint.expectedEndAt || '').trim(),
          contactEmail: String(inMaint.contactEmail || DEFAULT_SITE_CONFIG.maintenance.contactEmail).trim()
        },
        updatedBy: user.userId,
        updatedAt: now
      };

      await ddb.send(new PutCommand({ TableName: tableName, Item: configItem }));
      logInfo('ADMIN_SITE_CONFIG_UPDATED', {
        userId: user.userId,
        maintenanceEnabled: configItem.maintenance.enabled,
        primaryColor,
        fontFamily
      });
      await publishNotificationEvent({
        eventType: 'SYSTEM_MAINTENANCE_CHANGED',
        idempotencyKey: `site_cfg_${now}`,
        recipientRole: 'admin',
        title: configItem.maintenance.enabled
          ? 'Đã bật chế độ Bảo trì website'
          : 'Đã cập nhật cấu hình hệ thống website',
        summary: configItem.maintenance.enabled
          ? 'Website công khai đang tạm đóng để bảo trì.'
          : `Cấu hình giao diện (${fontFamily}, ${primaryColor}) và trạng thái hoạt động đã được lưu.`,
        body: configItem.maintenance.enabled
          ? `Quản trị viên ${user.email} đã bật chế độ bảo trì. Thông báo hiển thị: ${configItem.maintenance.message}`
          : `Quản trị viên ${user.email} đã cập nhật cấu hình website thành công.`,
        category: 'SYSTEM',
        severity: configItem.maintenance.enabled ? 'WARNING' : 'INFO',
        sendEmail: false,
        actionUrl: '/admin/settings',
        metadata: { maintenanceEnabled: configItem.maintenance.enabled, primaryColor, fontFamily }
      });
      return successResponse(mergeSiteConfig(configItem));
    }

    // 12. GET /api/v1/admin/system/cms/contact
    if (method === 'GET' && path.endsWith('/admin/system/cms/contact')) {
      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: 'CMS#PAGE', SK: 'CONTACT' }
        })
      );
      return successResponse({ ...DEFAULT_CONTACT_PAGE, ...(res.Item || {}) });
    }

    // 13. PUT /api/v1/admin/system/cms/contact
    if (method === 'PUT' && path.endsWith('/admin/system/cms/contact')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const now = new Date().toISOString();
      const contactItem = {
        PK: 'CMS#PAGE',
        SK: 'CONTACT',
        entityType: 'CMS_PAGE',
        pageKey: 'CONTACT',
        title: String(body.title || DEFAULT_CONTACT_PAGE.title).trim(),
        subtitle: String(body.subtitle || DEFAULT_CONTACT_PAGE.subtitle).trim(),
        companyName: String(body.companyName || DEFAULT_CONTACT_PAGE.companyName).trim(),
        email: String(body.email || DEFAULT_CONTACT_PAGE.email).trim(),
        hotline: String(body.hotline || DEFAULT_CONTACT_PAGE.hotline).trim(),
        address: String(body.address || DEFAULT_CONTACT_PAGE.address).trim(),
        workingHours: String(body.workingHours || DEFAULT_CONTACT_PAGE.workingHours).trim(),
        responseSla: String(body.responseSla || DEFAULT_CONTACT_PAGE.responseSla).trim(),
        note: String(body.note || '').trim(),
        updatedBy: user.userId,
        updatedAt: now
      };
      await ddb.send(new PutCommand({ TableName: tableName, Item: contactItem }));
      logInfo('ADMIN_CMS_CONTACT_UPDATED', { userId: user.userId });
      return successResponse(contactItem);
    }

    // 14. GET /api/v1/admin/system/cms/articles
    if (method === 'GET' && path.endsWith('/admin/system/cms/articles')) {
      const category = String(event.queryStringParameters?.category || '').toUpperCase();
      const keyCond =
        category === 'BLOG' || category === 'HANDBOOK'
          ? 'PK = :pk AND begins_with(SK, :prefix)'
          : 'PK = :pk';
      const exprValues: Record<string, unknown> = { ':pk': 'CMS#ARTICLE' };
      if (category === 'BLOG' || category === 'HANDBOOK') {
        exprValues[':prefix'] = `${category}#`;
      }
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: keyCond,
          ExpressionAttributeValues: exprValues
        })
      );
      const articles = ((res.Items as Array<Record<string, unknown>>) || [])
        .map(normalizeArticle)
        .sort((a, b) =>
          String((b as Record<string, unknown>).updatedAt || '').localeCompare(
            String((a as Record<string, unknown>).updatedAt || '')
          )
        );
      return successResponse(articles);
    }

    // 15. POST /api/v1/admin/system/cms/articles
    if (method === 'POST' && path.endsWith('/admin/system/cms/articles')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const category = String(body.category || '').toUpperCase();
      if (category !== 'BLOG' && category !== 'HANDBOOK') {
        return errorResponse('BAD_REQUEST', 'Danh mục bài viết phải là BLOG hoặc HANDBOOK.', 400);
      }
      const title = String(body.title || '').trim();
      const content = String(body.content || '').trim();
      if (!title || !content) {
        return errorResponse('BAD_REQUEST', 'Vui lòng nhập đầy đủ tiêu đề và nội dung bài viết.', 400);
      }

      const rawStatus = String(body.status || 'PUBLISHED').toUpperCase();
      const status =
        rawStatus === 'DRAFT' ? 'DRAFT' : rawStatus === 'SCHEDULED' ? 'SCHEDULED' : 'PUBLISHED';
      let publishAt = '';
      if (status === 'SCHEDULED') {
        const rawPublishAt = String(body.publishAt || '').trim();
        const parsedMs = Date.parse(rawPublishAt);
        if (!rawPublishAt || Number.isNaN(parsedMs)) {
          return errorResponse('BAD_REQUEST', 'Vui lòng chọn thời điểm hẹn giờ xuất bản hợp lệ.', 400);
        }
        publishAt = new Date(parsedMs).toISOString();
      }

      const articleId = `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const rawSlug = String(body.slug || '').trim();
      const slug = rawSlug ? slugifyVietnamese(rawSlug) : slugifyVietnamese(title) || articleId;
      const now = new Date().toISOString();

      const item = {
        PK: 'CMS#ARTICLE',
        SK: `${category}#${articleId}`,
        GSI1PK: `CMS#CATEGORY#${category}`,
        GSI1SK: `${status}#${now}`,
        entityType: 'CMS_ARTICLE',
        articleId,
        category,
        title,
        slug,
        summary: String(body.summary || '').trim(),
        content,
        tags: Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : [],
        status,
        publishAt,
        viewCount: 0,
        authorName: String(body.authorName || 'Ban biên tập CloudJob').trim(),
        createdBy: user.userId,
        createdAt: now,
        updatedAt: now
      };

      await ddb.send(new PutCommand({ TableName: tableName, Item: item }));
      logInfo('ADMIN_CMS_ARTICLE_CREATED', { userId: user.userId, articleId, category, status });
      return successResponse(item, undefined, 201);
    }

    // 16. PUT /api/v1/admin/system/cms/articles/{id}
    if (method === 'PUT' && path.includes('/admin/system/cms/articles/')) {
      const articleId = decodeURIComponent(
        pathParams.id || path.split('/admin/system/cms/articles/')[1]?.split('/')[0] || ''
      );
      const listRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': 'CMS#ARTICLE' }
        })
      );
      const existing = ((listRes.Items as Array<Record<string, unknown>>) || []).find(
        (a) => a.articleId === articleId
      );
      if (!existing) {
        return errorResponse('NOT_FOUND', `Không tìm thấy bài viết: ${articleId}`, 404);
      }

      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const nextCategory =
        String(body.category || existing.category).toUpperCase() === 'HANDBOOK' ? 'HANDBOOK' : 'BLOG';
      const title = String(body.title ?? existing.title).trim();
      const content = String(body.content ?? existing.content).trim();
      if (!title || !content) {
        return errorResponse('BAD_REQUEST', 'Tiêu đề và nội dung bài viết không được để trống.', 400);
      }
      const rawStatus = String(body.status ?? existing.status).toUpperCase();
      const status =
        rawStatus === 'DRAFT' ? 'DRAFT' : rawStatus === 'SCHEDULED' ? 'SCHEDULED' : 'PUBLISHED';
      let publishAt = '';
      if (status === 'SCHEDULED') {
        const rawPublishAt = String(body.publishAt ?? existing.publishAt ?? '').trim();
        const parsedMs = Date.parse(rawPublishAt);
        if (!rawPublishAt || Number.isNaN(parsedMs)) {
          return errorResponse('BAD_REQUEST', 'Vui lòng chọn thời điểm hẹn giờ xuất bản hợp lệ.', 400);
        }
        publishAt = new Date(parsedMs).toISOString();
      }

      const rawSlug = String(body.slug ?? existing.slug ?? '').trim();
      const slug = rawSlug ? slugifyVietnamese(rawSlug) : slugifyVietnamese(title) || articleId;
      const now = new Date().toISOString();

      const updatedItem = {
        ...existing,
        SK: `${nextCategory}#${articleId}`,
        GSI1PK: `CMS#CATEGORY#${nextCategory}`,
        GSI1SK: `${status}#${now}`,
        category: nextCategory,
        title,
        slug,
        summary: String(body.summary ?? existing.summary ?? '').trim(),
        content,
        tags: Array.isArray(body.tags)
          ? body.tags.map((t) => String(t).trim()).filter(Boolean)
          : existing.tags || [],
        status,
        publishAt,
        viewCount: Number(existing.viewCount || 0),
        authorName: String(body.authorName ?? existing.authorName ?? 'Ban biên tập CloudJob').trim(),
        updatedBy: user.userId,
        updatedAt: now
      };

      if (String(existing.SK) !== updatedItem.SK) {
        await ddb.send(
          new DeleteCommand({
            TableName: tableName,
            Key: { PK: 'CMS#ARTICLE', SK: String(existing.SK) }
          })
        );
      }
      await ddb.send(new PutCommand({ TableName: tableName, Item: updatedItem }));
      logInfo('ADMIN_CMS_ARTICLE_UPDATED', { userId: user.userId, articleId, status });
      return successResponse(updatedItem);
    }

    // 17. DELETE /api/v1/admin/system/cms/articles/{id}
    if (method === 'DELETE' && path.includes('/admin/system/cms/articles/')) {
      const articleId = decodeURIComponent(
        pathParams.id || path.split('/admin/system/cms/articles/')[1]?.split('/')[0] || ''
      );
      const listRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': 'CMS#ARTICLE' }
        })
      );
      const existing = ((listRes.Items as Array<Record<string, unknown>>) || []).find(
        (a) => a.articleId === articleId
      );
      if (!existing) {
        return errorResponse('NOT_FOUND', `Không tìm thấy bài viết: ${articleId}`, 404);
      }

      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: 'CMS#ARTICLE', SK: String(existing.SK) }
        })
      );
      logInfo('ADMIN_CMS_ARTICLE_DELETED', { userId: user.userId, articleId });
      return successResponse({ deleted: true, articleId });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[AdminHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý tác vụ quản trị',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleAdmin(event);
};

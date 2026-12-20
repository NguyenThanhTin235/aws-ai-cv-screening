import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  DeleteCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse, setRequestOriginFromEvent } from '../../../shared/response.js';
import {
  requireActiveAuth,
  extractUserFromEvent,
  assertPermission,
  assertCompanyAccess,
  assertJobOwnership,
  AuthError
} from '../../../shared/tenant-guard.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';

async function getOptionalActiveUser(
  event: APIGatewayProxyEvent,
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string
) {
  if (!extractUserFromEvent(event)) return null;
  try {
    return await requireActiveAuth(event, ddb, tableName);
  } catch {
    return null;
  }
}

function sanitizePublicJob(item: Record<string, unknown>): Record<string, unknown> {
  const { createdByEmail: _omitted, ...safeItem } = item;
  return {
    ...safeItem,
    id: safeItem.jobId || (typeof safeItem.PK === 'string' ? safeItem.PK.replace('JOB#', '') : undefined)
  };
}

export interface RubricWeights {
  skills: number;
  experience: number;
  education: number;
  culture: number;
}

export interface JobEntity {
  PK: string;
  SK: string;
  GSI1PK: string;
  GSI1SK: string;
  GSI2PK: string;
  GSI2SK: string;
  entityType: 'JOB';
  jobId: string;
  title: string;
  companyId: string;
  companyName: string;
  level: string;
  workplaceType: string;
  employmentType?: string;
  location?: string;
  provinceId?: string;
  salary?: string;
  experience?: string;
  skills: string[];
  description: string;
  requirements?: string[];
  benefits?: string[];
  rubricWeights: RubricWeights;
  status: 'OPEN' | 'CLOSED';
  moderationStatus?: string;
  createdBy?: string;
  createdByEmail?: string;
  source?: unknown;
  sourceUrl?: string;
  deadline?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobsDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
}

export async function handleJobs(
  event: APIGatewayProxyEvent,
  deps: JobsDeps = {}
): Promise<APIGatewayProxyResult> {
  setRequestOriginFromEvent(event);
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    // 0. GET /api/v1/jobs/my (Recruiter: strictly list ONLY jobs owned by this recruiter)
    if (method === 'GET' && path.endsWith('/jobs/my')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole !== 'super_admin') assertPermission(user, 'company:read');

      let items: JobEntity[] = [];
      if (user.companyId) {
        const res = await ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI1',
            KeyConditionExpression: 'GSI1PK = :cpk AND begins_with(GSI1SK, :csk)',
            ExpressionAttributeValues: {
              ':cpk': `COMPANY#${user.companyId}`,
              ':csk': 'JOB#'
            },
            ScanIndexForward: false
          })
        );
        items = (res.Items || []) as JobEntity[];
      }

      // Company owners and hiring managers see company jobs; recruiter members see their own only.
      if (user.companyRole === 'recruiter_member') {
        items = items.filter((job) => job.createdBy === user.userId);
      } else if (user.platformRole !== 'super_admin' && user.platformRole !== 'recruiter') {
        items = [];
      }

      const normalized = items.map((j) => ({
        ...j,
        id: j.jobId || (j.PK ? j.PK.replace('JOB#', '') : undefined)
      }));

      return successResponse(normalized, { total: normalized.length });
    }

    // 1. GET /api/v1/jobs/{id}
    if (method === 'GET' && pathParams.id) {
      const rawId = pathParams.id;
      const jobId = rawId.startsWith('job_') ? rawId : `job_${rawId}`;

      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: {
            PK: `JOB#${jobId}`,
            SK: 'METADATA'
          }
        })
      );

      if (!res.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng với mã: ${jobId}`, 404);
      }

      const itemData = res.Item as Record<string, unknown>;
      const caller = await getOptionalActiveUser(event, ddb, tableName);
      const isAdminOrOwner = Boolean(
        caller &&
          (caller.role === 'admin' ||
            (caller.role === 'recruiter' && caller.companyId && caller.companyId === itemData.companyId))
      );
      const isApproved = String(itemData.moderationStatus || 'APPROVED') === 'APPROVED';
      if (!isApproved && !isAdminOrOwner) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng với mã: ${jobId}`, 404);
      }

      return successResponse(
        isAdminOrOwner
          ? {
              ...itemData,
              id: itemData.jobId || (typeof itemData.PK === 'string' ? itemData.PK.replace('JOB#', '') : undefined)
            }
          : sanitizePublicJob(itemData)
      );
    }

    // 2. GET /api/v1/companies/{id}/jobs
    if (method === 'GET' && (path.includes('/companies/') && path.endsWith('/jobs'))) {
      const companyId = pathParams.id || path.split('/companies/')[1]?.split('/')[0];
      if (!companyId) {
        return errorResponse('BAD_REQUEST', 'Thiếu mã công ty trong đường dẫn (companyId)', 400);
      }

      const caller = await getOptionalActiveUser(event, ddb, tableName);
      const isAdminOrOwner = Boolean(
        caller &&
          (caller.role === 'admin' ||
            (caller.role === 'recruiter' && caller.companyId && caller.companyId === companyId))
      );

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :cpk AND begins_with(GSI1SK, :csk)',
          ExpressionAttributeValues: {
            ':cpk': `COMPANY#${companyId}`,
            ':csk': 'JOB#'
          },
          ScanIndexForward: false
        })
      );

      const rawItems = (res.Items || []) as Array<Record<string, unknown>>;
      const visibleItems = isAdminOrOwner
        ? rawItems
        : rawItems
            .filter((j) => String(j.moderationStatus || 'APPROVED') === 'APPROVED')
            .map((j) => sanitizePublicJob(j));

      return successResponse(visibleItems, { total: visibleItems.length });
    }

    // 3. GET /api/v1/jobs (List with filters & pagination)
    if (method === 'GET') {
      const queryParams = event.queryStringParameters || {};
      const keyword = (queryParams.keyword || queryParams.q || '').trim().toLowerCase();
      const level = queryParams.level;
      const workplaceType = queryParams.workplaceType;
      const provinceId = queryParams.provinceId;
      const limit = Math.min(Math.max(parseInt(queryParams.limit || '50', 10), 1), 100);
      const cursor = queryParams.cursor;

      let exclusiveStartKey: Record<string, unknown> | undefined;
      if (cursor) {
        try {
          exclusiveStartKey = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
        } catch {
          return errorResponse('BAD_REQUEST', 'Con trỏ phân trang (cursor) không hợp lệ', 400);
        }
      }

      // Query open jobs via GSI2 in a bounded pagination loop until `limit` matching items are collected
      let items: JobEntity[] = [];
      let pageCursor = exclusiveStartKey;
      let lastEvaluatedKey: Record<string, unknown> | undefined;
      const MAX_PAGES = 5;

      for (let page = 0; page < MAX_PAGES; page++) {
        const queryResult = await ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :statusKey',
            ExpressionAttributeValues: {
              ':statusKey': 'JOBS#STATUS#OPEN'
            },
            ScanIndexForward: false,
            Limit: limit * 2,
            ...(pageCursor ? { ExclusiveStartKey: pageCursor } : {})
          })
        );

        let batch = (queryResult.Items || []) as JobEntity[];

        // Public job board only displays approved jobs (exclude PENDING & SUSPENDED)
        batch = batch.filter((j) => (j.moderationStatus || 'APPROVED') === 'APPROVED');

        if (keyword) {
          batch = batch.filter((j) => {
            const titleMatch = j.title?.toLowerCase().includes(keyword);
            const descMatch = j.description?.toLowerCase().includes(keyword);
            const companyMatch = j.companyName?.toLowerCase().includes(keyword);
            const skillMatch = Array.isArray(j.skills) && j.skills.some((s) => s.toLowerCase().includes(keyword));
            return titleMatch || descMatch || companyMatch || skillMatch;
          });
        }

        if (level && level !== 'ALL') {
          batch = batch.filter((j) => j.level === level);
        }

        if (workplaceType && workplaceType !== 'ALL') {
          batch = batch.filter((j) => j.workplaceType === workplaceType);
        }

        if (provinceId && provinceId !== 'all') {
          batch = batch.filter((j) => j.provinceId === provinceId || j.location?.toLowerCase().includes(provinceId));
        }

        items.push(...batch);
        lastEvaluatedKey = queryResult.LastEvaluatedKey as Record<string, unknown> | undefined;
        if (!lastEvaluatedKey || items.length >= limit) {
          break;
        }
        pageCursor = lastEvaluatedKey;
      }

      const pagedItems = items
        .slice(0, limit)
        .map((j) => sanitizePublicJob(j as unknown as Record<string, unknown>));
      const nextKey = items.length > limit ? undefined : lastEvaluatedKey;
      const nextCursor = nextKey
        ? Buffer.from(JSON.stringify(nextKey)).toString('base64')
        : null;

      return successResponse(pagedItems, {
        pageLimit: limit,
        nextCursor,
        hasMore: !!nextCursor,
        total: items.length
      });
    }

    // 4. POST /api/v1/jobs (Create new Job by Recruiter)
    if (method === 'POST') {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'jobs:create');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu nội dung tuyển dụng (Request body empty)', 400);
      }

      const body = JSON.parse(event.body);
      const {
        title,
        companyId: rawCompanyId,
        companyName,
        level,
        workplaceType,
        employmentType,
        location,
        provinceId,
        salary,
        experience,
        skills,
        description,
        requirements,
        benefits,
        rubricWeights,
        deadline
      } = body;

      const targetCompanyId = rawCompanyId || user.companyId;
      if (!targetCompanyId) {
        return errorResponse('BAD_REQUEST', 'Thiếu mã công ty tuyển dụng (companyId)', 400);
      }

      assertCompanyAccess(user, targetCompanyId);

      if (!title || !description) {
        return errorResponse('BAD_REQUEST', 'Tiêu đề (title) và mô tả công việc (description) là bắt buộc', 400);
      }

      // Validate Rubric weights (Sum must equal 100)
      const weights: RubricWeights = rubricWeights || {
        skills: 35,
        experience: 35,
        education: 15,
        culture: 15
      };

      const sumWeights =
        (weights.skills || 0) +
        (weights.experience || 0) +
        (weights.education || 0) +
        (weights.culture || 0);

      if (sumWeights !== 100) {
        return errorResponse(
          'BAD_REQUEST',
          `Tổng trọng số Rubric phải đúng 100 điểm (Hiện tại: ${sumWeights}đ)`,
          400,
          [{ field: 'rubricWeights', issue: 'Tổng trọng số kỹ năng, kinh nghiệm, học vấn, văn hóa phải bằng 100' }]
        );
      }

      const now = new Date().toISOString();
      const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const newJob: JobEntity = {
        PK: `JOB#${jobId}`,
        SK: 'METADATA',
        GSI1PK: `COMPANY#${targetCompanyId}`,
        GSI1SK: `JOB#OPEN#${now}`,
        GSI2PK: 'JOBS#STATUS#OPEN',
        GSI2SK: `CREATED#${now}`,
        entityType: 'JOB',
        jobId,
        title,
        companyId: targetCompanyId,
        companyName: companyName || user.fullName || 'Doanh nghiệp tuyển dụng',
        level: level || 'Middle',
        workplaceType: workplaceType || 'Hybrid',
        employmentType: employmentType || 'Toàn thời gian',
        location: location || 'Hà Nội / TP.HCM',
        provinceId: provinceId || 'all',
        salary: salary || 'Thỏa thuận',
        experience: experience || '2-3 năm kinh nghiệm',
        skills: Array.isArray(skills) ? skills : [],
        description,
        requirements: Array.isArray(requirements) ? requirements : [],
        benefits: Array.isArray(benefits) ? benefits : [],
        rubricWeights: weights,
        status: 'OPEN',
        moderationStatus: user.platformRole === 'super_admin' ? 'APPROVED' : 'PENDING',
        createdBy: user.userId,
        createdByEmail: user.email,
        deadline: deadline || '2026-12-31T23:59:59.000Z',
        createdAt: now,
        updatedAt: now
      };

      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: newJob
        })
      );

      if (newJob.moderationStatus === 'PENDING') {
        await publishNotificationEvent({
          eventType: 'JOB_PENDING_APPROVAL',
          idempotencyKey: `job_pending_create_${jobId}`,
          recipientRole: 'admin',
          title: `Tin tuyển dụng mới chờ duyệt: ${title}`,
          summary: `${String(newJob.companyName || 'Doanh nghiệp')} vừa đăng tin cần kiểm duyệt.`,
          body: `Nhà tuyển dụng ${user.email} (${String(newJob.companyName || '')}) vừa tạo tin tuyển dụng "${title}" (${jobId}). Tin đang ở trạng thái Chờ duyệt.`,
          category: 'JOB_MODERATION',
          severity: 'INFO',
          sendEmail: false,
          actionUrl: '/admin/moderation',
          metadata: { jobId, title, companyName: newJob.companyName, moderationStatus: 'PENDING' }
        });
      }

      return successResponse(newJob, undefined, 201);
    }

    // 5. PATCH /api/v1/jobs/{id}/status (Toggle Status OPEN / CLOSED)
    if (method === 'PATCH' && path.endsWith('/status') && pathParams.id) {
      const user = await requireActiveAuth(event, ddb, tableName);

      const rawId = pathParams.id;
      const jobId = rawId.startsWith('job_') ? rawId : `job_${rawId}`;

      const existing = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!existing.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      const existingItem = existing.Item as Record<string, unknown>;
      assertJobOwnership(user, existingItem);

      const body = event.body ? JSON.parse(event.body) : {};
      const newStatus = body.status === 'CLOSED' ? 'CLOSED' : 'OPEN';

      if (existingItem.moderationStatus === 'SUSPENDED' && user.platformRole !== 'super_admin' && newStatus === 'OPEN') {
        return errorResponse(
          'FORBIDDEN',
          'Tin tuyển dụng đang bị quản trị viên tạm khóa, không thể tự mở lại.',
          403
        );
      }

      const now = new Date().toISOString();

      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' },
          UpdateExpression: 'SET #st = :newStatus, GSI1SK = :gsi1sk, GSI2PK = :gsi2pk, updatedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':newStatus': newStatus,
            ':gsi1sk': `JOB#${newStatus}#${String(existingItem.createdAt || now)}`,
            ':gsi2pk': `JOBS#STATUS#${newStatus}`,
            ':now': now
          }
        })
      );

      return successResponse({
        jobId,
        status: newStatus,
        updatedAt: now
      });
    }

    // 6. PUT /api/v1/jobs/{id} (Update Job & Rubric by Owner Recruiter)
    if (method === 'PUT' && pathParams.id) {
      const user = await requireActiveAuth(event, ddb, tableName);

      const rawId = pathParams.id;
      const jobId = rawId.startsWith('job_') ? rawId : `job_${rawId}`;

      const existing = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!existing.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      const existingItem = existing.Item as Record<string, unknown>;
      assertJobOwnership(user, existingItem);

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu cập nhật tin tuyển dụng', 400);
      }

      const body = JSON.parse(event.body);
      const weights: RubricWeights = body.rubricWeights || (existingItem.rubricWeights as RubricWeights) || {
        skills: 40,
        experience: 30,
        education: 15,
        culture: 15
      };

      const sumWeights =
        (weights.skills || 0) +
        (weights.experience || 0) +
        (weights.education || 0) +
        (weights.culture || 0);

      if (sumWeights !== 100) {
        return errorResponse(
          'BAD_REQUEST',
          `Tổng trọng số Rubric phải đúng 100 điểm (Hiện tại: ${sumWeights}đ)`,
          400
        );
      }

      const now = new Date().toISOString();
      const requiresReview = user.platformRole !== 'super_admin';
      const wasSuspended = existingItem.moderationStatus === 'SUSPENDED';

      const updatedItem: Record<string, unknown> = {
        ...existingItem,
        title: body.title ?? existingItem.title,
        companyName: body.companyName ?? existingItem.companyName,
        level: body.level ?? existingItem.level,
        workplaceType: body.workplaceType ?? existingItem.workplaceType,
        employmentType: body.employmentType ?? existingItem.employmentType,
        location: body.location ?? existingItem.location,
        provinceId: body.provinceId ?? existingItem.provinceId,
        salary: body.salary ?? existingItem.salary,
        experience: body.experience ?? existingItem.experience,
        skills: Array.isArray(body.skills) ? body.skills : existingItem.skills,
        description: body.description ?? existingItem.description,
        requirements: Array.isArray(body.requirements) ? body.requirements : existingItem.requirements,
        benefits: Array.isArray(body.benefits) ? body.benefits : existingItem.benefits,
        rubricWeights: weights,
        ...(requiresReview
          ? {
              moderationStatus: 'PENDING',
              moderationReason: '',
              ...(wasSuspended
                ? {
                    status: 'OPEN',
                    GSI1SK: `JOB#OPEN#${existingItem.createdAt}`,
                    GSI2PK: 'JOBS#STATUS#OPEN'
                  }
                : {})
            }
          : {}),
        updatedAt: now
      };

      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: updatedItem
        })
      );

      if (requiresReview) {
        await publishNotificationEvent({
          eventType: 'JOB_PENDING_APPROVAL',
          idempotencyKey: `job_pending_edit_${jobId}_${now}`,
          recipientRole: 'admin',
          title: `Tin tuyển dụng chỉnh sửa chờ duyệt lại: ${String(updatedItem.title || '')}`,
          summary: `${String(updatedItem.companyName || 'Doanh nghiệp')} vừa cập nhật nội dung tin.`,
          body: `Nhà tuyển dụng ${user.email} vừa chỉnh sửa tin tuyển dụng "${String(updatedItem.title || '')}" (${jobId}). Tin đã chuyển sang trạng thái Chờ duyệt lại.`,
          category: 'JOB_MODERATION',
          severity: 'INFO',
          sendEmail: false,
          actionUrl: '/admin/moderation',
          metadata: { jobId, title: updatedItem.title, companyName: updatedItem.companyName }
        });
      }

      return successResponse({
        ...updatedItem,
        id: updatedItem.jobId || jobId
      });
    }

    // 7. DELETE /api/v1/jobs/{id} (Delete Job by Owner Recruiter)
    if (method === 'DELETE' && pathParams.id) {
      const user = await requireActiveAuth(event, ddb, tableName);

      const rawId = pathParams.id;
      const jobId = rawId.startsWith('job_') ? rawId : `job_${rawId}`;

      const existing = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!existing.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      assertJobOwnership(user, existing.Item as Record<string, unknown>);

      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      return successResponse({
        jobId,
        deleted: true
      });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[JobsHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý tin tuyển dụng',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleJobs(event);
};

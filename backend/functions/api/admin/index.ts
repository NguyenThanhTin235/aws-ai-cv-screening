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
  QueryCommand,
  ScanCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import { requireAuth, assertRole, AuthError } from '../../../shared/tenant-guard.js';
import { logInfo } from '../../../shared/logger.js';

const region = process.env.AWS_REGION || 'us-east-1';
const CV_QUEUE_URL = process.env.CV_QUEUE_URL || '';
const CV_QUEUE_ARN = process.env.CV_QUEUE_ARN || '';
const CV_DLQ_URL = process.env.CV_DLQ_URL || '';
const CV_DLQ_ARN = process.env.CV_DLQ_ARN || '';
const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN || '';
const DSR_ANONYMIZE_FUNCTION_NAME = process.env.DSR_ANONYMIZE_FUNCTION_NAME || '';
const PROJECT_NAME = process.env.PROJECT_NAME || 'cv-portal';
const STAGE = process.env.STAGE || 'dev';

const defaultSqs = new SQSClient({ region });
const defaultSfn = new SFNClient({ region });
const defaultCw = new CloudWatchClient({ region });
const defaultLambda = new LambdaClient({ region });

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
  stateMachineArn?: string;
  dsrFunctionName?: string;
}

export async function handleAdmin(
  event: APIGatewayProxyEvent,
  deps: AdminDeps = {}
): Promise<APIGatewayProxyResult> {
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
  const stateMachineArn = deps.stateMachineArn ?? STATE_MACHINE_ARN;
  const dsrFunctionName = deps.dsrFunctionName ?? DSR_ANONYMIZE_FUNCTION_NAME;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    const user = requireAuth(event);
    assertRole(user, ['admin']);

    // 1. GET /api/v1/admin/overview
    if (method === 'GET' && path.endsWith('/admin/overview')) {
      const items: Array<Record<string, unknown>> = [];
      let exclusiveStartKey: Record<string, unknown> | undefined;
      do {
        const scanRes = await ddb.send(
          new ScanCommand({
            TableName: tableName,
            ProjectionExpression: 'entityType, #st, aiStatus, matchLevel, moderationStatus',
            ExpressionAttributeNames: { '#st': 'status' },
            ExclusiveStartKey: exclusiveStartKey
          })
        );
        if (Array.isArray(scanRes.Items)) {
          items.push(...(scanRes.Items as Array<Record<string, unknown>>));
        }
        exclusiveStartKey = scanRes.LastEvaluatedKey as Record<string, unknown> | undefined;
      } while (exclusiveStartKey);

      const jobs = items.filter((i) => i.entityType === 'JOB');
      const companies = items.filter((i) => i.entityType === 'COMPANY');
      const apps = items.filter((i) => i.entityType === 'APPLICATION');
      const dsrReqs = items.filter((i) => i.entityType === 'DSR_REQUEST');

      const [queueAttr, dlqAttr, sfnList, alarmsRes] = await Promise.all([
        cvQueueUrl
          ? sqs
              .send(
                new GetQueueAttributesCommand({
                  QueueUrl: cvQueueUrl,
                  AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible']
                })
              )
              .catch(() => ({ Attributes: {} }))
          : Promise.resolve({ Attributes: {} }),
        cvDlqUrl
          ? sqs
              .send(
                new GetQueueAttributesCommand({
                  QueueUrl: cvDlqUrl,
                  AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible']
                })
              )
              .catch(() => ({ Attributes: {} }))
          : Promise.resolve({ Attributes: {} }),
        stateMachineArn
          ? sfn
              .send(new ListExecutionsCommand({ stateMachineArn, maxResults: 10 }))
              .catch(() => ({ executions: [] }))
          : Promise.resolve({ executions: [] }),
        cw.send(
          new DescribeAlarmsCommand({
            AlarmNames: [
              `${PROJECT_NAME}-${STAGE}-dlq-not-empty`,
              `${PROJECT_NAME}-${STAGE}-sfn-executions-failed`,
              `${PROJECT_NAME}-${STAGE}-api-5xx-spike`
            ]
          })
        ).catch(() => ({ MetricAlarms: [] }))
      ]);

      const qAttrs = (queueAttr as { Attributes?: Record<string, string> }).Attributes || {};
      const dlqAttrs = (dlqAttr as { Attributes?: Record<string, string> }).Attributes || {};
      const executions = ((sfnList as { executions?: Array<Record<string, unknown>> }).executions || []).map(
        (ex) => ({
          name: ex.name,
          status: ex.status,
          startDate: ex.startDate,
          stopDate: ex.stopDate
        })
      );
      const alarms = ((alarmsRes as { MetricAlarms?: Array<Record<string, unknown>> }).MetricAlarms || []).map(
        (al) => ({
          alarmName: al.AlarmName,
          stateValue: al.StateValue,
          stateReason: al.StateReason
        })
      );

      return successResponse({
        counts: {
          totalJobs: jobs.length,
          openJobs: jobs.filter((j) => j.status === 'OPEN').length,
          suspendedJobs: jobs.filter((j) => j.moderationStatus === 'SUSPENDED').length,
          totalCompanies: companies.length,
          totalApplications: apps.length,
          aiCompleted: apps.filter((a) => a.aiStatus === 'COMPLETED').length,
          strongMatches: apps.filter((a) => a.matchLevel === 'STRONG_MATCH').length,
          needsManualReview: apps.filter((a) => a.aiStatus === 'NEEDS_MANUAL_REVIEW').length,
          pendingDsrRequests: dsrReqs.filter((d) => d.status === 'PENDING_APPROVAL').length
        },
        queues: {
          cvQueueVisible: Number(qAttrs.ApproximateNumberOfMessages || 0),
          cvQueueInFlight: Number(qAttrs.ApproximateNumberOfMessagesNotVisible || 0),
          dlqVisible: Number(dlqAttrs.ApproximateNumberOfMessages || 0)
        },
        recentExecutions: executions,
        alarms,
        finops: {
          monthlyBudgetUsd: 10.0,
          architectureMode: 'Pure Serverless (Zero-VPC / Zero-Cost Network)',
          networkSavingsMonthlyUsd: 147.6
        }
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
      const now = new Date().toISOString();
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' },
          UpdateExpression:
            'SET moderationStatus = :ms, #st = :st, GSI2PK = :gsi2pk, moderatedBy = :admin, moderatedAt = :now, updatedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':ms': moderationStatus,
            ':st': nextStatus,
            ':gsi2pk': `JOBS#STATUS#${nextStatus}`,
            ':admin': user.userId,
            ':now': now
          }
        })
      );

      logInfo('ADMIN_JOB_MODERATED', { userId: user.userId, jobId, moderationStatus });
      return successResponse({ jobId, moderationStatus, status: nextStatus, moderatedAt: now });
    }

    // 4. GET /api/v1/admin/dlq/messages
    if (method === 'GET' && path.endsWith('/admin/dlq/messages')) {
      if (!cvDlqUrl) {
        return successResponse({ approximateCount: 0, messages: [] });
      }
      const [attrRes, recvRes] = await Promise.all([
        sqs.send(
          new GetQueueAttributesCommand({
            QueueUrl: cvDlqUrl,
            AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible']
          })
        ),
        sqs.send(
          new ReceiveMessageCommand({
            QueueUrl: cvDlqUrl,
            MaxNumberOfMessages: 10,
            VisibilityTimeout: 5,
            WaitTimeSeconds: 0,
            MessageSystemAttributeNames: ['All']
          })
        )
      ]);

      const attrs = (attrRes.Attributes as Record<string, string>) || {};
      const msgs = ((recvRes.Messages as Array<Record<string, unknown>>) || []).map((m) => ({
        messageId: m.MessageId,
        receiptHandle: m.ReceiptHandle,
        body: m.Body,
        attributes: m.Attributes || {}
      }));

      return successResponse({
        approximateCount: Number(attrs.ApproximateNumberOfMessages || 0),
        inFlightCount: Number(attrs.ApproximateNumberOfMessagesNotVisible || 0),
        messages: msgs
      });
    }

    // 5. POST /api/v1/admin/dlq/redrive
    if (method === 'POST' && path.endsWith('/admin/dlq/redrive')) {
      if (!cvDlqUrl || !cvQueueUrl) {
        return errorResponse('BAD_REQUEST', 'Chưa cấu hình hàng đợi SQS DLQ', 400);
      }

      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      if (body.mode === 'ALL') {
        if (cvDlqArn && cvQueueArn) {
          try {
            const taskRes = await sqs.send(
              new StartMessageMoveTaskCommand({
                SourceArn: cvDlqArn,
                DestinationArn: cvQueueArn
              })
            );
            logInfo('ADMIN_DLQ_BULK_REDRIVE_STARTED', {
              userId: user.userId,
              taskHandle: taskRes.TaskHandle
            });
            return successResponse({
              mode: 'ALL',
              taskHandle: taskRes.TaskHandle,
              message: 'Đã kích hoạt Redrive toàn bộ hàng đợi DLQ về hàng đợi xử lý chính.'
            });
          } catch (err) {
            logInfo('ADMIN_DLQ_MOVE_TASK_FALLBACK', {
              userId: user.userId,
              reason: err instanceof Error ? err.message : String(err)
            });
          }
        }

        // Fallback batch loop if StartMessageMoveTask is unavailable or mocked
        let moved = 0;
        for (let i = 0; i < 5; i++) {
          const recv = await sqs.send(
            new ReceiveMessageCommand({
              QueueUrl: cvDlqUrl,
              MaxNumberOfMessages: 10,
              VisibilityTimeout: 10
            })
          );
          const batch = (recv.Messages as Array<{ ReceiptHandle?: string; Body?: string }>) || [];
          if (batch.length === 0) break;
          for (const msg of batch) {
            if (!msg.Body || !msg.ReceiptHandle) continue;
            await sqs.send(new SendMessageCommand({ QueueUrl: cvQueueUrl, MessageBody: msg.Body }));
            await sqs.send(
              new DeleteMessageCommand({ QueueUrl: cvDlqUrl, ReceiptHandle: msg.ReceiptHandle })
            );
            moved += 1;
          }
        }
        return successResponse({
          mode: 'ALL',
          movedCount: moved,
          message: `Đã Redrive ${moved} thông điệp từ DLQ về hàng đợi xử lý chính.`
        });
      }

      const receiptHandle = String(body.receiptHandle || '');
      const msgBody = String(body.body || '');
      if (!receiptHandle || !msgBody) {
        return errorResponse('BAD_REQUEST', 'Thiếu receiptHandle hoặc body để Redrive', 400);
      }

      await sqs.send(new SendMessageCommand({ QueueUrl: cvQueueUrl, MessageBody: msgBody }));
      await sqs.send(new DeleteMessageCommand({ QueueUrl: cvDlqUrl, ReceiptHandle: receiptHandle }));

      logInfo('ADMIN_DLQ_SINGLE_REDRIVE', { userId: user.userId });
      return successResponse({
        mode: 'SINGLE',
        movedCount: 1,
        message: 'Đã chuyển thông điệp về hàng đợi xử lý chính thành công.'
      });
    }

    // 6. DELETE /api/v1/admin/dlq/messages
    if (method === 'DELETE' && path.endsWith('/admin/dlq/messages')) {
      if (!cvDlqUrl) {
        return errorResponse('BAD_REQUEST', 'Chưa cấu hình hàng đợi SQS DLQ', 400);
      }
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      if (body.purgeAll === true) {
        await sqs.send(new PurgeQueueCommand({ QueueUrl: cvDlqUrl }));
        logInfo('ADMIN_DLQ_PURGED', { userId: user.userId });
        return successResponse({ purged: true });
      }
      const receiptHandle = String(body.receiptHandle || '');
      if (!receiptHandle) {
        return errorResponse('BAD_REQUEST', 'Thiếu receiptHandle để xóa thông điệp', 400);
      }
      await sqs.send(new DeleteMessageCommand({ QueueUrl: cvDlqUrl, ReceiptHandle: receiptHandle }));
      return successResponse({ deleted: true });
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

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  GetObjectTaggingCommand
} from '@aws-sdk/client-s3';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  DeleteCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import { sendTemplatedEmail } from '../../../shared/email/ses-service.js';
import {
  buildInterviewInviteEmail,
  buildRejectionEmail
} from '../../../shared/email/templates.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';
import {
  requireActiveAuth,
  assertPermission,
  assertCompanyAccess,
  assertJobReadAccess,
  assertJobOwnership,
  AuthError
} from '../../../shared/tenant-guard.js';

const region = process.env.AWS_REGION || 'us-east-1';
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || 'cv-portal-dev-quarantine-145443242997';
const CV_QUEUE_URL = process.env.CV_QUEUE_URL || '';
const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN || '';

const defaultS3Client = new S3Client({ region });
const defaultSqsClient = new SQSClient({ region });
const defaultSfnClient = new SFNClient({ region });

export interface ApplicationsDeps {
  docClient?: { send: (cmd: unknown) => Promise<any> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sqsClient?: { send: (cmd: unknown) => Promise<unknown> };
  sfnClient?: { send: (cmd: unknown) => Promise<unknown> };
  tableName?: string;
  bucketName?: string;
  stateMachineArn?: string;
  getSignedUrl?: typeof getSignedUrl;
}

export async function handleApplications(
  event: APIGatewayProxyEvent,
  deps: ApplicationsDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<any> });
  const s3Client = deps.s3Client || (defaultS3Client as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const sqsClient = deps.sqsClient || (defaultSqsClient as unknown as { send: (cmd: unknown) => Promise<unknown> });
  const sfnClient = deps.sfnClient || (defaultSfnClient as unknown as { send: (cmd: unknown) => Promise<unknown> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const stateMachineArn = deps.stateMachineArn || STATE_MACHINE_ARN;
  const signUrl = deps.getSignedUrl || getSignedUrl;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    // 1. POST /api/v1/applications/upload-url (Step 2 - Request Presigned PUT URL)
    if (method === 'POST' && path.endsWith('/upload-url')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'candidate:apply');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu upload (Request body empty)', 400);
      }

      const body = JSON.parse(event.body);
      const { jobId, fileName, fileType, fileSize } = body;

      if (!jobId) {
        return errorResponse('BAD_REQUEST', 'Mã tin tuyển dụng (jobId) là bắt buộc', 400);
      }

      // BR-DOC-01: File type must be PDF and <= 5MB
      if (!fileType || fileType.toUpperCase() !== 'PDF') {
        return errorResponse(
          'BAD_REQUEST',
          'Chỉ hỗ trợ tệp định dạng PDF (application/pdf)',
          400,
          [{ field: 'fileType', issue: 'Định dạng tệp không được hỗ trợ theo BR-DOC-01' }]
        );
      }

      const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
      if (!fileSize || fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
        return errorResponse(
          'BAD_REQUEST',
          `Dung lượng tệp CV phải lớn hơn 0 và không vượt quá 5MB (Hiện tại: ${(fileSize / (1024 * 1024)).toFixed(2)}MB)`,
          400,
          [{ field: 'fileSize', issue: 'Dung lượng tệp vượt quá giới hạn 5MB theo BR-DOC-01' }]
        );
      }

      // Fetch job to determine companyId for tenant isolation in S3 prefix
      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!jobRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      const companyId = jobRes.Item.companyId || 'general';
      const documentId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const s3Key = `quarantine/${companyId}/${jobId}/${documentId}.pdf`;

      // Generate Presigned PUT URL with 5-minute (300s) expiration (BR-DOC-03)
      const putCommand = new PutObjectCommand({
        Bucket: bucketName,
        Key: s3Key,
        ContentType: 'application/pdf',
        ContentLength: fileSize,
        Metadata: {
          'candidate-id': user.userId,
          'job-id': jobId,
          'company-id': companyId,
          'document-id': documentId,
          'original-filename': encodeURIComponent(fileName || 'resume.pdf')
        }
      });

      const uploadUrl = await signUrl(s3Client as unknown as S3Client, putCommand, { expiresIn: 300 });

      return successResponse({
        uploadUrl,
        s3Key,
        documentId,
        expiresInSeconds: 300
      });
    }

    // 2. POST /api/v1/applications (Step 3 - Submit Application with TransactWriteItems)
    if (method === 'POST' && path.endsWith('/applications')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'candidate:apply');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu nội dung nộp đơn (Request body empty)', 400);
      }

      const body = JSON.parse(event.body);
      const {
        jobId,
        cvSource = 'DIRECT_UPLOAD',
        cvId,
        versionId,
        documentId: rawDocumentId,
        s3Key: rawS3Key,
        candidateName,
        candidateEmail,
        candidatePhone,
        consentAi,
        consentTalentPool,
        cvName
      } = body;

      const isVaultSubmission = cvSource === 'VAULT_VERSION' || Boolean(cvId && versionId);

      if (!jobId) {
        return errorResponse('BAD_REQUEST', 'Thiếu thông tin bắt buộc: jobId', 400);
      }
      if (!isVaultSubmission && (!rawDocumentId || !rawS3Key)) {
        return errorResponse('BAD_REQUEST', 'Thiếu thông tin bắt buộc: jobId, documentId, hoặc s3Key', 400);
      }

      if (consentAi !== true) {
        return errorResponse(
          'BAD_REQUEST',
          'Ứng viên bắt buộc phải tích chọn đồng thuận xử lý dữ liệu và AI Screening theo quy định NĐ 356/2025 (BR-CONSENT-01).',
          400
        );
      }

      // Fetch Job Details for Denormalization
      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!jobRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      const job = jobRes.Item as Record<string, unknown>;
      const now = new Date().toISOString();
      const applicationId = `app_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

      let documentId = String(rawDocumentId || `doc_${Date.now()}`);
      let s3Key = String(rawS3Key || '');
      let headVersionId: string | undefined;
      let submittedCvSnapshot: Record<string, unknown> | undefined;
      let targetCvName = cvName || 'CV_Ung_Tuyen.pdf';

      if (isVaultSubmission) {
        if (!cvId || !versionId) {
          return errorResponse('BAD_REQUEST', 'Thiếu cvId hoặc versionId để nộp hồ sơ từ Kho CV.', 400);
        }

        const [cvRes, verRes] = await Promise.all([
          ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: `CV#${cvId}` } })),
          ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `CV#${cvId}`, SK: `VER#${versionId}` } }))
        ]);

        const cvItem = cvRes.Item as Record<string, unknown> | undefined;
        const verItem = verRes.Item as Record<string, unknown> | undefined;
        if (!cvItem || !verItem) {
          return errorResponse('NOT_FOUND', 'Không tìm thấy phiên bản CV được chọn trong Kho CV.', 404);
        }
        if (verItem.userId && verItem.userId !== user.userId && user.platformRole !== 'super_admin') {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền sử dụng phiên bản CV của người khác.', 403);
        }

        const sourcePdfKey = String(verItem.pdfS3Key || cvItem.originalS3Key || cvItem.s3Key || '');
        const immutablePdfS3Key = `submitted-snapshots/${String(job.companyId || 'general')}/${jobId}/${applicationId}.pdf`;
        s3Key = immutablePdfS3Key;
        targetCvName = cvName || `${String(cvItem.title || cvItem.fileName || 'CV')}_${versionId}.pdf`;

        const copyRes = await s3Client.send(
          new CopyObjectCommand({
            Bucket: bucketName,
            CopySource: `${bucketName}/${sourcePdfKey}`,
            Key: immutablePdfS3Key
          })
        );
        const copiedVersionId = String((copyRes as { VersionId?: string })?.VersionId || 'v1');

        if (typeof verItem.sanitizedTextS3Key === 'string' && verItem.sanitizedTextS3Key) {
          try {
            await s3Client.send(
              new CopyObjectCommand({
                Bucket: bucketName,
                CopySource: `${bucketName}/${verItem.sanitizedTextS3Key}`,
                Key: `verified/${applicationId}/sanitized.txt`
              })
            );
          } catch {
            // Non-fatal: pipeline will fallback to INITIAL OCR if sanitized.txt is absent
          }
        }

        submittedCvSnapshot = {
          sourceType: 'VAULT_VERSION',
          sourceCvId: cvId,
          sourceVersionId: versionId,
          sourceVersionType: verItem.versionType || 'ORIGINAL',
          immutablePdfS3Key,
          immutablePdfS3VersionId: copiedVersionId,
          sha256Hash: verItem.sha256Hash || '',
          frozenAt: now
        };
      } else {
        if (!/^doc_[a-zA-Z0-9_-]+$/.test(documentId)) {
          return errorResponse('BAD_REQUEST', 'Mã tài liệu (documentId) không hợp lệ.', 400);
        }
        const expectedS3Key = `quarantine/${job.companyId || 'general'}/${jobId}/${documentId}.pdf`;
        if (s3Key !== expectedS3Key) {
          return errorResponse(
            'BAD_REQUEST',
            'Đường dẫn tệp CV (s3Key) không khớp với khóa do hệ thống cấp.',
            400
          );
        }

        const MAX_FILE_SIZE = 5 * 1024 * 1024;
        try {
          const headRes = await s3Client.send(
            new HeadObjectCommand({
              Bucket: bucketName,
              Key: s3Key
            })
          );
          const headMeta = (headRes.Metadata as Record<string, string> | undefined) || {};
          if (headMeta['candidate-id'] && headMeta['candidate-id'] !== user.userId) {
            return errorResponse('FORBIDDEN', 'Tệp CV tải lên không thuộc quyền sở hữu của bạn.', 403);
          }
          const actualSize = typeof headRes.ContentLength === 'number' ? headRes.ContentLength : undefined;
          if (actualSize !== undefined && (actualSize <= 0 || actualSize > MAX_FILE_SIZE)) {
            await s3Client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: s3Key })).catch(() => undefined);
            return errorResponse(
              'BAD_REQUEST',
              'Dung lượng tệp CV phải lớn hơn 0 và không vượt quá 5MB (BR-DOC-01).',
              400
            );
          }
          headVersionId = headRes.VersionId as string | undefined;
        } catch {
          return errorResponse(
            'BAD_REQUEST',
            'Tệp CV chưa được tải lên S3 Quarantine. Vui lòng thử tải lên lại.',
            400
          );
        }
      }

      const targetStatus = 'SUBMITTED';
      const targetStatusMessage = 'Hồ sơ đã được tiếp nhận và chuyển thành công tới Bộ phận Tuyển dụng';
      const targetStatusDate = now.split('T')[0];

      const transactItems: Array<Record<string, unknown>> = [
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `APP#${applicationId}`,
              SK: 'METADATA',
              GSI1PK: `JOB#${jobId}`,
              GSI1SK: `SCORE#000#${applicationId}`,
              GSI2PK: `USER#${user.userId}`,
              GSI2SK: `APP#${now}`,
              entityType: 'APPLICATION',
              applicationId,
              jobId,
              jobTitle: job.title,
              companyId: job.companyId,
              companyName: job.companyName,
              candidateId: user.userId,
              candidateName: candidateName || user.fullName || 'Ứng viên',
              candidateEmail: candidateEmail || user.email,
              candidatePhone: candidatePhone || '',
              documentId,
              s3Key,
              cvName: targetCvName,
              ...(submittedCvSnapshot ? { submittedCvSnapshot } : {}),
              status: targetStatus,
              statusMessage: targetStatusMessage,
              statusDate: targetStatusDate,
              aiStatus: 'PENDING',
              aiScore: 0,
              matchLevel: 'PENDING',
              consentTalentPool: Boolean(consentTalentPool),
              submittedAt: now,
              updatedAt: now
            }
          }
        },
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `USER#${user.userId}`,
              SK: `ACTIVE_APP#${jobId}`,
              entityType: 'ACTIVE_APP_LOCK',
              applicationId,
              jobId,
              createdAt: now
            },
            ConditionExpression: 'attribute_not_exists(PK)'
          }
        },
        {
          Put: {
            TableName: tableName,
            Item: {
              PK: `USER#${user.userId}`,
              SK: `CONSENT#${now}#AI_SCREENING`,
              entityType: 'CONSENT_LOG',
              consentType: 'AI_SCREENING',
              jobId,
              grantedAt: now
            }
          }
        }
      ];

      if (isVaultSubmission && cvId && versionId) {
        transactItems.push({
          Update: {
            TableName: tableName,
            Key: { PK: `CV#${cvId}`, SK: `VER#${versionId}` },
            UpdateExpression: 'SET usedInApplicationCount = if_not_exists(usedInApplicationCount, :zero) + :one',
            ExpressionAttributeValues: { ':zero': 0, ':one': 1 }
          }
        });
      } else {
        transactItems.push({
          Put: {
            TableName: tableName,
            Item: {
              PK: `DOC#${documentId}`,
              SK: 'METADATA',
              entityType: 'DOC_POINTER',
              documentId,
              applicationId,
              jobId,
              companyId: job.companyId,
              s3Key,
              createdAt: now
            },
            ConditionExpression: 'attribute_not_exists(PK)'
          }
        });
      }

      // Execute TransactWriteItems to guarantee idempotency and anti-duplicate submission
      try {
        await ddb.send(
          new TransactWriteCommand({
            TransactItems: transactItems as never
          })
        );
      } catch (err: unknown) {
        const errorName = (err as { name?: string })?.name;
        if (errorName === 'TransactionCanceledException') {
          return errorResponse(
            'CONFLICT',
            'Bạn đã có một hồ sơ đang xử lý cho vị trí tuyển dụng này. Vui lòng rút đơn hiện tại trước nếu muốn nộp lại hồ sơ mới.',
            409
          );
        }
        throw err;
      }

      if (isVaultSubmission && stateMachineArn) {
        try {
          await sfnClient.send(
            new StartExecutionCommand({
              stateMachineArn,
              input: JSON.stringify({ mode: 'RESCORE', applicationId })
            })
          );
        } catch (sfnErr) {
          console.warn('[Vault Application SFN Warning]:', sfnErr);
        }
      }

      // Fallback if GuardDuty finished scanning before candidate clicked Submit (>65s)
      if (!isVaultSubmission && CV_QUEUE_URL) {
        try {
          const tagRes = await s3Client.send(
            new GetObjectTaggingCommand({
              Bucket: bucketName,
              Key: s3Key
            })
          );
          const tagSet = (tagRes.TagSet as Array<{ Key?: string; Value?: string }> | undefined) || [];
          const isClean = tagSet.some(
            (t) => t.Key === 'GuardDutyMalwareScanStatus' && t.Value === 'NO_THREATS_FOUND'
          );
          if (isClean) {
            await sqsClient.send(
              new SendMessageCommand({
                QueueUrl: CV_QUEUE_URL,
                MessageBody: JSON.stringify({
                  detail: {
                    scanStatus: 'COMPLETED',
                    s3ObjectDetails: {
                      bucketName,
                      objectKey: s3Key,
                      versionId: headVersionId || 'v1'
                    },
                    scanResultDetails: {
                      scanResultStatus: 'NO_THREATS_FOUND'
                    }
                  }
                })
              })
            );
          }
        } catch (fallbackErr) {
          console.warn('[GuardDuty Tag Fallback Warning]:', fallbackErr);
        }
      }

      await Promise.allSettled([
        publishNotificationEvent({
          eventType: 'APPLICATION_SUBMITTED',
          idempotencyKey: `app_submitted_${applicationId}`,
          recipientUserId: user.userId,
          recipientRole: 'candidate',
          recipientEmail: user.email,
          recipientName: candidateName,
          title: `Đã tiếp nhận hồ sơ: ${String(job.title || 'Vị trí tuyển dụng')}`,
          summary: `Hồ sơ ứng tuyển tại ${String(job.companyName || 'Doanh nghiệp')} đã được gửi thành công.`,
          body: `Hệ thống đã tiếp nhận hồ sơ (${targetCvName}) cho vị trí ${String(job.title || '')} tại ${String(job.companyName || '')}. Hồ sơ đang được quét bảo mật và chấm điểm AI tự động.`,
          category: 'APPLICATION',
          severity: 'SUCCESS',
          sendEmail: true,
          actionUrl: '/candidate',
          metadata: { applicationId, jobId, jobTitle: job.title, companyName: job.companyName }
        }),
        publishNotificationEvent({
          eventType: 'NEW_APPLICATION_RECEIVED',
          idempotencyKey: `new_app_${applicationId}`,
          recipientUserId: job.createdBy ? String(job.createdBy) : undefined,
          recipientRole: 'recruiter',
          companyId: String(job.companyId || ''),
          title: `Ứng viên mới nộp hồ sơ: ${String(job.title || '')}`,
          summary: `${candidateName} vừa ứng tuyển vào vị trí ${String(job.title || '')}.`,
          body: `Ứng viên ${candidateName} (${user.email}) vừa nộp tệp ${targetCvName} cho tin tuyển dụng ${String(job.title || '')}. Hệ thống AI đang phân tích mức độ phù hợp.`,
          category: 'APPLICATION',
          severity: 'INFO',
          sendEmail: true,
          actionUrl: `/recruiter/jobs/${jobId}/leaderboard`,
          metadata: { applicationId, jobId, jobTitle: job.title, candidateName }
        })
      ]);

      return successResponse(
        {
          applicationId,
          jobId,
          jobTitle: job.title,
          companyName: job.companyName,
          status: targetStatus,
          statusMessage: targetStatusMessage,
          statusDate: targetStatusDate,
          cvName: targetCvName,
          aiStatus: 'PENDING',
          submittedAt: now
        },
        undefined,
        201
      );
    }

    // 3. POST /api/v1/applications/{id}/withdraw (Candidate withdraws application)
    if (method === 'POST' && path.includes('/applications/') && path.endsWith('/withdraw')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole === 'candidate') {
        assertPermission(user, 'candidate:apply');
      } else if (user.platformRole !== 'super_admin') {
        throw new AuthError('Chỉ ứng viên hoặc quản trị viên cấp cao mới có thể rút đơn.', 403, 'FORBIDDEN');
      }
      const rawAppId = String(pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '');
      const applicationId = rawAppId.startsWith('app_') ? rawAppId : `app_${rawAppId}`;

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );

      if (!appRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }

      const app = appRes.Item;
      if (user.platformRole !== 'super_admin' && app.candidateId !== user.userId) {
        return errorResponse('FORBIDDEN', 'Bạn không có quyền rút đơn ứng tuyển này.', 403);
      }

      const currentStatus = String(app.status || '').toUpperCase();
      const nonWithdrawableStatuses = new Set([
        'INVITED',
        'ACCEPTED',
        'HIRED',
        'OFFERED',
        'REJECTED',
        'WITHDRAWN',
        'SHORTLISTED',
        'APPROVED',
        'DUYỆT HỒ SƠ'
      ]);
      if (nonWithdrawableStatuses.has(currentStatus)) {
        return errorResponse(
          'CONFLICT',
          `Không thể rút đơn khi hồ sơ đã ở trạng thái ${String(app.status)} (BR-STATE-02).`,
          409
        );
      }

      const now = new Date().toISOString();

      // Update status to WITHDRAWN and release active lock
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
          UpdateExpression: 'SET #st = :withdrawn, statusMessage = :msg, statusDate = :sdate, updatedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':withdrawn': 'WITHDRAWN',
            ':msg': 'Bạn đã chủ động rút đơn ứng tuyển cho vị trí này',
            ':sdate': now.split('T')[0],
            ':now': now
          }
        })
      );

      // Release active app lock so candidate can reapply if desired
      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: {
            PK: `USER#${user.userId}`,
            SK: `ACTIVE_APP#${app.jobId}`
          }
        })
      );

      await publishNotificationEvent({
        eventType: 'APPLICATION_WITHDRAWN',
        idempotencyKey: `app_withdrawn_${applicationId}_${now}`,
        recipientRole: 'recruiter',
        companyId: String(app.companyId || ''),
        title: `Ứng viên rút đơn ứng tuyển: ${String(app.jobTitle || '')}`,
        summary: `${String(app.candidateName || 'Ứng viên')} đã chủ động rút hồ sơ.`,
        body: `Ứng viên ${String(app.candidateName || '')} đã rút đơn ứng tuyển khỏi vị trí ${String(app.jobTitle || '')} vào lúc ${now}.`,
        category: 'APPLICATION',
        severity: 'WARNING',
        sendEmail: false,
        actionUrl: `/recruiter/jobs/${String(app.jobId || '')}/leaderboard`,
        metadata: { applicationId, jobId: app.jobId, jobTitle: app.jobTitle }
      });

      return successResponse({
        applicationId,
        status: 'WITHDRAWN',
        withdrawnAt: now
      });
    }

    // 4. GET /api/v1/applications/my (Candidate's applications history)
    if (method === 'GET' && path.endsWith('/applications/my')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'candidate:apply');

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI2',
          KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :appPrefix)',
          ExpressionAttributeValues: {
            ':upk': `USER#${user.userId}`,
            ':appPrefix': 'APP#'
          },
          ScanIndexForward: false
        })
      );

      return successResponse(res.Items || []);
    }

    // 5. GET /api/v1/jobs/{id}/applications (Recruiter views job applications sorted by score)
    if (method === 'GET' && path.includes('/jobs/') && path.endsWith('/applications')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'applications:read');

      const rawJobId = pathParams.id || path.split('/jobs/')[1]?.split('/')[0];
      const jobId = rawJobId.startsWith('job_') ? rawJobId : `job_${rawJobId}`;

      // Check job ownership
      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );

      if (!jobRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }

      assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :jpk AND begins_with(GSI1SK, :scorePrefix)',
          ExpressionAttributeValues: {
            ':jpk': `JOB#${jobId}`,
            ':scorePrefix': 'SCORE#'
          },
          ScanIndexForward: false // highest score first
        })
      );

      return successResponse(res.Items || []);
    }

    // 6. POST /api/v1/applications/{id}/cv-access-url or GET /api/v1/applications/{id}/cv-url
    if (
      (method === 'POST' && path.includes('/applications/') && path.endsWith('/cv-access-url')) ||
      (method === 'GET' && path.includes('/applications/') && path.endsWith('/cv-url'))
    ) {
      const user = await requireActiveAuth(event, ddb, tableName);
      const isCandidateGet = method === 'GET' && path.endsWith('/cv-url');
      if (user.platformRole === 'candidate' && isCandidateGet) {
        assertPermission(user, 'candidate:apply');
      } else {
        assertPermission(user, 'applications:read');
      }

      const rawAppId = pathParams.id || path.split('/applications/')[1]?.split('/')[0];
      const applicationId = rawAppId.startsWith('app_') ? rawAppId : `app_${rawAppId}`;

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );

      if (!appRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }

      const app = appRes.Item as Record<string, unknown>;
      if (user.platformRole === 'candidate') {
        if (!isCandidateGet || app.candidateId !== user.userId) {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền tải CV của đơn ứng tuyển này.', 403);
        }
      } else {
        assertCompanyAccess(user, String(app.companyId || ''));
        if (app.jobId) {
          const jobRes = await ddb.send(new GetCommand({
            TableName: tableName,
            Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
          }));
          if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
          assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);
        }
      }

      const grantId = `grant_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const now = new Date().toISOString();
      const sourceIp =
        event.requestContext?.identity?.sourceIp ||
        event.headers?.['x-forwarded-for']?.split(',')[0]?.trim() ||
        event.headers?.['X-Forwarded-For']?.split(',')[0]?.trim() ||
        'unknown';

      const getCommand = new GetObjectCommand({
        Bucket: bucketName,
        Key: String(app.s3Key || ''),
        ResponseContentDisposition: `inline; filename="${encodeURIComponent(String(app.candidateName || 'resume'))}.pdf"`
      });

      const downloadUrl = await signUrl(s3Client as unknown as S3Client, getCommand, { expiresIn: 300 });

      // Write immutable audit log record to DynamoDB (NFR-SEC-05)
      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            PK: `APP#${applicationId}`,
            SK: `ACCESS_LOG#${now}#${user.userId}`,
            entityType: 'CV_ACCESS_LOG',
            applicationId,
            recruiterId: user.userId,
            recruiterEmail: user.email,
            sourceIp,
            companyId: app.companyId,
            action: 'PRESIGNED_GET_ISSUED',
            grantId,
            timestamp: now,
            expire_at: Math.floor(Date.now() / 1000) + (180 * 86400) // TTL 180 days
          }
        })
      );

      // Auto-transition status in DynamoDB to VIEWED if currently SUBMITTED
      if (app.status === 'SUBMITTED' || app.status === 'Tiếp nhận') {
        try {
          await ddb.send(
            new UpdateCommand({
              TableName: tableName,
              Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
              UpdateExpression: 'SET #st = :viewed, statusMessage = :msg, statusDate = :sdate, updatedAt = :now',
              ExpressionAttributeNames: { '#st': 'status' },
              ExpressionAttributeValues: {
                ':viewed': 'VIEWED',
                ':msg': 'NTD đã xem CV. CloudJob đã nhắc NTD phản hồi CV của bạn',
                ':sdate': now.split('T')[0],
                ':now': now
              }
            })
          );
        } catch (updateErr) {
          console.warn('[CV Access status update warning]:', updateErr);
        }
      }

      return successResponse({
        downloadUrl,
        fileName: `${app.candidateName || 'resume'}.pdf`,
        expiresInSeconds: 300,
        grantId
      });
    }

    // 7. PATCH /api/v1/applications/{id}/status (Update Application Status in DynamoDB)
    if (method === 'PATCH' && path.includes('/applications/') && path.endsWith('/status')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      const rawAppId = String(pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '');
      const applicationId = rawAppId.startsWith('app_') ? rawAppId : `app_${rawAppId}`;

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu cập nhật trạng thái', 400);
      }

      const body = JSON.parse(event.body);
      const { status: targetStatus, statusMessage, statusDate } = body;

      if (!targetStatus) {
        return errorResponse('BAD_REQUEST', 'Trường status là bắt buộc', 400);
      }

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );

      if (!appRes.Item) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }

      const app = appRes.Item;
      if (user.platformRole === 'candidate') {
        assertPermission(user, 'candidate:apply');
        if (app.candidateId !== user.userId || (targetStatus !== 'WITHDRAWN' && targetStatus !== 'Đã rút đơn')) {
          return errorResponse('FORBIDDEN', 'Ứng viên chỉ có thể rút đơn ứng tuyển của chính mình.', 403);
        }
        const currentStatus = String(app.status || '').toUpperCase();
        const nonWithdrawableStatuses = new Set([
          'INVITED',
          'ACCEPTED',
          'HIRED',
          'OFFERED',
          'REJECTED',
          'WITHDRAWN',
          'SHORTLISTED',
          'APPROVED',
          'DUYỆT HỒ SƠ'
        ]);
        if (nonWithdrawableStatuses.has(currentStatus)) {
          return errorResponse(
            'CONFLICT',
            `Không thể rút đơn khi hồ sơ đã ở trạng thái ${String(app.status)} (BR-STATE-02).`,
            409
          );
        }
      } else if (user.platformRole === 'recruiter') {
        assertPermission(user, 'applications:decide');
        assertCompanyAccess(user, String(app.companyId || ''));
        if (app.jobId) {
          const jobRes = await ddb.send(new GetCommand({
            TableName: tableName,
            Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
          }));
          if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
          assertJobOwnership(user, jobRes.Item as Record<string, unknown>);
        }
      } else if (user.platformRole !== 'super_admin') {
        throw new AuthError('Không có quyền cập nhật trạng thái hồ sơ ứng tuyển.', 403, 'FORBIDDEN');
      }

      const now = new Date().toISOString();
      const sdate = statusDate || now.split('T')[0];

      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
          UpdateExpression: 'SET #st = :status, statusMessage = :msg, statusDate = :sdate, updatedAt = :now',
          ExpressionAttributeNames: { '#st': 'status' },
          ExpressionAttributeValues: {
            ':status': targetStatus,
            ':msg': statusMessage || `Trạng thái hồ sơ đã cập nhật: ${targetStatus}`,
            ':sdate': sdate,
            ':now': now
          }
        })
      );

      // Release active app lock if withdrawing
      if (targetStatus === 'WITHDRAWN' || targetStatus === 'Đã rút đơn') {
        await ddb.send(
          new DeleteCommand({
            TableName: tableName,
            Key: {
              PK: `USER#${app.candidateId}`,
              SK: `ACTIVE_APP#${app.jobId}`
            }
          })
        );
      }

      // Send SES email notification on Interview Invite or Rejection (non-blocking)
      let emailSent = false;
      const upperStatus = String(targetStatus).trim().toUpperCase();
      if (app.candidateEmail && app.candidateId !== 'ANONYMIZED_USER') {
        const isInvite = ['INVITED', 'SHORTLISTED', 'APPROVED', 'DUYỆT HỒ SƠ'].includes(upperStatus);
        const isReject = ['REJECTED', 'CHƯA PHÙ HỢP'].includes(upperStatus);
        if (isInvite || isReject) {
          const tpl = isInvite
            ? buildInterviewInviteEmail({
                candidateName: String(app.candidateName || 'Ứng viên'),
                jobTitle: String(app.jobTitle || 'Vị trí tuyển dụng'),
                companyName: String(app.companyName || 'Doanh nghiệp'),
                statusMessage: statusMessage || undefined
              })
            : buildRejectionEmail({
                candidateName: String(app.candidateName || 'Ứng viên'),
                jobTitle: String(app.jobTitle || 'Vị trí tuyển dụng'),
                companyName: String(app.companyName || 'Doanh nghiệp'),
                statusMessage: statusMessage || undefined
              });
          const mailRes = await sendTemplatedEmail({
            to: String(app.candidateEmail),
            subject: tpl.subject,
            html: tpl.html,
            text: tpl.text,
            applicationId
          });
          emailSent = mailRes.sent;
        }
      }

      if (app.candidateId && app.candidateId !== 'ANONYMIZED_USER') {
        const isInvite = ['INVITED', 'SHORTLISTED', 'APPROVED', 'DUYỆT HỒ SƠ'].includes(upperStatus);
        const isReject = ['REJECTED', 'CHƯA PHÙ HỢP'].includes(upperStatus);
        const isViewedOnly = upperStatus === 'VIEWED';
        await publishNotificationEvent({
          eventType: isInvite ? 'INTERVIEW_INVITED' : 'APPLICATION_STATUS_CHANGED',
          idempotencyKey: `app_status_${applicationId}_${upperStatus}_${now}`,
          recipientUserId: String(app.candidateId),
          recipientRole: 'candidate',
          recipientEmail: app.candidateEmail ? String(app.candidateEmail) : undefined,
          recipientName: app.candidateName ? String(app.candidateName) : undefined,
          title: isInvite
            ? `Mời phỏng vấn: ${String(app.jobTitle || '')}`
            : `Cập nhật trạng thái hồ sơ: ${String(app.jobTitle || '')}`,
          summary: statusMessage || `Trạng thái hồ sơ tại ${String(app.companyName || 'Doanh nghiệp')}: ${targetStatus}`,
          body: isInvite
            ? `Hồ sơ của bạn cho vị trí ${String(app.jobTitle || '')} tại ${String(app.companyName || '')} đã vượt qua vòng sơ loại. ${statusMessage || 'Vui lòng chú ý email trong vòng 2-3 ngày tới để nắm thông tin về buổi phỏng vấn.'}`
            : `Hồ sơ ứng tuyển vị trí ${String(app.jobTitle || '')} tại ${String(app.companyName || '')} đã được cập nhật trạng thái: ${statusMessage || targetStatus}.`,
          category: isInvite ? 'INTERVIEW' : 'APPLICATION',
          severity: isInvite ? 'SUCCESS' : isReject ? 'WARNING' : 'INFO',
          sendEmail: !isViewedOnly && !isInvite && !isReject,
          actionUrl: '/candidate',
          metadata: { applicationId, jobId: app.jobId, status: targetStatus, companyName: app.companyName }
        });
      }

      return successResponse({
        applicationId,
        status: targetStatus,
        statusMessage: statusMessage || `Trạng thái hồ sơ đã cập nhật: ${targetStatus}`,
        statusDate: sdate,
        updatedAt: now,
        emailSent
      });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[ApplicationsHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý hồ sơ ứng tuyển',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleApplications(event);
};

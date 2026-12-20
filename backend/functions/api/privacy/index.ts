import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import { requireActiveAuth, assertPermission, AuthError } from '../../../shared/tenant-guard.js';
import { logInfo } from '../../../shared/logger.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';

export type ConsentPurpose = 'TALENT_POOL' | 'EMAIL_NOTIFICATIONS' | 'AI_IMPROVEMENT';
export type ConsentStatus = 'GRANTED' | 'REVOKED';

export interface PrivacyDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
}

const VALID_PURPOSES: ConsentPurpose[] = ['TALENT_POOL', 'EMAIL_NOTIFICATIONS', 'AI_IMPROVEMENT'];

export async function handlePrivacy(
  event: APIGatewayProxyEvent,
  deps: PrivacyDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';

  try {
    // 1. GET /api/v1/privacy/consents
    if (method === 'GET' && path.endsWith('/privacy/consents')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole !== 'super_admin') assertPermission(user, 'candidate:privacy');

      const [userProfileRes, userLegacyRes, consentRes, dsrRes] = await Promise.all([
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' }
          })
        ),
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `USER#${user.userId}`, SK: 'METADATA' }
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: {
              ':pk': `USER#${user.userId}`,
              ':prefix': 'CONSENT#'
            },
            ScanIndexForward: false
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: {
              ':pk': `USER#${user.userId}`,
              ':prefix': 'DSR#'
            },
            ScanIndexForward: false
          })
        )
      ]);

      const profile = ((userProfileRes.Item || userLegacyRes.Item || {}) as Record<string, unknown>);
      return successResponse({
        consents: {
          talentPool: profile.consentTalentPool !== false,
          emailNotifications: profile.consentEmailNotifications !== false,
          aiImprovement: profile.consentAiImprovement === true
        },
        consentHistory: consentRes.Items || [],
        dsrRequests: dsrRes.Items || []
      });
    }

    // 2. POST /api/v1/privacy/consent
    if (method === 'POST' && path.endsWith('/privacy/consent')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole !== 'super_admin') assertPermission(user, 'candidate:privacy');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu cập nhật quyền đồng ý', 400);
      }

      const body = JSON.parse(event.body) as Record<string, unknown>;
      const purpose = String(body.purpose || '').toUpperCase() as ConsentPurpose;
      const status = String(body.status || '').toUpperCase() as ConsentStatus;
      const termsVersion = String(body.termsVersion || 'v1.0');

      if (!VALID_PURPOSES.includes(purpose)) {
        return errorResponse('BAD_REQUEST', `Mục đích consent không hợp lệ: ${purpose}`, 400);
      }
      if (status !== 'GRANTED' && status !== 'REVOKED') {
        return errorResponse('BAD_REQUEST', 'Trạng thái consent phải là GRANTED hoặc REVOKED', 400);
      }

      const now = new Date().toISOString();
      const granted = status === 'GRANTED';
      const attrMap: Record<ConsentPurpose, string> = {
        TALENT_POOL: 'consentTalentPool',
        EMAIL_NOTIFICATIONS: 'consentEmailNotifications',
        AI_IMPROVEMENT: 'consentAiImprovement'
      };
      const attrName = attrMap[purpose];

      await Promise.all([
        ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              PK: `USER#${user.userId}`,
              SK: `CONSENT#${now}#${purpose}`,
              entityType: 'CONSENT_LOG',
              userId: user.userId,
              purpose,
              status,
              termsVersion,
              grantedAt: now
            }
          })
        ),
        ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' },
            UpdateExpression: `SET ${attrName} = :val, updatedAt = :now`,
            ExpressionAttributeValues: {
              ':val': granted,
              ':now': now
            }
          })
        )
      ]);

      let removedFromPools = 0;
      if (purpose === 'TALENT_POOL' && status === 'REVOKED') {
        const poolLinksRes = await ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :compPrefix)',
            ExpressionAttributeValues: {
              ':upk': `USER#${user.userId}`,
              ':compPrefix': 'COMPANY#'
            }
          })
        );
        const items = (poolLinksRes.Items as Array<Record<string, unknown>>) || [];
        await Promise.all(
          items.map((item) =>
            ddb.send(
              new DeleteCommand({
                TableName: tableName,
                Key: { PK: String(item.PK), SK: String(item.SK) }
              })
            )
          )
        );
        removedFromPools = items.length;
      }

      logInfo('PRIVACY_CONSENT_UPDATED', {
        userId: user.userId,
        purpose,
        status,
        removedFromPools
      });

      return successResponse({
        purpose,
        status,
        removedFromPools,
        updatedAt: now,
        message:
          purpose === 'TALENT_POOL' && status === 'REVOKED'
            ? 'Đã thu hồi sự đồng thuận thành công. Hồ sơ của bạn đã được gỡ bỏ khỏi kho tài năng của các nhà tuyển dụng.'
            : 'Đã cập nhật tùy chọn quyền riêng tư thành công.'
      });
    }

    // 3. GET /api/v1/privacy/export-data
    if (method === 'GET' && path.endsWith('/privacy/export-data')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole !== 'super_admin') assertPermission(user, 'candidate:privacy');

      const [userProfileRes, userLegacyRes, cvsRes, consentsRes, appsRes] = await Promise.all([
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' }
          })
        ),
        ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `USER#${user.userId}`, SK: 'METADATA' }
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: { ':pk': `USER#${user.userId}`, ':prefix': 'CV#' }
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: { ':pk': `USER#${user.userId}`, ':prefix': 'CONSENT#' },
            ScanIndexForward: false
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :upk AND begins_with(GSI2SK, :prefix)',
            ExpressionAttributeValues: { ':upk': `USER#${user.userId}`, ':prefix': 'APP#' },
            ScanIndexForward: false
          })
        )
      ]);

      const profile = ((userProfileRes.Item || userLegacyRes.Item || {}) as Record<string, unknown>);
      const applications = ((appsRes.Items as Array<Record<string, unknown>>) || []).map((a) => ({
        applicationId: a.applicationId,
        jobId: a.jobId,
        jobTitle: a.jobTitle,
        companyName: a.companyName,
        status: a.status,
        aiStatus: a.aiStatus,
        aiScore: a.aiScore,
        matchLevel: a.matchLevel,
        cvName: a.cvName,
        submittedAt: a.submittedAt
      }));

      return successResponse({
        userProfile: {
          userId: user.userId,
          fullName: profile.fullName || user.fullName || '',
          email: profile.email || user.email,
          phone: profile.phone || '',
          headline: profile.headline || '',
          skills: profile.skills || []
        },
        applications,
        cvVault: cvsRes.Items || [],
        consentHistory: consentsRes.Items || [],
        exportedAt: new Date().toISOString()
      });
    }

    // 4. POST /api/v1/privacy/delete-account
    if (method === 'POST' && path.endsWith('/privacy/delete-account')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      if (user.platformRole !== 'super_admin') assertPermission(user, 'candidate:privacy');

      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const confirmationText = String(body.confirmationText || '').trim();
      const reason = String(body.reason || 'Người dùng yêu cầu xóa dữ liệu cá nhân theo quyền DSR.').trim();

      if (confirmationText !== 'XAC NHAN XOA TAI KHOAN') {
        return errorResponse(
          'BAD_REQUEST',
          'Chuỗi xác nhận không hợp lệ. Vui lòng nhập chính xác: XAC NHAN XOA TAI KHOAN',
          400
        );
      }

      const now = new Date().toISOString();
      const requestId = `dsr_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const claims = (event.requestContext?.authorizer?.claims || {}) as Record<string, unknown>;
      const cognitoUsername = String(claims['cognito:username'] || claims.username || user.email || user.userId);

      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: `DSR#${requestId}`,
                  SK: 'METADATA',
                  GSI1PK: 'DSR#ALL',
                  GSI1SK: `STATUS#PENDING_APPROVAL#${now}`,
                  entityType: 'DSR_REQUEST',
                  requestId,
                  userId: user.userId,
                  userEmail: user.email,
                  userName: user.fullName || user.email,
                  cognitoUsername,
                  reason,
                  status: 'PENDING_APPROVAL',
                  requestedAt: now
                }
              }
            },
            {
              Put: {
                TableName: tableName,
                Item: {
                  PK: `USER#${user.userId}`,
                  SK: `DSR#${requestId}`,
                  entityType: 'USER_DSR_COPY',
                  requestId,
                  status: 'PENDING_APPROVAL',
                  reason,
                  requestedAt: now
                }
              }
            }
          ]
        })
      );

      logInfo('DSR_DELETE_REQUEST_CREATED', { userId: user.userId, requestId });

      await publishNotificationEvent({
        eventType: 'DSR_REQUEST_CREATED',
        idempotencyKey: `dsr_created_${requestId}`,
        recipientRole: 'admin',
        title: `Yêu cầu xóa dữ liệu cá nhân mới (${requestId})`,
        summary: `Tài khoản ${user.email} vừa gửi yêu cầu thực thi quyền xóa dữ liệu DSR.`,
        body: `Người dùng ${user.email} (${user.userId}) đã gửi yêu cầu xóa và ẩn danh hóa dữ liệu cá nhân theo NĐ 13/2023/NĐ-CP. Lý do: ${reason}.`,
        category: 'SYSTEM',
        severity: 'WARNING',
        sendEmail: true,
        mandatory: true,
        actionUrl: '/admin',
        metadata: { requestId, userId: user.userId, userEmail: user.email, reason }
      });

      return successResponse(
        {
          requestId,
          status: 'PENDING_APPROVAL',
          requestedAt: now,
          message:
            'Yêu cầu xóa tài khoản đã được tiếp nhận và chuyển tới Quản trị viên phê duyệt theo quy trình DSR Anonymization.'
        },
        undefined,
        202
      );
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[PrivacyHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý yêu cầu quyền riêng tư',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handlePrivacy(event);
};

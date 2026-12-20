import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import { requireActiveAuth, AuthError } from '../../../shared/tenant-guard.js';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences
} from '../../../shared/notifications/types.js';

export interface NotificationsDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
}

export async function handleNotifications(
  event: APIGatewayProxyEvent,
  deps: NotificationsDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    const user = await requireActiveAuth(event, ddb, tableName);

    // 1. GET /api/v1/notifications/preferences
    if (method === 'GET' && path.endsWith('/notifications/preferences')) {
      const res = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `USER#${user.userId}`, SK: 'NOTIF_PREFS' }
        })
      );
      const raw = (res.Item as Record<string, unknown> | undefined) || {};
      const prefs: NotificationPreferences = {
        emailEnabled:
          typeof raw.emailEnabled === 'boolean'
            ? raw.emailEnabled
            : DEFAULT_NOTIFICATION_PREFERENCES.emailEnabled,
        inAppEnabled:
          typeof raw.inAppEnabled === 'boolean'
            ? raw.inAppEnabled
            : DEFAULT_NOTIFICATION_PREFERENCES.inAppEnabled,
        channels: {
          ...DEFAULT_NOTIFICATION_PREFERENCES.channels,
          ...((raw.channels as Record<string, boolean>) || {})
        },
        updatedAt: raw.updatedAt ? String(raw.updatedAt) : undefined
      };
      return successResponse(prefs);
    }

    // 2. PUT /api/v1/notifications/preferences
    if (method === 'PUT' && path.endsWith('/notifications/preferences')) {
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const inChannels = (body.channels as Record<string, unknown>) || {};
      const now = new Date().toISOString();

      const item = {
        PK: `USER#${user.userId}`,
        SK: 'NOTIF_PREFS',
        entityType: 'NOTIFICATION_PREFERENCES',
        userId: user.userId,
        emailEnabled:
          typeof body.emailEnabled === 'boolean'
            ? body.emailEnabled
            : DEFAULT_NOTIFICATION_PREFERENCES.emailEnabled,
        inAppEnabled:
          typeof body.inAppEnabled === 'boolean'
            ? body.inAppEnabled
            : DEFAULT_NOTIFICATION_PREFERENCES.inAppEnabled,
        channels: {
          applicationUpdates:
            typeof inChannels.applicationUpdates === 'boolean'
              ? inChannels.applicationUpdates
              : DEFAULT_NOTIFICATION_PREFERENCES.channels.applicationUpdates,
          interviewAlerts:
            typeof inChannels.interviewAlerts === 'boolean'
              ? inChannels.interviewAlerts
              : DEFAULT_NOTIFICATION_PREFERENCES.channels.interviewAlerts,
          jobModeration:
            typeof inChannels.jobModeration === 'boolean'
              ? inChannels.jobModeration
              : DEFAULT_NOTIFICATION_PREFERENCES.channels.jobModeration,
          systemAlerts:
            typeof inChannels.systemAlerts === 'boolean'
              ? inChannels.systemAlerts
              : DEFAULT_NOTIFICATION_PREFERENCES.channels.systemAlerts
        },
        updatedAt: now
      };

      await ddb.send(new PutCommand({ TableName: tableName, Item: item }));
      return successResponse({
        emailEnabled: item.emailEnabled,
        inAppEnabled: item.inAppEnabled,
        channels: item.channels,
        updatedAt: item.updatedAt
      });
    }

    // 3. PATCH /api/v1/notifications/read-all
    if (method === 'PATCH' && path.endsWith('/notifications/read-all')) {
      const unreadRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: { ':pk': `NOTIF_UNREAD#${user.userId}` }
        })
      );

      const now = new Date().toISOString();
      const items = (unreadRes.Items as Array<Record<string, unknown>>) || [];
      await Promise.all(
        items.map((item) =>
          ddb.send(
            new UpdateCommand({
              TableName: tableName,
              Key: { PK: String(item.PK), SK: String(item.SK) },
              UpdateExpression: 'SET isRead = :true, readAt = :now REMOVE GSI1PK, GSI1SK',
              ExpressionAttributeValues: { ':true': true, ':now': now }
            })
          )
        )
      );

      return successResponse({ markedCount: items.length, readAt: now });
    }

    // 4. PATCH /api/v1/notifications/{id}/read
    if (method === 'PATCH' && path.includes('/notifications/') && path.endsWith('/read')) {
      const notificationId = decodeURIComponent(
        pathParams.id || path.split('/notifications/')[1]?.split('/')[0] || ''
      );
      if (!notificationId) {
        return errorResponse('BAD_REQUEST', 'Thiếu mã thông báo.', 400);
      }

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': `NOTIF#${user.userId}` },
          ScanIndexForward: false,
          Limit: 100
        })
      );
      const found = ((res.Items as Array<Record<string, unknown>>) || []).find(
        (item) => item.notificationId === notificationId
      );
      if (!found) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy thông báo.', 404);
      }

      const now = new Date().toISOString();
      await ddb.send(
        new UpdateCommand({
          TableName: tableName,
          Key: { PK: String(found.PK), SK: String(found.SK) },
          UpdateExpression: 'SET isRead = :true, readAt = :now REMOVE GSI1PK, GSI1SK',
          ExpressionAttributeValues: { ':true': true, ':now': now }
        })
      );

      return successResponse({ notificationId, isRead: true, readAt: now });
    }

    // 5. GET /api/v1/notifications/{id}
    if (method === 'GET' && path.includes('/notifications/') && !path.endsWith('/notifications')) {
      const notificationId = decodeURIComponent(
        pathParams.id || path.split('/notifications/')[1]?.split('/')[0] || ''
      );
      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          ExpressionAttributeValues: { ':pk': `NOTIF#${user.userId}` },
          ScanIndexForward: false,
          Limit: 100
        })
      );
      const found = ((res.Items as Array<Record<string, unknown>>) || []).find(
        (item) => item.notificationId === notificationId
      );
      if (!found) {
        return errorResponse('NOT_FOUND', 'Không tìm thấy thông báo.', 404);
      }
      return successResponse(found);
    }

    // 6. GET /api/v1/notifications
    if (method === 'GET' && path.endsWith('/notifications')) {
      const qp = event.queryStringParameters || {};
      const limit = Math.min(Math.max(parseInt(qp.limit || '20', 10), 1), 100);
      const unreadOnly = qp.unreadOnly === 'true';
      const category = String(qp.category || '').toUpperCase();

      let exclusiveStartKey: Record<string, unknown> | undefined;
      if (qp.cursor) {
        try {
          exclusiveStartKey = JSON.parse(Buffer.from(qp.cursor, 'base64').toString('utf8'));
        } catch {
          return errorResponse('BAD_REQUEST', 'Con trỏ phân trang không hợp lệ.', 400);
        }
      }

      const [listRes, countRes] = await Promise.all([
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            ...(unreadOnly ? { IndexName: 'GSI1' } : {}),
            KeyConditionExpression: unreadOnly ? 'GSI1PK = :pk' : 'PK = :pk',
            ExpressionAttributeValues: {
              ':pk': unreadOnly ? `NOTIF_UNREAD#${user.userId}` : `NOTIF#${user.userId}`
            },
            ScanIndexForward: false,
            Limit: category && category !== 'ALL' ? limit * 2 : limit,
            ExclusiveStartKey: exclusiveStartKey
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            IndexName: 'GSI1',
            KeyConditionExpression: 'GSI1PK = :pk',
            ExpressionAttributeValues: { ':pk': `NOTIF_UNREAD#${user.userId}` },
            Select: 'COUNT'
          })
        )
      ]);

      let items = (listRes.Items as Array<Record<string, unknown>>) || [];
      if (category && category !== 'ALL') {
        items = items.filter((item) => item.category === category);
      }

      const nextCursor = listRes.LastEvaluatedKey
        ? Buffer.from(JSON.stringify(listRes.LastEvaluatedKey)).toString('base64')
        : null;

      return successResponse({
        items: items.slice(0, limit),
        unreadCount: countRes.Count || 0,
        nextCursor
      });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[NotificationsHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý thông báo.',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleNotifications(event);
};

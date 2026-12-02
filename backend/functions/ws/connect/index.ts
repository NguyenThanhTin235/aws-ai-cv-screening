import type { APIGatewayProxyWebsocketEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';

const USER_POOL_ID = process.env.USER_POOL_ID || '';
const USER_POOL_CLIENT_ID = process.env.USER_POOL_CLIENT_ID || '';

// Initialize outside handler to reuse cached JWKS across warm invocations
const verifier =
  USER_POOL_ID && USER_POOL_CLIENT_ID
    ? CognitoJwtVerifier.create({
        userPoolId: USER_POOL_ID,
        tokenUse: 'id',
        clientId: USER_POOL_CLIENT_ID
      })
    : null;

export const handler = async (
  event: APIGatewayProxyWebsocketEventV2
): Promise<APIGatewayProxyResultV2> => {
  const connectionId = event.requestContext?.connectionId;
  const queryParams = (event as unknown as { queryStringParameters?: Record<string, string> })
    .queryStringParameters;
  const token = queryParams?.token;

  if (!connectionId || !token || !verifier) {
    return { statusCode: 401, body: 'Unauthorized' };
  }

  try {
    const payload = await verifier.verify(token);
    const userId = String(payload.sub || '');
    const rawGroups: unknown = payload['cognito:groups'];
    const groups: string[] = Array.isArray(rawGroups)
      ? rawGroups.map(String)
      : typeof rawGroups === 'string'
      ? rawGroups.split(',').map((g: string) => g.trim()).filter(Boolean)
      : [];

    let role: 'admin' | 'recruiter' | 'candidate' = 'candidate';
    if (groups.includes('admin') || payload['custom:role'] === 'admin') {
      role = 'admin';
    } else if (groups.includes('recruiter') || payload['custom:role'] === 'recruiter') {
      role = 'recruiter';
    }

    const companyId = typeof payload['custom:company_id'] === 'string' ? payload['custom:company_id'] : '';
    const nowSec = Math.floor(Date.now() / 1000);
    const connectedAt = new Date().toISOString();

    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: {
          PK: `WSCONN#${connectionId}`,
          SK: 'METADATA',
          GSI2PK: `WSUSER#${userId}`,
          GSI2SK: `CONN#${connectionId}`,
          entityType: 'WS_CONNECTION',
          connectionId,
          userId,
          role,
          companyId,
          connectedAt,
          expire_at: nowSec + 4 * 3600 // 4h TTL
        }
      })
    );

    if (role === 'recruiter' && companyId) {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: {
            PK: `WSCONN_COMP#${connectionId}`,
            SK: 'METADATA',
            GSI2PK: `WSCOMP#${companyId}`,
            GSI2SK: `CONN#${connectionId}`,
            entityType: 'WS_CONNECTION',
            connectionId,
            userId,
            role,
            companyId,
            connectedAt,
            expire_at: nowSec + 4 * 3600
          }
        })
      );
    }

    return { statusCode: 200, body: 'Connected' };
  } catch (err) {
    console.warn('[WS Connect Auth Failed]:', err);
    return { statusCode: 401, body: 'Unauthorized' };
  }
};

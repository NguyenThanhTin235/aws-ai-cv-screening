import type { APIGatewayProxyWebsocketEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { isAdminPlatformRole } from '../../../shared/rbac/permissions.js';
import { normalizePlatformRole } from '../../../shared/tenant-guard.js';

const USER_POOL_ID = process.env.USER_POOL_ID || '';
const USER_POOL_CLIENT_ID = process.env.USER_POOL_CLIENT_ID || '';

// Initialize outside handler to reuse cached JWKS across warm invocations
const defaultVerifier =
  USER_POOL_ID && USER_POOL_CLIENT_ID
    ? CognitoJwtVerifier.create({
        userPoolId: USER_POOL_ID,
        tokenUse: 'id',
        clientId: USER_POOL_CLIENT_ID
      })
    : null;

export interface ConnectDeps {
  docClient?: { send: (command: unknown) => Promise<Record<string, unknown>> };
  verifier?: { verify: (token: string) => Promise<Record<string, unknown>> } | null;
  tableName?: string;
}

export async function handleConnect(
  event: APIGatewayProxyWebsocketEventV2,
  deps: ConnectDeps = {}
): Promise<APIGatewayProxyResultV2> {
  const connectionId = event.requestContext?.connectionId;
  const queryParams = (event as unknown as { queryStringParameters?: Record<string, string> })
    .queryStringParameters;
  const token = queryParams?.token;
  const verifier = deps.verifier !== undefined ? deps.verifier : (defaultVerifier as ConnectDeps['verifier']);

  if (!connectionId || !token || !verifier) {
    return { statusCode: 401, body: 'Unauthorized' };
  }

  try {
    const ddb = deps.docClient || (docClient as unknown as NonNullable<ConnectDeps['docClient']>);
    const tableName = deps.tableName || TABLE_NAME;
    const payload = await verifier.verify(token);
    const userId = String(payload.sub || '');
    const rawGroups: unknown = payload['cognito:groups'];
    const groups: string[] = Array.isArray(rawGroups)
      ? rawGroups.map(String)
      : typeof rawGroups === 'string'
      ? rawGroups.split(',').map((g: string) => g.trim()).filter(Boolean)
      : [];

    const profileRes = await ddb.send(
      new GetCommand({
        TableName: tableName,
        Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
      })
    );
    const profile = profileRes?.Item as Record<string, unknown> | undefined;
    if (profile) {
      if (typeof profile.accountStatus === 'string' && profile.accountStatus !== 'ACTIVE') {
        return { statusCode: 401, body: 'Unauthorized' };
      }
      const tokenVerRaw = payload['custom:token_version'];
      const tokenVer = tokenVerRaw !== undefined ? Number(tokenVerRaw) : undefined;
      const liveTokenVer = Number(profile.tokenVersion || 1);
      if (tokenVer !== undefined && Number.isFinite(tokenVer) && Number.isFinite(liveTokenVer) && liveTokenVer > tokenVer) {
        return { statusCode: 401, body: 'Unauthorized' };
      }
    }

    const platformCandidates = [
      profile?.platformRole,
      payload['custom:platform_role'],
      payload['custom:role'],
      ...groups
    ];
    let role: 'admin' | 'recruiter' | 'candidate' = 'candidate';
    for (const candidate of platformCandidates) {
      const normalized = normalizePlatformRole(candidate);
      if (normalized && isAdminPlatformRole(normalized)) {
        role = 'admin';
        break;
      }
      if (normalized === 'recruiter') {
        role = 'recruiter';
      }
    }

    const companyId =
      typeof profile?.companyId === 'string' && profile.companyId
        ? profile.companyId
        : typeof payload['custom:company_id'] === 'string'
        ? payload['custom:company_id']
        : '';
    const nowSec = Math.floor(Date.now() / 1000);
    const connectedAt = new Date().toISOString();

    await ddb.send(
      new PutCommand({
        TableName: tableName,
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
      await ddb.send(
        new PutCommand({
          TableName: tableName,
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
}

export const handler = (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> =>
  handleConnect(event);

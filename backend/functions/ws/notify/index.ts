import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand
} from '@aws-sdk/client-apigatewaymanagementapi';
import { DeleteCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';

export interface NotifyEvent {
  applicationId: string;
  jobId?: string;
  candidateId?: string;
  companyId?: string;
  aiStatus: string;
  aiScore?: number;
  matchLevel?: string;
}

const WS_API_ENDPOINT = process.env.WS_API_ENDPOINT || '';

async function queryConnections(gsi2Pk: string): Promise<string[]> {
  if (!gsi2Pk) return [];
  const res = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :connPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi2Pk,
        ':connPrefix': 'CONN#'
      }
    })
  );
  return (res.Items || [])
    .map((item) => String(item.connectionId || ''))
    .filter(Boolean);
}

export const handler = async (event: NotifyEvent) => {
  if (!WS_API_ENDPOINT || !event.applicationId) {
    return { sent: 0, failed: 0, cleaned: 0, skipped: true };
  }

  try {
    const client = new ApiGatewayManagementApiClient({ endpoint: WS_API_ENDPOINT });
    const targets = new Set<string>();

    const [candConns, compConns] = await Promise.all([
      event.candidateId ? queryConnections(`WSUSER#${event.candidateId}`) : Promise.resolve([]),
      event.companyId ? queryConnections(`WSCOMP#${event.companyId}`) : Promise.resolve([])
    ]);

    candConns.forEach((c) => targets.add(c));
    compConns.forEach((c) => targets.add(c));

    if (targets.size === 0) {
      return { sent: 0, failed: 0, cleaned: 0 };
    }

    const payload = JSON.stringify({
      type: 'APPLICATION_AI_STATUS',
      applicationId: event.applicationId,
      jobId: event.jobId || '',
      aiStatus: event.aiStatus,
      ...(typeof event.aiScore === 'number' ? { aiScore: event.aiScore } : {}),
      ...(event.matchLevel ? { matchLevel: event.matchLevel } : {}),
      at: new Date().toISOString()
    });

    let sent = 0;
    let failed = 0;
    let cleaned = 0;

    await Promise.all(
      Array.from(targets).map(async (connectionId) => {
        try {
          await client.send(
            new PostToConnectionCommand({
              ConnectionId: connectionId,
              Data: Buffer.from(payload)
            })
          );
          sent += 1;
        } catch (err: unknown) {
          const status =
            (err as { statusCode?: number; $metadata?: { httpStatusCode?: number } })?.statusCode ||
            (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
          const errName = (err as { name?: string })?.name;
          if (status === 410 || errName === 'GoneException') {
            cleaned += 1;
            await docClient.send(
              new DeleteCommand({
                TableName: TABLE_NAME,
                Key: { PK: `WSCONN#${connectionId}`, SK: 'METADATA' }
              })
            );
          } else {
            failed += 1;
            console.warn(`[WS Notify] Failed to push to ${connectionId}:`, err);
          }
        }
      })
    );

    return { sent, failed, cleaned };
  } catch (err) {
    console.warn('[WS Notify Top-Level Warning]:', err);
    return { sent: 0, failed: 1, cleaned: 0 };
  }
};

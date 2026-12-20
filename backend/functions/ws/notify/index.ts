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

interface NotifyDeps {
  docClient?: { send: (command: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  wsEndpoint?: string;
  apiGwClient?: { send: (command: PostToConnectionCommand) => Promise<unknown> };
}

const WS_API_ENDPOINT = process.env.WS_API_ENDPOINT || '';

async function queryConnections(
  gsi2Pk: string,
  ddb: NonNullable<NotifyDeps['docClient']>,
  tableName: string
): Promise<string[]> {
  if (!gsi2Pk) return [];
  const res = await ddb.send(
    new QueryCommand({
      TableName: tableName,
      IndexName: 'GSI2',
      KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :connPrefix)',
      ExpressionAttributeValues: {
        ':pk': gsi2Pk,
        ':connPrefix': 'CONN#'
      }
    })
  );
  const items = (res.Items as Array<Record<string, unknown>> | undefined) || [];
  return items.map((item) => String(item.connectionId || '')).filter(Boolean);
}

export async function handleNotify(event: NotifyEvent, deps: NotifyDeps = {}) {
  const wsEndpoint = deps.wsEndpoint ?? WS_API_ENDPOINT;
  if (!wsEndpoint || !event.applicationId) {
    return { sent: 0, failed: 0, cleaned: 0, skipped: true };
  }

  try {
    const ddb = deps.docClient || (docClient as unknown as NonNullable<NotifyDeps['docClient']>);
    const tableName = deps.tableName || TABLE_NAME;
    const client = deps.apiGwClient ||
      (new ApiGatewayManagementApiClient({ endpoint: wsEndpoint }) as unknown as NonNullable<NotifyDeps['apiGwClient']>);
    const targets = new Set<string>();

    const [candConns, compConns] = await Promise.all([
      event.candidateId ? queryConnections(`WSUSER#${event.candidateId}`, ddb, tableName) : Promise.resolve([]),
      event.companyId ? queryConnections(`WSCOMP#${event.companyId}`, ddb, tableName) : Promise.resolve([])
    ]);

    candConns.forEach((connectionId) => targets.add(connectionId));
    compConns.forEach((connectionId) => targets.add(connectionId));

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
            await Promise.allSettled([
              ddb.send(
                new DeleteCommand({
                  TableName: tableName,
                  Key: { PK: `WSCONN#${connectionId}`, SK: 'METADATA' }
                })
              ),
              ddb.send(
                new DeleteCommand({
                  TableName: tableName,
                  Key: { PK: `WSCONN_COMP#${connectionId}`, SK: 'METADATA' }
                })
              )
            ]);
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
}

export const handler = (event: NotifyEvent) => handleNotify(event);

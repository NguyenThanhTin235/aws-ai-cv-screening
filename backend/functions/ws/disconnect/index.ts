import type { APIGatewayProxyWebsocketEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';

interface DisconnectDeps {
  docClient?: { send: (command: unknown) => Promise<unknown> };
  tableName?: string;
}

export async function handleDisconnect(
  event: APIGatewayProxyWebsocketEventV2,
  deps: DisconnectDeps = {}
): Promise<APIGatewayProxyResultV2> {
  const connectionId = event.requestContext?.connectionId;
  if (!connectionId) {
    return { statusCode: 400, body: 'Missing connectionId' };
  }

  try {
    const ddb = deps.docClient || (docClient as unknown as DisconnectDeps['docClient']);
    const targetTable = deps.tableName || TABLE_NAME;
    await Promise.allSettled([
      ddb!.send(
        new DeleteCommand({
          TableName: targetTable,
          Key: {
            PK: `WSCONN#${connectionId}`,
            SK: 'METADATA'
          }
        })
      ),
      ddb!.send(
        new DeleteCommand({
          TableName: targetTable,
          Key: {
            PK: `WSCONN_COMP#${connectionId}`,
            SK: 'METADATA'
          }
        })
      )
    ]);
  } catch (err) {
    console.warn('[WS Disconnect Error]:', err);
  }

  return { statusCode: 200, body: 'Disconnected' };
}

export const handler = (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> =>
  handleDisconnect(event);

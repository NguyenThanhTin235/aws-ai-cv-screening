import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { resolveCorsOrigin } from '../../../shared/response.js';

export interface HealthResponse {
  status: 'UP' | 'DOWN' | 'DEGRADED';
  service: string;
  stage: string;
  timestamp: string;
  region: string;
  latencyMs?: number;
  checks?: { api: 'UP'; dynamodb: 'UP' | 'DEGRADED' };
}

let deepProbeCache: { checkedAt: number; dynamodb: 'UP' | 'DEGRADED'; latencyMs: number } | undefined;

export const handler = async (
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> => {
  const stage = process.env.STAGE || 'dev';
  const region = process.env.AWS_REGION || 'us-east-1';
  const deep = event.queryStringParameters?.deep === '1';
  const body: HealthResponse = {
    status: 'UP',
    service: 'cv-portal-api',
    stage,
    timestamp: new Date().toISOString(),
    region
  };

  let statusCode = 200;
  if (deep && process.env.TABLE_NAME) {
    const now = Date.now();
    if (deepProbeCache && now - deepProbeCache.checkedAt < 30_000) {
      body.checks = { api: 'UP', dynamodb: deepProbeCache.dynamodb };
      body.latencyMs = deepProbeCache.latencyMs;
    } else {
      const start = Date.now();
      try {
        await docClient.send(new GetCommand({
          TableName: process.env.TABLE_NAME || TABLE_NAME,
          Key: { PK: 'SYSTEM#HEALTH', SK: 'PROBE' },
          ConsistentRead: false
        }));
        deepProbeCache = { checkedAt: Date.now(), dynamodb: 'UP', latencyMs: Date.now() - start };
      } catch {
        deepProbeCache = { checkedAt: Date.now(), dynamodb: 'DEGRADED', latencyMs: Date.now() - start };
      }
      body.checks = { api: 'UP', dynamodb: deepProbeCache.dynamodb };
      body.latencyMs = deepProbeCache.latencyMs;
    }
    if (body.checks.dynamodb === 'DEGRADED') {
      body.status = 'DEGRADED';
      statusCode = 503;
    }
  }

  const allowOrigin = resolveCorsOrigin(event.headers?.origin || event.headers?.Origin);
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': allowOrigin,
      ...(allowOrigin !== '*' ? { Vary: 'Origin' } : {}),
      'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token',
      'Access-Control-Allow-Methods': 'GET,OPTIONS'
    },
    body: JSON.stringify(body)
  };
};

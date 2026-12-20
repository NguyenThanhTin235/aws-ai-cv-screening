import type { APIGatewayProxyResult } from 'aws-lambda';

export interface ResponseMeta {
  pageLimit?: number;
  nextCursor?: string | null;
  hasMore?: boolean;
  total?: number;
  [key: string]: unknown;
}

export interface ErrorDetail {
  field?: string;
  issue: string;
}

let activeRequestOrigin: string | undefined;

export function setRequestOrigin(origin?: string): void {
  activeRequestOrigin = origin ? origin.trim() : undefined;
}

export function setRequestOriginFromEvent(event?: { headers?: Record<string, string | undefined> }): void {
  const h = event?.headers;
  setRequestOrigin(h?.origin || h?.Origin);
}

export function resolveCorsOrigin(requestOrigin?: string): string {
  const rawList = process.env.CORS_ALLOWED_ORIGINS || '';
  const allowedOrigins = rawList
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const candidateOrigin = requestOrigin || activeRequestOrigin;
  if (allowedOrigins.length > 0) {
    if (allowedOrigins.includes('*')) return '*';
    if (candidateOrigin && allowedOrigins.includes(candidateOrigin)) {
      return candidateOrigin;
    }
    return allowedOrigins[0];
  }
  return process.env.CORS_ALLOW_ORIGIN || '*';
}

export function buildCorsHeaders(requestOrigin?: string): Record<string, string> {
  const allowOrigin = resolveCorsOrigin(requestOrigin);
  return {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': allowOrigin,
    ...(allowOrigin !== '*' ? { Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers':
      'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
  };
}

export const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.CORS_ALLOW_ORIGIN || '*',
  'Access-Control-Allow-Headers':
    'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
};

/**
 * Standard Success Response Envelope (DOC-SW-04-API Section 1.3)
 */
export function successResponse<T>(
  data: T,
  meta?: ResponseMeta,
  statusCode = 200
): APIGatewayProxyResult {
  const body: { success: boolean; data: T; meta?: ResponseMeta } = {
    success: true,
    data
  };

  if (meta !== undefined) {
    body.meta = meta;
  }

  return {
    statusCode,
    headers: buildCorsHeaders(),
    body: JSON.stringify(body)
  };
}

/**
 * Standard Error Response Envelope (DOC-SW-04-API Section 1.3)
 */
export function errorResponse(
  code: string,
  message: string,
  statusCode = 400,
  details: ErrorDetail[] = [],
  traceId?: string
): APIGatewayProxyResult {
  const body = {
    success: false,
    error: {
      code,
      message,
      ...(details.length > 0 ? { details } : {}),
      traceId: traceId || `trace-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    }
  };

  return {
    statusCode,
    headers: buildCorsHeaders(),
    body: JSON.stringify(body)
  };
}

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface StructuredLogFields {
  service?: string;
  traceId?: string;
  applicationId?: string;
  documentId?: string;
  requestId?: string;
  userId?: string;
  executionTimeMs?: number;
  [key: string]: unknown;
}

function emit(level: LogLevel, event: string, fields: StructuredLogFields = {}) {
  const payload = {
    level,
    timestamp: new Date().toISOString(),
    stage: process.env.STAGE || 'dev',
    service: fields.service || process.env.AWS_LAMBDA_FUNCTION_NAME || 'cv-portal-backend',
    event,
    ...fields
  };
  const line = JSON.stringify(payload);
  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function logInfo(event: string, fields?: StructuredLogFields) {
  emit('INFO', event, fields);
}

export function logWarn(event: string, fields?: StructuredLogFields) {
  emit('WARN', event, fields);
}

export function logError(event: string, fields?: StructuredLogFields) {
  emit('ERROR', event, fields);
}

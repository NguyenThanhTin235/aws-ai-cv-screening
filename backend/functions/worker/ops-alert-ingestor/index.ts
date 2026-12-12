import type { SNSEvent } from 'aws-lambda';
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { ALARM_RUNBOOKS } from '../../../shared/monitoring/ops-audit.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';

interface AlarmMessage {
  AlarmName?: string;
  NewStateValue?: string;
  OldStateValue?: string;
  NewStateReason?: string;
  StateChangeTime?: string;
  Trigger?: unknown;
  AWSAccountId?: string;
  Region?: string;
}

export interface OpsAlertDeps {
  docClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  tableName?: string;
  notify?: (payload: Record<string, unknown>) => Promise<boolean>;
}

function severityFor(alarmName: string, state: string): 'CRITICAL' | 'WARNING' {
  if (state === 'ALARM' && /dlq|5xx|executions-failed|lambda-errors/i.test(alarmName)) return 'CRITICAL';
  return 'WARNING';
}

export async function ingestAlarmMessage(message: AlarmMessage, deps: OpsAlertDeps = {}) {
  const ddb = deps.docClient || (docClient as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const alarmName = String(message.AlarmName || 'unknown-alarm');
  const state = String(message.NewStateValue || 'UNKNOWN');
  const timestamp = message.StateChangeTime && !Number.isNaN(Date.parse(message.StateChangeTime))
    ? new Date(message.StateChangeTime).toISOString()
    : new Date().toISOString();
  const matchedKey = Object.keys(ALARM_RUNBOOKS).find((key) => alarmName.includes(key));
  const runbook = matchedKey ? ALARM_RUNBOOKS[matchedKey] : undefined;
  const pointerResult = await ddb.send(new GetCommand({
    TableName: tableName,
    Key: { PK: 'INCIDENT#ALARM', SK: alarmName }
  }));
  const pointer = pointerResult.Item as Record<string, unknown> | undefined;
  let incidentId = String(pointer?.incidentId || '');
  let incidentSk = String(pointer?.incidentSk || '');

  if (state === 'ALARM') {
    const isExistingOpen = pointer?.status === 'OPEN' || pointer?.status === 'ACKNOWLEDGED';
    if (!isExistingOpen) {
      incidentId = `${alarmName}:${Date.parse(timestamp)}`;
      incidentSk = `${timestamp}#${incidentId}`;
      const item = {
        PK: 'INCIDENT#ALL',
        SK: incidentSk,
        entityType: 'OPS_INCIDENT',
        incidentId,
        alarmName,
        status: 'OPEN',
        severity: severityFor(alarmName, state),
        title: runbook?.title || alarmName,
        oldStateValue: message.OldStateValue || null,
        stateReason: String(message.NewStateReason || '').slice(0, 1500),
        trigger: message.Trigger,
        firstSeenAt: timestamp,
        lastSeenAt: timestamp,
        region: message.Region || process.env.AWS_REGION || 'us-east-1',
        runbook: runbook || null,
        timeline: [{ state, at: timestamp, reason: String(message.NewStateReason || '').slice(0, 500) }]
      };
      await ddb.send(new PutCommand({
        TableName: tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
      }));
    } else {
      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: 'INCIDENT#ALL', SK: incidentSk },
        UpdateExpression: 'SET lastSeenAt = :at, stateReason = :reason, #status = :status, timeline = list_append(if_not_exists(timeline, :empty), :event)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':at': timestamp,
          ':reason': String(message.NewStateReason || '').slice(0, 1500),
          ':status': pointer?.status || 'OPEN',
          ':empty': [],
          ':event': [{ state, at: timestamp, reason: String(message.NewStateReason || '').slice(0, 500) }]
        }
      }));
    }
    await ddb.send(new PutCommand({
      TableName: tableName,
      Item: { PK: 'INCIDENT#ALARM', SK: alarmName, incidentId, incidentSk, status: 'OPEN', updatedAt: timestamp }
    }));
    const payload = {
      eventType: 'SYSTEM_PIPELINE_DLQ_ALERT',
      idempotencyKey: `cloudwatch:${alarmName}:${timestamp}`,
      recipientRole: 'admin',
      title: runbook?.title || `Cảnh báo CloudWatch: ${alarmName}`,
      summary: String(message.NewStateReason || 'CloudWatch Alarm chuyển sang trạng thái cảnh báo.').slice(0, 500),
      body: String(message.NewStateReason || alarmName).slice(0, 1500),
      category: 'SYSTEM',
      severity: severityFor(alarmName, state),
      mandatory: true,
      actionUrl: runbook?.drillDownPath || '/admin/monitoring/alerts',
      metadata: { alarmName, incidentId, state, stateChangeTime: timestamp }
    };
    if (deps.notify) await deps.notify(payload);
    else await publishNotificationEvent(payload as Parameters<typeof publishNotificationEvent>[0]);
    return { incidentId, status: 'OPEN', state };
  }

  if (state === 'OK' && pointer && incidentSk) {
    await ddb.send(new UpdateCommand({
      TableName: tableName,
      Key: { PK: 'INCIDENT#ALL', SK: incidentSk },
      UpdateExpression: 'SET autoRecoveredAt = :at, updatedAt = :at, #status = :resolved, timeline = list_append(if_not_exists(timeline, :empty), :event)',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':at': timestamp,
        ':resolved': 'RESOLVED',
        ':empty': [],
        ':event': [{ state: 'OK', at: timestamp, reason: String(message.NewStateReason || 'CloudWatch Alarm recovered.').slice(0, 500) }]
      }
    }));
    await ddb.send(new PutCommand({
      TableName: tableName,
      Item: { PK: 'INCIDENT#ALARM', SK: alarmName, incidentId, incidentSk, status: 'RESOLVED', updatedAt: timestamp }
    }));
  }
  return { incidentId: incidentId || null, status: state === 'OK' ? 'AUTO_RECOVERED' : 'IGNORED', state };
}

export async function handleOpsAlertIngestor(event: SNSEvent, deps: OpsAlertDeps = {}) {
  const results: Array<Record<string, unknown>> = [];
  for (const record of event.Records || []) {
    const raw = record.Sns?.Message || '{}';
    let parsed: AlarmMessage;
    try {
      parsed = JSON.parse(raw) as AlarmMessage;
    } catch {
      results.push({ skipped: true, reason: 'INVALID_SNS_JSON' });
      continue;
    }
    results.push(await ingestAlarmMessage(parsed, deps));
  }
  return results;
}

export const handler = async (event: SNSEvent) => handleOpsAlertIngestor(event);

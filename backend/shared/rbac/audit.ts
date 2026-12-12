import { randomUUID } from 'crypto';
import { PutCommand } from '@aws-sdk/lib-dynamodb';

export interface AccountAuditEntry {
  actorId: string;
  actorRole: string;
  targetUserId: string;
  action: string;
  reason: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  details?: Record<string, unknown>;
  timestamp?: string;
}

export async function writeAccountAuditLog(
  ddb: { send(command: unknown): Promise<unknown> },
  tableName: string,
  entry: AccountAuditEntry
): Promise<Record<string, unknown>> {
  if (!entry.actorId || !entry.targetUserId || !entry.action || !entry.reason.trim()) {
    throw new Error('Account audit requires actor, target, action, and reason.');
  }
  const timestamp = entry.timestamp || new Date().toISOString();
  const auditId = randomUUID();
  const item = {
    PK: 'AUDIT#ACCOUNT',
    SK: `${timestamp}#${auditId}`,
    GSI1PK: `TARGET_USER#${entry.targetUserId}`,
    GSI1SK: `AUDIT#${timestamp}`,
    GSI2PK: `ACTOR#${entry.actorId}`,
    GSI2SK: `AUDIT#${timestamp}`,
    entityType: 'ACCOUNT_AUDIT',
    auditId,
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    targetUserId: entry.targetUserId,
    action: entry.action,
    reason: entry.reason.trim(),
    before: entry.before,
    after: entry.after,
    details: entry.details,
    timestamp
  };
  await ddb.send(new PutCommand({
    TableName: tableName,
    Item: item,
    ConditionExpression: 'attribute_not_exists(PK) AND attribute_not_exists(SK)'
  }));
  return item;
}

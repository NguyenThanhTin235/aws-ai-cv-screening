import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { CloudWatchClient, GetMetricDataCommand, DescribeAlarmsCommand, DescribeAlarmHistoryCommand } from '@aws-sdk/client-cloudwatch';
import { SFNClient, ListExecutionsCommand, DescribeExecutionCommand, GetExecutionHistoryCommand } from '@aws-sdk/client-sfn';
import { SQSClient, ListMessageMoveTasksCommand } from '@aws-sdk/client-sqs';
import { CloudTrailClient, LookupEventsCommand } from '@aws-sdk/client-cloudtrail';
import { CostExplorerClient, GetCostAndUsageCommand, GetCostForecastCommand, GetAnomaliesCommand } from '@aws-sdk/client-cost-explorer';
import { BudgetsClient, DescribeBudgetsCommand } from '@aws-sdk/client-budgets';
import { GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { assertPermission, AuthError, requireActiveAuth } from '../../../shared/tenant-guard.js';
import type { Permission } from '../../../shared/rbac/permissions.js';
import { errorResponse, successResponse } from '../../../shared/response.js';
import { ALARM_RUNBOOKS, writeOpsAuditLog } from '../../../shared/monitoring/ops-audit.js';
import { TIME_RANGE_CONFIG, withMonitoringCache, type MonitoringTimeRange } from '../../../shared/monitoring/cache.js';

const region = process.env.AWS_REGION || 'us-east-1';
const projectName = process.env.PROJECT_NAME || 'cv-portal';
const stage = process.env.STAGE || 'dev';
const tableDefault = process.env.TABLE_NAME || TABLE_NAME;
const stateMachineDefault = process.env.STATE_MACHINE_ARN || '';
const apiNameDefault = process.env.REST_API_NAME || `${projectName}-${stage}-rest-api`;
const accountId = process.env.AWS_ACCOUNT_ID || '';
const cvQueueNameDefault = process.env.CV_QUEUE_NAME || `${projectName}-${stage}-cv-queue`;
const cvDlqNameDefault = process.env.CV_DLQ_NAME || `${projectName}-${stage}-cv-dlq`;
const notificationQueueNameDefault = process.env.NOTIFICATION_QUEUE_NAME || `${projectName}-${stage}-notification-queue`;
const notificationDlqNameDefault = process.env.NOTIFICATION_DLQ_NAME || `${projectName}-${stage}-notification-dlq`;
const monitoredLambdaNames = (process.env.MONITORED_LAMBDA_NAMES || '').split(',').map((item) => item.trim()).filter(Boolean);

const defaultCw = new CloudWatchClient({ region, maxAttempts: 3 });
const defaultSfn = new SFNClient({ region, maxAttempts: 3 });
const defaultSqs = new SQSClient({ region, maxAttempts: 3 });
const defaultCloudTrail = new CloudTrailClient({ region, maxAttempts: 3 });
const defaultCe = new CostExplorerClient({ region: 'us-east-1', maxAttempts: 3 });
const defaultBudgets = new BudgetsClient({ region: 'us-east-1', maxAttempts: 3 });

export interface MonitoringDeps {
  docClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  cwClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  sfnClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  sqsClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  cloudTrailClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  ceClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  budgetsClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  tableName?: string;
  stateMachineArn?: string;
  apiName?: string;
  lambdaNames?: string[];
  queueNames?: { cv: string; cvDlq: string; notification: string; notificationDlq: string };
  accountId?: string;
}

function isKnownRange(value: string): value is MonitoringTimeRange {
  return Object.prototype.hasOwnProperty.call(TIME_RANGE_CONFIG, value);
}

function alarmRunbook(alarmName: string) {
  const key = Object.keys(ALARM_RUNBOOKS).find((part) => alarmName.includes(part));
  return key ? ALARM_RUNBOOKS[key] : {
    title: alarmName,
    severity: 'WARNING' as const,
    probableCauses: ['Cần kiểm tra metric và tài nguyên liên quan.'],
    remediationSteps: ['Mở CloudWatch Alarm History và kiểm tra log của dịch vụ liên quan.'],
    drillDownPath: '/admin/monitoring/infrastructure'
  };
}

function metricQuery(
  id: string,
  namespace: string,
  metricName: string,
  dimensions: Array<{ Name: string; Value: string }>,
  period: number,
  stat: string
) {
  return {
    Id: id.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 255),
    Label: `${metricName} ${dimensions.map((d) => d.Value).join(' ')}`,
    MetricStat: { Metric: { Namespace: namespace, MetricName: metricName, Dimensions: dimensions }, Period: period, Stat: stat },
    ReturnData: true
  };
}

function sanitizeCloudTrailValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeCloudTrailValue);
  if (!value || typeof value !== 'object') return value;
  const clean: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/access.?key.?id|secret.?access.?key|session.?token|password|authorization/i.test(key)) continue;
    clean[key] = sanitizeCloudTrailValue(item);
  }
  return clean;
}

function isSensitiveEvent(eventName: string, errorCode: string): boolean {
  return /Put.*Policy|CreateAccessKey|Attach.*|Delete.*|UpdateFunctionConfiguration|CreateLoginProfile|UpdateAssumeRolePolicy/i.test(eventName)
    || /AccessDenied|Unauthorized/i.test(errorCode);
}

function parseCloudTrailEvent(raw: Record<string, unknown>) {
  let cloudTrailEvent: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(String(raw.CloudTrailEvent || '{}')) as unknown;
    if (parsed && typeof parsed === 'object') cloudTrailEvent = parsed as Record<string, unknown>;
  } catch {
    cloudTrailEvent = {};
  }
  const eventName = String(raw.EventName || cloudTrailEvent.eventName || '');
  const errorCode = String(cloudTrailEvent.errorCode || '');
  return {
    eventId: raw.EventId,
    eventTime: raw.EventTime,
    eventName,
    eventSource: raw.EventSource,
    username: raw.Username,
    resources: raw.Resources || [],
    errorCode,
    sourceIpAddress: cloudTrailEvent.sourceIPAddress,
    isSensitive: isSensitiveEvent(eventName, errorCode),
    detail: sanitizeCloudTrailValue(cloudTrailEvent)
  };
}

function startOfCurrentMonth(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

async function getInfrastructure(
  cw: MonitoringDeps['cwClient'] & {},
  names: { apiName: string; lambdaNames: string[]; queueNames: NonNullable<MonitoringDeps['queueNames']>; stateMachineArn: string },
  range: MonitoringTimeRange,
  service: string,
  functionName?: string
) {
  const config = TIME_RANGE_CONFIG[range];
  const end = new Date();
  const start = new Date(end.getTime() - config.durationMs);
  const queries: Array<Record<string, unknown>> = [];
  const add = (id: string, ns: string, metric: string, dims: Array<{ Name: string; Value: string }>, stat = 'Sum') => {
    queries.push(metricQuery(id, ns, metric, dims, config.periodSeconds, stat));
  };
  if (service === 'all' || service === 'apigateway') {
    const dims = [{ Name: 'ApiName', Value: names.apiName }, { Name: 'Stage', Value: stage }];
    add('api_count', 'AWS/ApiGateway', 'Count', dims, 'Sum');
    add('api_4xx', 'AWS/ApiGateway', '4XXError', dims, 'Sum');
    add('api_5xx', 'AWS/ApiGateway', '5XXError', dims, 'Sum');
    add('api_p50', 'AWS/ApiGateway', 'Latency', dims, 'p50');
    add('api_p95', 'AWS/ApiGateway', 'Latency', dims, 'p95');
  }
  if (service === 'all' || service === 'lambda') {
    const selected = functionName ? names.lambdaNames.filter((name) => name === functionName) : names.lambdaNames;
    for (const fn of selected) {
      const dims = [{ Name: 'FunctionName', Value: fn }];
      const id = fn.replace(/[^A-Za-z0-9_]/g, '_').slice(-32);
      add(`li_${id}`, 'AWS/Lambda', 'Invocations', dims);
      add(`le_${id}`, 'AWS/Lambda', 'Errors', dims);
      add(`ld_${id}`, 'AWS/Lambda', 'Duration', dims, 'Average');
      add(`lp_${id}`, 'AWS/Lambda', 'Duration', dims, 'p95');
      add(`lt_${id}`, 'AWS/Lambda', 'Throttles', dims);
    }
  }
  if (service === 'all' || service === 'sqs') {
    const queues = [
      ['cv_queue', names.queueNames.cv], ['cv_dlq', names.queueNames.cvDlq],
      ['notification_queue', names.queueNames.notification], ['notification_dlq', names.queueNames.notificationDlq]
    ];
    for (const [prefix, queue] of queues) {
      const dims = [{ Name: 'QueueName', Value: queue }];
      add(`${prefix}_visible`, 'AWS/SQS', 'ApproximateNumberOfMessagesVisible', dims, 'Maximum');
      add(`${prefix}_inflight`, 'AWS/SQS', 'ApproximateNumberOfMessagesNotVisible', dims, 'Maximum');
      add(`${prefix}_age`, 'AWS/SQS', 'ApproximateAgeOfOldestMessage', dims, 'Maximum');
    }
  }
  if ((service === 'all' || service === 'sfn') && names.stateMachineArn) {
    const dims = [{ Name: 'StateMachineArn', Value: names.stateMachineArn }];
    add('sfn_started', 'AWS/States', 'ExecutionsStarted', dims);
    add('sfn_succeeded', 'AWS/States', 'ExecutionsSucceeded', dims);
    add('sfn_failed', 'AWS/States', 'ExecutionsFailed', dims);
    add('sfn_duration_avg', 'AWS/States', 'ExecutionTime', dims, 'Average');
    add('sfn_duration_p90', 'AWS/States', 'ExecutionTime', dims, 'p90');
  }
  if (queries.length === 0) return { range, service, series: [], startTime: start.toISOString(), endTime: end.toISOString() };
  const mergedById = new Map<string, { id: string; label: unknown; statusCode: unknown; timestamps: Date[]; values: number[] }>();
  const allMessages: unknown[] = [];
  let nextToken: string | undefined;
  do {
    const page = await cw.send(new GetMetricDataCommand({
      StartTime: start,
      EndTime: end,
      MetricDataQueries: queries as never[],
      ScanBy: 'TimestampAscending',
      ...(nextToken ? { NextToken: nextToken } : {})
    }));
    const pageResults = ((page as { MetricDataResults?: Array<Record<string, unknown>> }).MetricDataResults || []);
    for (const item of pageResults) {
      const id = String(item.Id || '');
      let existing = mergedById.get(id);
      if (!existing) {
        existing = { id, label: item.Label, statusCode: item.StatusCode, timestamps: [], values: [] };
        mergedById.set(id, existing);
      } else {
        existing.statusCode = item.StatusCode;
      }
      existing.timestamps.push(...((item.Timestamps as Date[]) || []));
      existing.values.push(...((item.Values as number[]) || []));
    }
    const pageMessages = (page as { Messages?: unknown[] }).Messages;
    if (Array.isArray(pageMessages)) allMessages.push(...pageMessages);
    nextToken = (page as { NextToken?: string }).NextToken;
  } while (nextToken);

  return {
    range, service, startTime: start.toISOString(), endTime: end.toISOString(), periodSeconds: config.periodSeconds,
    series: Array.from(mergedById.values()).map((item) => ({
      id: item.id,
      label: item.label,
      statusCode: item.statusCode,
      values: item.timestamps.map((timestamp, index) => ({
        timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp),
        value: item.values[index] ?? null
      }))
    })),
    messages: allMessages
  };
}

async function boundedScanByEntityType(
  ddb: { send(command: unknown): Promise<Record<string, unknown>> },
  tableName: string,
  entityType: string,
  projectionExpression: string,
  maxMatches = 500,
  maxPages = 5
): Promise<{ Items: Array<Record<string, unknown>> }> {
  const matched: Array<Record<string, unknown>> = [];
  let exclusiveStartKey: Record<string, unknown> | undefined;
  for (let page = 0; page < maxPages; page++) {
    const res = await ddb.send(new ScanCommand({
      TableName: tableName,
      FilterExpression: 'entityType = :type',
      ProjectionExpression: projectionExpression,
      ExpressionAttributeValues: { ':type': entityType },
      Limit: maxMatches,
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {})
    }));
    const batch = (res?.Items as Array<Record<string, unknown>> | undefined) || [];
    matched.push(...batch);
    exclusiveStartKey = res?.LastEvaluatedKey as Record<string, unknown> | undefined;
    if (!exclusiveStartKey || matched.length >= maxMatches) break;
  }
  return { Items: matched.slice(0, maxMatches) };
}

export async function handleMonitoring(event: APIGatewayProxyEvent, deps: MonitoringDeps = {}): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const cw = deps.cwClient || (defaultCw as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const sfn = deps.sfnClient || (defaultSfn as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const sqs = deps.sqsClient || (defaultSqs as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const cloudTrail = deps.cloudTrailClient || (defaultCloudTrail as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const ce = deps.ceClient || (defaultCe as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const budgets = deps.budgetsClient || (defaultBudgets as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const tableName = deps.tableName || tableDefault;
  const stateMachineArn = deps.stateMachineArn ?? stateMachineDefault;
  const names = {
    apiName: deps.apiName || apiNameDefault,
    lambdaNames: deps.lambdaNames || monitoredLambdaNames,
    stateMachineArn,
    queueNames: deps.queueNames || {
      cv: cvQueueNameDefault, cvDlq: cvDlqNameDefault,
      notification: notificationQueueNameDefault, notificationDlq: notificationDlqNameDefault
    }
  };
  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const route = path.split('/admin/monitoring/')[1]?.replace(/\/$/, '') || '';
  const params = event.queryStringParameters || {};
  let user;

  try {
    user = await requireActiveAuth(event, ddb, tableName);
    let requiredPermission: Permission | undefined;
    if (method === 'GET' && (route === 'infrastructure' || route === 'alarms' || route.startsWith('alarms/') || route === 'incidents' || route === 'dlq/history' || route.startsWith('ai-pipeline/') || route === 'ai-pipeline' )) requiredPermission = route === 'dlq/history' ? 'ops:dlq' : 'monitoring:read';
    else if (method === 'PATCH' && route.startsWith('incidents/')) requiredPermission = 'monitoring:incidents_manage';
    else if (method === 'GET' && route === 'security/cloudtrail') requiredPermission = 'monitoring:security_read';
    else if (method === 'GET' && route === 'ops-audit') requiredPermission = 'audit:read';
    else if (method === 'GET' && route === 'finops') requiredPermission = 'monitoring:finops_read';
    else throw new AuthError('Không có quyền truy cập chức năng giám sát này.', 403, 'FORBIDDEN');
    assertPermission(user, requiredPermission);

    if (method === 'GET' && route === 'infrastructure') {
      const rawRange = params.range || '24h';
      if (!isKnownRange(rawRange)) return errorResponse('BAD_REQUEST', 'Khoảng thời gian không hợp lệ.', 400);
      const service = params.service || 'all';
      if (!['all', 'apigateway', 'lambda', 'sqs', 'sfn'].includes(service)) return errorResponse('BAD_REQUEST', 'Nhóm dịch vụ không hợp lệ.', 400);
      const cacheKey = `infrastructure:${service}:${rawRange}:${params.functionName || 'all'}`;
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey, ttlSeconds: TIME_RANGE_CONFIG[rawRange].cacheTtlSeconds,
        fetcher: () => getInfrastructure(cw, names, rawRange, service, params.functionName)
      });
      return successResponse({ ...cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route === 'alarms') {
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey: 'alarms:list', ttlSeconds: 30,
        fetcher: async () => {
          const result = await cw.send(new DescribeAlarmsCommand({ AlarmNamePrefix: `${projectName}-${stage}-`, MaxRecords: 100 }));
          const alarms = (result as { MetricAlarms?: Array<Record<string, unknown>> }).MetricAlarms || [];
          const composite = (result as { CompositeAlarms?: Array<Record<string, unknown>> }).CompositeAlarms || [];
          return [...alarms, ...composite].map((alarm) => ({
            ...alarm,
            runbook: alarmRunbook(String(alarm.AlarmName || ''))
          }));
        }
      });
      const state = params.state;
      const result = state ? cached.data.filter((alarm: Record<string, unknown>) => alarm.StateValue === state) : cached.data;
      return successResponse({ alarms: result, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route.startsWith('alarms/') && route.endsWith('/history')) {
      const alarmName = decodeURIComponent(route.slice('alarms/'.length, -'/history'.length));
      if (!alarmName) return errorResponse('BAD_REQUEST', 'Thiếu tên CloudWatch Alarm.', 400);
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey: `alarms:history:${alarmName}`, ttlSeconds: 120,
        fetcher: async () => {
          const result = await cw.send(new DescribeAlarmHistoryCommand({ AlarmName: alarmName, HistoryItemType: 'StateUpdate', MaxRecords: 50 }));
          return (result as { AlarmHistoryItems?: unknown[] }).AlarmHistoryItems || [];
        }
      });
      return successResponse({ history: cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route === 'incidents') {
      const result = await ddb.send(new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'INCIDENT#ALL' },
        ScanIndexForward: false,
        Limit: 100
      }));
      let incidents = (result.Items as Array<Record<string, unknown>>) || [];
      if (params.status) incidents = incidents.filter((incident) => incident.status === params.status);
      if (params.severity) incidents = incidents.filter((incident) => incident.severity === params.severity);
      return successResponse(incidents);
    }

    if (method === 'PATCH' && route.startsWith('incidents/')) {
      const incidentId = decodeURIComponent(route.slice('incidents/'.length));
      const body = event.body ? JSON.parse(event.body) as Record<string, unknown> : {};
      const nextStatus = String(body.status || '').toUpperCase();
      if (!['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(nextStatus)) return errorResponse('BAD_REQUEST', 'Trạng thái sự cố không hợp lệ.', 400);
      let item: Record<string, unknown> | undefined;
      let incidentCursor: Record<string, unknown> | undefined;
      for (let page = 0; page < 10; page++) {
        const found = await ddb.send(new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk',
          FilterExpression: 'incidentId = :id',
          ExpressionAttributeValues: { ':pk': 'INCIDENT#ALL', ':id': incidentId },
          Limit: 100,
          ...(incidentCursor ? { ExclusiveStartKey: incidentCursor } : {})
        }));
        item = ((found.Items as Array<Record<string, unknown>>) || [])[0];
        incidentCursor = found.LastEvaluatedKey as Record<string, unknown> | undefined;
        if (item || !incidentCursor) break;
      }
      if (!item) return errorResponse('NOT_FOUND', 'Không tìm thấy sự cố.', 404);
      const now = new Date().toISOString();
      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: item.PK, SK: item.SK },
        UpdateExpression: 'SET #status = :status, updatedAt = :now, updatedBy = :actor, assignee = :assignee, resolutionNote = :note, resolvedAt = :resolvedAt',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':status': nextStatus, ':now': now, ':actor': user.userId,
          ':assignee': String(body.assignee || user.userId), ':note': String(body.resolutionNote || ''),
          ':resolvedAt': nextStatus === 'RESOLVED' ? now : null
        },
        ConditionExpression: 'incidentId = :id'
      }));
      const audit = await writeOpsAuditLog(ddb, tableName, {
        actorId: user.userId, actorEmail: user.email, actorRole: user.platformRole,
        action: `INCIDENT_${nextStatus}`, target: incidentId,
        reason: String(body.resolutionNote || `Chuyển trạng thái sự cố sang ${nextStatus}`), result: 'COMPLETED',
        details: { previousStatus: item.status, status: nextStatus }
      });
      return successResponse({ incidentId, status: nextStatus, auditId: audit.auditId, updatedAt: now });
    }

    if (method === 'GET' && route === 'dlq/history') {
      const result = await ddb.send(new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk',
        ExpressionAttributeValues: { ':pk': 'AUDIT#OPS' },
        ScanIndexForward: false,
        Limit: 100
      }));
      const history = ((result.Items as Array<Record<string, unknown>>) || []).filter((item) => String(item.action || '').startsWith('DLQ_'));
      const configuredDlqArns = [process.env.CV_DLQ_ARN, process.env.NOTIFICATION_DLQ_ARN].filter((arn): arn is string => Boolean(arn));
      const tasks = await Promise.allSettled(configuredDlqArns.map((sourceArn) =>
        sqs.send(new ListMessageMoveTasksCommand({ SourceArn: sourceArn, MaxResults: 10 }))
      ));
      return successResponse({
        history,
        moveTasks: tasks.map((task, index) => ({
          sourceArn: configuredDlqArns[index],
          ...(task.status === 'fulfilled' ? task.value : { error: 'Không thể đọc trạng thái tác vụ redrive.' })
        }))
      });
    }

    if (method === 'GET' && route === 'ai-pipeline/summary') {
      const rawRange = params.range || '24h';
      if (!isKnownRange(rawRange)) return errorResponse('BAD_REQUEST', 'Khoảng thời gian không hợp lệ.', 400);
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey: `ai-pipeline:summary:${rawRange}`, ttlSeconds: TIME_RANGE_CONFIG[rawRange].cacheTtlSeconds,
        fetcher: async () => {
          const config = TIME_RANGE_CONFIG[rawRange];
          const end = new Date();
          const start = new Date(end.getTime() - config.durationMs);
          const metricSteps: Record<string, string> = {
            TasksReceived: 'ResolveAndLock',
            TasksCompleted: 'PersistResult',
            TasksFailed: 'PersistResult',
            BedrockTokensTotal: 'BedrockScore',
            BedrockLatencyMs: 'BedrockScore'
          };
          const metricNames = ['NeedsManualReviewCount', 'TasksReceived', 'TasksCompleted', 'TasksFailed', 'BedrockTokensTotal', 'BedrockLatencyMs'];
          const queries = metricNames.map((metric, index) => {
            const step = metricSteps[metric];
            const dimensions = [{ Name: 'Stage', Value: stage }, ...(step ? [{ Name: 'PipelineStep', Value: step }] : [])];
            return metricQuery(`ai_${index}`, 'CvPortal/AiPipeline', metric, dimensions, config.periodSeconds, metric === 'BedrockLatencyMs' ? 'p90' : 'Sum');
          });
          const [metricResponse, scanResponse, evalVersionResponse] = await Promise.all([
            cw.send(new GetMetricDataCommand({ StartTime: start, EndTime: end, MetricDataQueries: queries as never[], ScanBy: 'TimestampAscending' })),
            boundedScanByEntityType(ddb, tableName, 'APPLICATION', 'aiStatus, aiScore, matchLevel, updatedAt, evaluatedAt, tokenUsage, latencyMs', 500, 5).catch(() => ({ Items: [] })),
            boundedScanByEntityType(ddb, tableName, 'AI_EVAL_VERSION', 'latencyMs', 500, 5).catch(() => ({ Items: [] }))
          ]);
          const apps = (scanResponse.Items as Array<Record<string, unknown>>) || [];
          const evalVersions = (evalVersionResponse.Items as Array<Record<string, unknown>>) || [];
          const statuses: Record<string, number> = {};
          for (const item of apps) statuses[String(item.aiStatus || 'UNKNOWN')] = (statuses[String(item.aiStatus || 'UNKNOWN')] || 0) + 1;
          const series = ((metricResponse as { MetricDataResults?: Array<Record<string, unknown>> }).MetricDataResults || []).map((item) => ({
            id: item.Id, label: item.Label,
            values: ((item.Timestamps as Date[]) || []).map((timestamp, index) => ({ timestamp: timestamp instanceof Date ? timestamp.toISOString() : String(timestamp), value: ((item.Values as number[]) || [])[index] ?? null }))
          }));
          const evalLatencies = evalVersions.map((item) => Number(item.latencyMs)).filter((value) => Number.isFinite(value) && value > 0);
          const applicationLatencies = apps.map((item) => Number(item.latencyMs)).filter((value) => Number.isFinite(value) && value > 0);
          const latencySamples = evalLatencies.length ? evalLatencies : applicationLatencies;
          const averageLatencyMs = latencySamples.length ? latencySamples.reduce((sum, value) => sum + value, 0) / latencySamples.length : 0;
          return { range: rawRange, statuses, sampleSize: apps.length, series, stepErrors: [], averageLatencyMs };
        }
      });
      return successResponse({ ...cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route === 'ai-pipeline/executions') {
      if (!stateMachineArn) return successResponse({ executions: [] });
      const statusFilter = params.statusFilter as 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'TIMED_OUT' | 'ABORTED' | undefined;
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey: `ai-pipeline:executions:${statusFilter || 'all'}`, ttlSeconds: 30,
        fetcher: async () => {
          const result = await sfn.send(new ListExecutionsCommand({ stateMachineArn, maxResults: 50, statusFilter }));
          return (result as { executions?: unknown[] }).executions || [];
        }
      });
      return successResponse({ executions: cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route === 'ai-pipeline/trace') {
      const executionArn = params.executionArn || '';
      const applicationId = params.applicationId || '';
      if (!executionArn && !applicationId) return errorResponse('BAD_REQUEST', 'Cần executionArn hoặc applicationId để truy vết.', 400);
      const [execution, history, appResult] = await Promise.all([
        executionArn ? sfn.send(new DescribeExecutionCommand({ executionArn })).catch(() => ({})) : Promise.resolve({}),
        executionArn ? sfn.send(new GetExecutionHistoryCommand({ executionArn, maxResults: 100, reverseOrder: false })).catch(() => ({})) : Promise.resolve({}),
        applicationId ? ddb.send(new QueryCommand({ TableName: tableName, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': `APP#${applicationId}` }, ScanIndexForward: true, Limit: 100 })).catch(() => ({ Items: [] })) : Promise.resolve({ Items: [] })
      ]);
      const executionData = execution as Record<string, unknown>;
      const events = (history as { events?: Array<Record<string, unknown>> }).events || [];
      const timeline = events.map((item) => {
        const detail = Object.entries(item).find(([key]) => key.endsWith('EventDetails'))?.[1] as Record<string, unknown> | undefined;
        const state = String(detail?.stateEnteredEventDetails ? 'STATE_ENTERED' : Object.keys(item).find((key) => key.endsWith('EventDetails')) || 'EVENT');
        const error = (detail?.taskFailedEventDetails || detail?.executionFailedEventDetails) as Record<string, unknown> | undefined;
        return { id: item.id, timestamp: item.timestamp, type: state, previousEventId: item.previousEventId, error: error ? { error: error.error, cause: String(error.cause || '').slice(0, 500) } : undefined };
      });
      const appItems = (appResult as { Items?: Array<Record<string, unknown>> }).Items || [];
      return successResponse({
        execution: executionData,
        timeline,
        applicationId,
        application: appItems.find((item) => item.SK === 'METADATA') || null,
        evaluations: appItems.filter((item) => String(item.SK || '').startsWith('EVAL#')),
        auditTrail: appItems.filter((item) => String(item.SK || '').startsWith('AUDIT#'))
      });
    }

    if (method === 'GET' && route === 'security/cloudtrail') {
      const now = new Date();
      const start = params.startTime ? new Date(params.startTime) : new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const end = params.endTime ? new Date(params.endTime) : now;
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end || end.getTime() - start.getTime() > 90 * 24 * 60 * 60 * 1000) return errorResponse('BAD_REQUEST', 'Khoảng thời gian CloudTrail tối đa là 90 ngày.', 400);
      const filterType = params.filterType;
      const filterValue = params.filterValue;
      const lookupMap: Record<string, 'EventName' | 'Username' | 'ResourceName'> = { eventName: 'EventName', username: 'Username', resourceName: 'ResourceName' };
      const lookupType = filterType ? lookupMap[filterType] : undefined;
      if (filterValue && !lookupType) return errorResponse('BAD_REQUEST', 'Loại bộ lọc CloudTrail không hợp lệ.', 400);
      const quantize5Min = (d: Date) => new Date(Math.floor(d.getTime() / 300_000) * 300_000).toISOString();
      const cacheKey = `cloudtrail:${quantize5Min(start)}:${quantize5Min(end)}:${lookupType || ''}:${filterValue || ''}:${params.nextToken || ''}`;
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey, ttlSeconds: 120,
        fetcher: async () => {
          const result = await cloudTrail.send(new LookupEventsCommand({
            StartTime: start, EndTime: end, MaxResults: 50, NextToken: params.nextToken,
            LookupAttributes: filterValue && lookupType ? [{ AttributeKey: lookupType, AttributeValue: filterValue }] : undefined
          }));
          return {
            events: ((result as { Events?: Array<Record<string, unknown>> }).Events || []).map(parseCloudTrailEvent),
            nextToken: (result as { NextToken?: string }).NextToken || null
          };
        }
      });
      return successResponse({ ...cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: cached.warning ? [cached.warning] : [] });
    }

    if (method === 'GET' && route === 'ops-audit') {
      const actionFilter = params.action && params.action !== 'ALL' ? params.action : undefined;
      const actorFilter = params.actorId ? params.actorId : undefined;
      const queryInput = actionFilter
        ? {
            TableName: tableName,
            IndexName: 'GSI1',
            KeyConditionExpression: 'GSI1PK = :pk',
            ExpressionAttributeValues: { ':pk': `OPS_ACTION#${actionFilter}` },
            ScanIndexForward: false,
            Limit: 100
          }
        : actorFilter
        ? {
            TableName: tableName,
            IndexName: 'GSI2',
            KeyConditionExpression: 'GSI2PK = :pk',
            ExpressionAttributeValues: { ':pk': `ACTOR#${actorFilter}` },
            ScanIndexForward: false,
            Limit: 100
          }
        : {
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk',
            ExpressionAttributeValues: { ':pk': 'AUDIT#OPS' },
            ScanIndexForward: false,
            Limit: 100
          };
      const result = await ddb.send(new QueryCommand(queryInput));
      let items = (result.Items as Array<Record<string, unknown>>) || [];
      if (actorFilter) items = items.filter((item) => item.actorId === actorFilter);
      if (actionFilter) items = items.filter((item) => item.action === actionFilter);
      return successResponse(items);
    }

    if (method === 'GET' && route === 'finops') {
      const forceRefresh = params.forceRefresh === 'true';
      if (forceRefresh) {
        if (user.platformRole !== 'super_admin') return errorResponse('FORBIDDEN', 'Chỉ Quản trị viên cấp cao được làm mới dữ liệu chi phí.', 403);
        try {
          await ddb.send(new PutCommand({
            TableName: tableName,
            Item: { PK: 'LOCK#FINOPS_REFRESH', SK: 'GLOBAL', expire_at: Math.floor(Date.now() / 1000) + 3600 },
            ConditionExpression: 'attribute_not_exists(PK) OR expire_at < :now',
            ExpressionAttributeValues: { ':now': Math.floor(Date.now() / 1000) }
          }));
        } catch (error) {
          if ((error as { name?: string }).name === 'ConditionalCheckFailedException') return errorResponse('RATE_LIMITED', 'Dữ liệu FinOps chỉ có thể được làm mới mỗi giờ.', 429);
          throw error;
        }
      }
      const now = new Date();
      const monthStart = startOfCurrentMonth(now);
      const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
      const monthEnd = dateOnly(tomorrow);
      const monthLast = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      const forecastEnd = dateOnly(monthLast);
      const account = deps.accountId || accountId;
      const cached = await withMonitoringCache({
        ddb, tableName, cacheKey: 'finops:summary', ttlSeconds: 21_600, forceRefresh,
        fetcher: async () => {
          // Single-flight 60s lock on cache miss so concurrent tabs do not stampede Cost Explorer ($0.03/miss)
          if (!forceRefresh) {
            try {
              await ddb.send(new PutCommand({
                TableName: tableName,
                Item: { PK: 'LOCK#FINOPS_FETCH', SK: 'GLOBAL', expire_at: Math.floor(Date.now() / 1000) + 60 },
                ConditionExpression: 'attribute_not_exists(PK) OR expire_at < :now',
                ExpressionAttributeValues: { ':now': Math.floor(Date.now() / 1000) }
              }));
            } catch (lockErr) {
              if ((lockErr as { name?: string }).name === 'ConditionalCheckFailedException') {
                await new Promise((r) => setTimeout(r, 400));
                const retryCache = await ddb.send(new GetCommand({
                  TableName: tableName,
                  Key: { PK: 'CACHE#MONITORING', SK: 'finops:summary' }
                })).catch(() => ({ Item: undefined }));
                const cachedPayload = (retryCache?.Item as Record<string, unknown> | undefined)?.payload;
                if (cachedPayload && typeof cachedPayload === 'object' && Array.isArray((cachedPayload as { warnings?: unknown }).warnings)) {
                  return cachedPayload as {
                    currentMonthUsd: number;
                    forecastMonthEndUsd: number;
                    budgetLimitUsd: number | null;
                    budgetUtilizationPct: number | null;
                    aiPipeline: Record<string, unknown>;
                    daily: Array<Record<string, unknown>>;
                    byService: Array<{ service: string; amount: number }>;
                    anomalies: unknown[];
                    budgets: Array<Record<string, unknown>>;
                    warnings: string[];
                    currency: string;
                    isEstimated: boolean;
                  };
                }
              }
            }
          }
          const [costResult, forecastResult, anomalyResult, budgetResult, aiResult] = await Promise.allSettled([
            ce.send(new GetCostAndUsageCommand({ TimePeriod: { Start: monthStart, End: monthEnd }, Granularity: 'DAILY', Metrics: ['UnblendedCost'], GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }] })),
            ce.send(new GetCostForecastCommand({ TimePeriod: { Start: monthEnd, End: forecastEnd }, Metric: 'UNBLENDED_COST', Granularity: 'MONTHLY' })),
            ce.send(new GetAnomaliesCommand({ DateInterval: { StartDate: monthStart, EndDate: monthEnd }, MaxResults: 20 })),
            account ? budgets.send(new DescribeBudgetsCommand({ AccountId: account })) : Promise.resolve({ Budgets: [] }),
            boundedScanByEntityType(ddb, tableName, 'AI_EVAL_VERSION', 'modelUsed, tokenUsage, evaluatedAt, latencyMs', 1000, 5)
          ]);
          const warnings: string[] = [];
          const costData = costResult.status === 'fulfilled' ? costResult.value as Record<string, unknown> : (warnings.push('Cost Explorer chưa khả dụng.'), {});
          const forecastData = forecastResult.status === 'fulfilled' ? forecastResult.value as Record<string, unknown> : (warnings.push('Dự báo chi phí chưa khả dụng.'), {});
          const anomalyData = anomalyResult.status === 'fulfilled' ? anomalyResult.value as Record<string, unknown> : (warnings.push('Phát hiện bất thường chưa khả dụng.'), {});
          const budgetData = budgetResult.status === 'fulfilled' ? budgetResult.value as Record<string, unknown> : (warnings.push('AWS Budgets chưa khả dụng.'), {});
          const aiData = aiResult.status === 'fulfilled' ? aiResult.value as Record<string, unknown> : (warnings.push('Thống kê chi phí AI chưa khả dụng.'), {});
          const results = (costData.ResultsByTime as Array<Record<string, unknown>>) || [];
          const daily = results.map((day) => ({
            date: (day.TimePeriod as Record<string, unknown>)?.Start,
            total: Number(((day.Total as Record<string, { Amount?: string }>)?.UnblendedCost)?.Amount || 0),
            byService: ((day.Groups as Array<Record<string, unknown>>) || []).map((group) => ({
              service: ((group.Keys as string[]) || [])[0], amount: Number(((group.Metrics as Record<string, { Amount?: string }>)?.UnblendedCost)?.Amount || 0)
            }))
          }));
          const serviceMap = new Map<string, number>();
          for (const day of daily) for (const item of day.byService) serviceMap.set(item.service, (serviceMap.get(item.service) || 0) + item.amount);
          const aiItems = (aiData.Items as Array<Record<string, unknown>>) || [];
          const tokenTotals = aiItems.reduce<{ input: number; output: number; total: number }>((sum, item) => {
            const usage = (item.tokenUsage as Record<string, unknown>) || {};
            return {
              input: sum.input + Number(usage.inputTokens || 0),
              output: sum.output + Number(usage.outputTokens || 0),
              total: sum.total + Number(usage.totalTokens || 0)
            };
          }, { input: 0, output: 0, total: 0 });
          const currentTotal = daily.reduce((sum, day) => sum + day.total, 0);
          const forecast = Number(((forecastData.ForecastResults as Array<Record<string, unknown>> || [])[0]?.MeanValue) || 0);
          const budgetList = (budgetData.Budgets as Array<Record<string, unknown>>) || [];
          return {
            currentMonthUsd: currentTotal,
            forecastMonthEndUsd: forecast,
            monthlyBudgetUsd: Number((budgetList[0]?.BudgetLimit as Record<string, unknown>)?.Amount || process.env.AWS_MONTHLY_BUDGET_USD || 0),
            budgetName: budgetList[0]?.BudgetName || null,
            aiPipeline: {
              totalTokens: tokenTotals.total,
              inputTokens: tokenTotals.input,
              outputTokens: tokenTotals.output,
              scoringRuns: aiItems.length,
              estimatedCostUsd: Number(((tokenTotals.input * 0.80 + tokenTotals.output * 4.00) / 1_000_000).toFixed(6)),
              isEstimated: true,
              pricingStatus: 'ESTIMATED_AT_0_80_INPUT_4_00_OUTPUT_PER_MILLION'
            },
            daily,
            byService: [...serviceMap.entries()].map(([service, amount]) => ({ service, amount })).sort((a, b) => b.amount - a.amount),
            anomalies: anomalyData.Anomalies || [],
            budgets: budgetList.map((budget) => ({ name: budget.BudgetName, limit: (budget.BudgetLimit as Record<string, unknown>)?.Amount, actual: budget.CalculatedSpend, timeUnit: budget.TimeUnit })),
            warnings,
            currency: 'USD',
            isEstimated: false
          };
        }
      });
      return successResponse({ ...cached.data, cachedAt: cached.cachedAt, stale: cached.stale, warnings: [...(cached.data.warnings || []), ...(cached.warning ? [cached.warning] : [])] });
    }

    return errorResponse('NOT_FOUND', 'Không tìm thấy API giám sát.', 404);
  } catch (error) {
    if (error instanceof AuthError) return errorResponse(error.code, error.message, error.statusCode);
    console.error('[MonitoringHandler Error]:', error);
    return errorResponse('INTERNAL_ERROR', 'Không thể tải dữ liệu giám sát.', 500);
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => handleMonitoring(event);

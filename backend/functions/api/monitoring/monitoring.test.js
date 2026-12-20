import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMonitoring } from '../../../dist/functions/api/monitoring/index.js';
import { clearMonitoringMemoryCache } from '../../../dist/shared/monitoring/cache.js';

function event(method, suffix, body, queryStringParameters = {}, claims = {}) {
  return {
    httpMethod: method,
    path: `/api/v1/admin/monitoring/${suffix}`,
    headers: {},
    pathParameters: {},
    queryStringParameters,
    body: body ? JSON.stringify(body) : null,
    requestContext: { authorizer: { claims: { sub: 'ops_1', email: 'ops@example.com', 'cognito:groups': 'super_admin', ...claims } } }
  };
}

const body = (response) => JSON.parse(response.body);
const depsBase = (tableName = `monitor-${Math.random()}`) => ({ tableName, docClient: { send: async () => ({}) } });

test('infrastructure metrics are batched and a second request uses the cache', async () => {
  clearMonitoringMemoryCache();
  let cwCalls = 0;
  let queryCount = 0;
  const deps = {
    ...depsBase('monitor-infrastructure-batch'),
    cwClient: { send: async (command) => {
      cwCalls += 1;
      queryCount = command.input.MetricDataQueries.length;
      return { MetricDataResults: [{ Id: 'api_count', Label: 'Count', Timestamps: [new Date('2026-12-09T00:00:00Z')], Values: [7], StatusCode: 'Complete' }] };
    } }
  };
  const first = await handleMonitoring(event('GET', 'infrastructure', null), deps);
  const second = await handleMonitoring(event('GET', 'infrastructure', null), deps);
  assert.equal(first.statusCode, 200);
  assert.ok(queryCount > 1);
  assert.equal(cwCalls, 1);
  assert.equal(body(first).data.series[0].values[0].value, 7);
  assert.equal(body(second).data.stale, false);
});

test('infrastructure endpoint returns stale cache when CloudWatch fails', async () => {
  clearMonitoringMemoryCache();
  const cachedPayload = { range: '24h', service: 'all', series: [{ id: 'old', label: 'Cached', values: [] }] };
  const deps = {
    ...depsBase('monitor-infrastructure-stale'),
    docClient: { send: async (command) => {
      if (command.constructor.name === 'GetCommand' && command.input.Key?.PK === 'CACHE#MONITORING') {
        return { Item: { payload: cachedPayload, cachedAt: '2026-12-08T00:00:00Z', expiresAtMs: 1 } };
      }
      return {};
    } },
    cwClient: { send: async () => { throw new Error('CloudWatch unavailable'); } }
  };
  const response = await handleMonitoring(event('GET', 'infrastructure', null), deps);
  assert.equal(response.statusCode, 200);
  assert.equal(body(response).data.stale, true);
  assert.equal(body(response).data.series[0].id, 'old');
});

test('alarm listing enriches runbooks and alarm history is available', async () => {
  clearMonitoringMemoryCache();
  const cwCalls = [];
  const deps = {
    ...depsBase('monitor-alarms'),
    cwClient: { send: async (command) => {
      cwCalls.push(command);
      if (command.constructor.name === 'DescribeAlarmsCommand') return { MetricAlarms: [{ AlarmName: 'cv-portal-dev-dlq-not-empty', StateValue: 'ALARM' }] };
      return { AlarmHistoryItems: [{ HistoryItemId: 'history-1', HistorySummary: 'State changed' }] };
    } }
  };
  const list = await handleMonitoring(event('GET', 'alarms', null), deps);
  const history = await handleMonitoring(event('GET', 'alarms/cv-portal-dev-dlq-not-empty/history', null), deps);
  assert.equal(list.statusCode, 200);
  assert.equal(body(list).data.alarms[0].runbook.severity, 'CRITICAL');
  assert.equal(body(history).data.history[0].HistoryItemId, 'history-1');
  assert.deepEqual(cwCalls.map((command) => command.constructor.name), ['DescribeAlarmsCommand', 'DescribeAlarmHistoryCommand']);
});

test('incident status update is persisted and produces an Ops Audit record', async () => {
  const writes = [];
  const deps = {
    ...depsBase('monitor-incidents'),
    docClient: { send: async (command) => {
      if (command.constructor.name === 'QueryCommand') return { Items: [{ PK: 'INCIDENT#ALL', SK: '2026-12-09#incident-1', incidentId: 'incident-1', status: 'OPEN', title: 'Queue alarm' }] };
      if (command.constructor.name === 'UpdateCommand' || command.constructor.name === 'PutCommand') writes.push(command);
      return {};
    } }
  };
  const response = await handleMonitoring(event('PATCH', 'incidents/incident-1', { status: 'RESOLVED', resolutionNote: 'Issue mitigated by restoring queue worker' }), deps);
  assert.equal(response.statusCode, 200);
  const update = writes.find((command) => command.constructor.name === 'UpdateCommand').input;
  const audit = writes.find((command) => command.constructor.name === 'PutCommand').input.Item;
  assert.equal(update.ExpressionAttributeValues[':status'], 'RESOLVED');
  assert.equal(audit.PK, 'AUDIT#OPS');
  assert.equal(audit.action, 'INCIDENT_RESOLVED');
});

test('AI pipeline summary serializes Date and string timestamps and trace returns timeline', async () => {
  clearMonitoringMemoryCache();
  const deps = {
    ...depsBase('monitor-ai-summary'),
    docClient: { send: async (command) => {
      if (command.constructor.name === 'ScanCommand') {
        const entityType = command.input.ExpressionAttributeValues[':type'];
        return { Items: entityType === 'AI_EVAL_VERSION' ? [{ latencyMs: 200 }, { latencyMs: 400 }] : [{ aiStatus: 'COMPLETED', latencyMs: 100 }] };
      }
      if (command.constructor.name === 'QueryCommand') return { Items: [{ SK: 'METADATA', applicationId: 'app-1' }, { SK: 'EVAL#1' }] };
      return {};
    } },
    cwClient: { send: async () => ({ MetricDataResults: [{ Id: 'ai_0', Label: 'Tasks', Timestamps: [new Date('2026-12-09T00:00:00Z'), '2026-12-09T00:15:00.000Z'], Values: [1, 2] }] }) },
    sfnClient: { send: async (command) => {
      if (command.constructor.name === 'DescribeExecutionCommand') return { status: 'SUCCEEDED', executionArn: 'arn:execution:1' };
      if (command.constructor.name === 'GetExecutionHistoryCommand') return { events: [{ id: 1, timestamp: new Date('2026-12-09T00:00:00Z'), stateEnteredEventDetails: {} }] };
      return { executions: [] };
    } }
  };
  const summary = await handleMonitoring(event('GET', 'ai-pipeline/summary', null), deps);
  const trace = await handleMonitoring(event('GET', 'ai-pipeline/trace', null, { executionArn: 'arn:execution:1', applicationId: 'app-1' }), deps);
  assert.equal(summary.statusCode, 200);
  assert.equal(body(summary).data.series[0].values[1].timestamp, '2026-12-09T00:15:00.000Z');
  assert.equal(body(summary).data.averageLatencyMs, 300);
  assert.equal(body(trace).data.timeline.length, 1);
  assert.equal(body(trace).data.application.applicationId, 'app-1');
});

test('CloudTrail detail recursively removes credential and password fields', async () => {
  const deps = {
    ...depsBase('monitor-cloudtrail'),
    cloudTrailClient: { send: async () => ({ Events: [{
      EventId: 'event-1', EventName: 'UpdateAssumeRolePolicy', EventSource: 'iam.amazonaws.com',
      CloudTrailEvent: JSON.stringify({ accessKeyId: 'AKIA-secret', secretAccessKey: 'secret', sessionToken: 'token', password: 'pw', authorization: 'Bearer secret', safe: { keep: true, sessionToken: 'nested' } })
    }] }) }
  };
  const response = await handleMonitoring(event('GET', 'security/cloudtrail', null), deps);
  const detail = body(response).data.events[0].detail;
  assert.equal(response.statusCode, 200);
  assert.deepEqual(detail, { safe: { keep: true } });
  assert.equal(body(response).data.events[0].isSensitive, true);
});

test('FinOps retains partial billing data and estimates AI token cost', async () => {
  clearMonitoringMemoryCache();
  const deps = {
    ...depsBase('monitor-finops-partial'),
    accountId: '123456789012',
    docClient: { send: async (command) => {
      if (command.constructor.name === 'ScanCommand') return { Items: [{ tokenUsage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }] };
      return {};
    } },
    ceClient: { send: async (command) => {
      if (command.constructor.name === 'GetCostAndUsageCommand') return { ResultsByTime: [{ TimePeriod: { Start: '2026-12-01' }, Total: { UnblendedCost: { Amount: '10' } }, Groups: [{ Keys: ['AWS Lambda'], Metrics: { UnblendedCost: { Amount: '10' } } }] }] };
      if (command.constructor.name === 'GetCostForecastCommand') throw new Error('forecast not enabled');
      return { Anomalies: [] };
    } },
    budgetsClient: { send: async () => ({ Budgets: [] }) }
  };
  const response = await handleMonitoring(event('GET', 'finops', null), deps);
  assert.equal(response.statusCode, 200);
  const result = body(response).data;
  assert.equal(result.currentMonthUsd, 10);
  assert.ok(result.warnings.some((warning) => warning.includes('Dự báo')));
  assert.equal(result.aiPipeline.estimatedCostUsd, 0.000028);
  assert.equal(result.aiPipeline.isEstimated, true);
});

test('FinOps force refresh is super-admin-only and lock contention returns 429', async () => {
  const forbidden = await handleMonitoring(event('GET', 'finops', null, { forceRefresh: 'true' }, {
    'cognito:groups': 'ops_admin', 'custom:platform_role': 'ops_admin'
  }), { ...depsBase('monitor-finops-forbidden'), ceClient: { send: async () => { throw new Error('must not query'); } } });
  assert.equal(forbidden.statusCode, 403);

  const rateLimited = await handleMonitoring(event('GET', 'finops', null, { forceRefresh: 'true' }), {
    ...depsBase('monitor-finops-lock'),
    docClient: { send: async (command) => {
      if (command.constructor.name === 'PutCommand' && command.input.Item.PK === 'LOCK#FINOPS_REFRESH') {
        const error = new Error('lock exists'); error.name = 'ConditionalCheckFailedException'; throw error;
      }
      return {};
    } }
  });
  assert.equal(rateLimited.statusCode, 429);
});

test('monitoring endpoints deny callers without the required permission', async () => {
  let cwCalls = 0;
  const response = await handleMonitoring(event('GET', 'infrastructure', null, {}, {
    'cognito:groups': 'candidate', 'custom:permissions': 'candidate:apply'
  }), { ...depsBase('monitor-denied'), cwClient: { send: async () => { cwCalls += 1; return {}; } } });
  assert.equal(response.statusCode, 403);
  assert.equal(cwCalls, 0);
});

test('pipeline EMF publishes aggregate and per-step dimension sets', async () => {
  const { emitPipelineMetric } = await import('../../../dist/shared/monitoring/emf.js');
  const originalLog = console.log;
  let emitted = '';
  console.log = (value) => { emitted = String(value); };
  try {
    emitPipelineMetric({ TasksCompleted: 1 }, { applicationId: 'app-1' }, 'PersistResult');
  } finally {
    console.log = originalLog;
  }
  const payload = JSON.parse(emitted);
  assert.deepEqual(payload._aws.CloudWatchMetrics[0].Dimensions, [['Stage'], ['Stage', 'PipelineStep']]);
});

test('AI pipeline summary queries custom metrics with their emitted step dimensions', async () => {
  clearMonitoringMemoryCache();
  let metricQueries = [];
  const response = await handleMonitoring(event('GET', 'ai-pipeline/summary', null), {
    ...depsBase('monitor-ai-metric-dimensions'),
    docClient: { send: async () => ({ Items: [] }) },
    cwClient: { send: async (command) => {
      metricQueries = command.input.MetricDataQueries;
      return { MetricDataResults: [] };
    } }
  });
  assert.equal(response.statusCode, 200);
  const dimensionsByMetric = Object.fromEntries(metricQueries.map((query) => [
    query.MetricStat.Metric.MetricName,
    Object.fromEntries(query.MetricStat.Metric.Dimensions.map(({ Name, Value }) => [Name, Value]))
  ]));
  assert.deepEqual(dimensionsByMetric, {
    NeedsManualReviewCount: { Stage: 'dev' },
    TasksReceived: { Stage: 'dev', PipelineStep: 'ResolveAndLock' },
    TasksCompleted: { Stage: 'dev', PipelineStep: 'PersistResult' },
    TasksFailed: { Stage: 'dev', PipelineStep: 'PersistResult' },
    BedrockTokensTotal: { Stage: 'dev', PipelineStep: 'BedrockScore' },
    BedrockLatencyMs: { Stage: 'dev', PipelineStep: 'BedrockScore' }
  });
});

test('CloudTrail cache key quantizes timestamps so consecutive default requests hit cache, and ops-audit uses GSIs', async () => {
  clearMonitoringMemoryCache();
  let ctCalls = 0;
  const queries = [];
  const deps = {
    ...depsBase('monitor-phase1-cache-gsi'),
    docClient: {
      send: async (cmd) => {
        if (cmd.constructor.name === 'QueryCommand') {
          queries.push(cmd.input);
          return { Items: [{ auditId: 'aud_1', action: 'DLQ_REDRIVE', actorId: 'ops_1' }] };
        }
        return {};
      }
    },
    cloudTrailClient: {
      send: async () => {
        ctCalls += 1;
        return { Events: [] };
      }
    }
  };

  await handleMonitoring(event('GET', 'security/cloudtrail', null), deps);
  await new Promise((r) => setTimeout(r, 25));
  await handleMonitoring(event('GET', 'security/cloudtrail', null), deps);
  assert.equal(ctCalls, 1);

  await handleMonitoring(event('GET', 'ops-audit', null, { action: 'DLQ_REDRIVE' }), deps);
  await handleMonitoring(event('GET', 'ops-audit', null, { actorId: 'ops_1' }), deps);
  assert.equal(queries[0].IndexName, 'GSI1');
  assert.equal(queries[0].ExpressionAttributeValues[':pk'], 'OPS_ACTION#DLQ_REDRIVE');
  assert.equal(queries[1].IndexName, 'GSI2');
  assert.equal(queries[1].ExpressionAttributeValues[':pk'], 'ACTOR#ops_1');
});

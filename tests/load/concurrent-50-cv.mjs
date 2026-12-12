import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { handleApplications } from '../../backend/dist/functions/api/applications/index.js';
import { persistPipelineResult } from '../../backend/dist/functions/pipeline/persist/index.js';
import { resolveAndLock } from '../../backend/dist/functions/pipeline/resolve/index.js';
import { handleNotify } from '../../backend/dist/functions/ws/notify/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pdfBytes = fs.readFileSync(path.resolve(here, '../../samples/cvs/01-high-match-backend.pdf'));
const tableName = 'concurrent-load-test-table';
const bucketName = 'concurrent-load-test-bucket';
const candidateCount = 50;

function makeAwsError(name, message = name) {
  const error = new Error(message);
  error.name = name;
  return error;
}

class LoadDynamo {
  constructor() {
    this.items = new Map();
  }

  key(key) {
    return `${key.PK}\u0000${key.SK}`;
  }

  seed(item) {
    this.items.set(this.key(item), structuredClone(item));
  }

  read(key) {
    const item = this.items.get(this.key(key));
    return item ? structuredClone(item) : undefined;
  }

  all() {
    return [...this.items.values()].map((item) => structuredClone(item));
  }

  applyUpdate(item, input) {
    const clause = input.UpdateExpression.match(/\bSET\s+([\s\S]*?)(?=\s+(?:REMOVE|ADD|DELETE)\s+|$)/i)?.[1];
    if (!clause) return item;
    const values = input.ExpressionAttributeValues || {};
    const names = input.ExpressionAttributeNames || {};
    for (const part of clause.split(',').map((value) => value.trim())) {
      const match = part.match(/^([\w#]+)\s*=\s*(:\w+)$/);
      if (!match) throw new Error(`LoadDynamo does not implement update clause: ${part}`);
      const field = names[match[1]] || match[1];
      item[field] = structuredClone(values[match[2]]);
    }
    return item;
  }

  checkCondition(expression, item, input) {
    if (!expression) return true;
    const values = input.ExpressionAttributeValues || {};
    const absent = expression.match(/^attribute_not_exists\(([^)]+)\)$/);
    if (absent) return item[absent[1]] === undefined;
    const pending = expression.match(/^aiStatus\s*=\s*(:\w+)\s+AND\s+\(attribute_not_exists\(([^)]+)\)\s+OR\s+([\w#]+)\s*<>\s*(:\w+)\)$/);
    if (pending) {
      const [, pendingValue, absentField, versionField, versionValue] = pending;
      return item.aiStatus === values[pendingValue] && (item[absentField] === undefined || item[versionField] !== values[versionValue]);
    }
    throw new Error(`LoadDynamo does not implement condition: ${expression}`);
  }

  async send(command) {
    const type = command.constructor.name;
    const input = command.input;
    if (type === 'GetCommand') {
      const item = this.items.get(this.key(input.Key));
      return { Item: item ? structuredClone(item) : undefined };
    }
    if (type === 'QueryCommand') {
      const equality = input.KeyConditionExpression.match(/([\w#]+)\s*=\s*(:\w+)/);
      if (!equality) throw new Error(`LoadDynamo does not implement query: ${input.KeyConditionExpression}`);
      const field = (input.ExpressionAttributeNames || {})[equality[1]] || equality[1];
      const expected = input.ExpressionAttributeValues[equality[2]];
      const begins = input.KeyConditionExpression.match(/begins_with\(([^,]+),\s*(:\w+)\)/i);
      const prefixField = begins ? ((input.ExpressionAttributeNames || {})[begins[1].trim()] || begins[1].trim()) : null;
      const prefix = begins ? String(input.ExpressionAttributeValues[begins[2]]) : null;
      const matches = [...this.items.values()].filter((item) =>
        item[field] === expected && (!prefixField || String(item[prefixField] || '').startsWith(prefix))
      );
      return { Items: matches.map((item) => structuredClone(item)) };
    }
    if (type === 'UpdateCommand') {
      const key = this.key(input.Key);
      const item = structuredClone(this.items.get(key) || input.Key);
      if (!this.checkCondition(input.ConditionExpression, item, input)) throw makeAwsError('ConditionalCheckFailedException');
      this.items.set(key, this.applyUpdate(item, input));
      return {};
    }
    if (type === 'TransactWriteCommand') {
      const staged = new Map([...this.items.entries()].map(([key, item]) => [key, structuredClone(item)]));
      try {
        for (const tx of input.TransactItems) {
          if (tx.Put) {
            const { Item, ConditionExpression } = tx.Put;
            const key = this.key(Item);
            if (!this.checkCondition(ConditionExpression, staged.get(key) || {}, tx.Put)) throw makeAwsError('ConditionalCheckFailedException');
            staged.set(key, structuredClone(Item));
          } else if (tx.Update) {
            const key = this.key(tx.Update.Key);
            const item = structuredClone(staged.get(key) || tx.Update.Key);
            if (!this.checkCondition(tx.Update.ConditionExpression, item, tx.Update)) throw makeAwsError('ConditionalCheckFailedException');
            staged.set(key, this.applyUpdate(item, tx.Update));
          } else {
            throw new Error('LoadDynamo received an unsupported transaction action');
          }
        }
      } catch (error) {
        throw makeAwsError('TransactionCanceledException', error.message);
      }
      this.items = staged;
      return {};
    }
    throw new Error(`LoadDynamo does not implement ${type}`);
  }
}

class LoadS3 {
  constructor() {
    this.objects = new Map();
  }

  key(bucket, objectKey) {
    return `${bucket}\u0000${objectKey}`;
  }

  put(bucket, objectKey, body) {
    this.objects.set(this.key(bucket, objectKey), { body: Buffer.from(body), versionId: 'version-1' });
  }

  async send(command) {
    const { Bucket, Key } = command.input;
    const object = this.objects.get(this.key(Bucket, Key));
    if (command.constructor.name === 'HeadObjectCommand') {
      if (!object) throw makeAwsError('NotFound');
      return { VersionId: object.versionId };
    }
    if (command.constructor.name === 'GetObjectCommand') {
      if (!object) throw makeAwsError('NoSuchKey');
      return { Body: { transformToByteArray: async () => Uint8Array.from(object.body) } };
    }
    throw new Error(`LoadS3 does not implement ${command.constructor.name}`);
  }
}

function apiEvent({ method, path: requestPath, userId, companyId = 'load_company', body }) {
  return {
    httpMethod: method,
    path: requestPath,
    pathParameters: {},
    headers: {
      'x-mock-user-id': userId,
      'x-mock-role': 'candidate',
      'x-mock-company-id': companyId,
      'x-mock-email': `${userId}@load.test`
    },
    requestContext: { identity: { sourceIp: '127.0.0.1' }, authorizer: {} },
    body: JSON.stringify(body)
  };
}

function responseData(response) {
  return JSON.parse(response.body).data;
}

const db = new LoadDynamo();
const s3 = new LoadS3();
db.seed({
  PK: 'JOB#load_job', SK: 'METADATA', entityType: 'JOB', jobId: 'load_job', companyId: 'load_company',
  companyName: 'Load Test Company', title: 'Load Test Engineer', status: 'OPEN', createdBy: 'load_recruiter'
});

const evaluation = {
  totalScore: 88,
  matchLevel: 'STRONG_MATCH',
  criteriaScores: {
    technicalSkills: { score: 36, maxScore: 40, analysis: 'Strong technical experience.' },
    workExperience: { score: 27, maxScore: 30, analysis: 'Relevant work history.' },
    educationCertifications: { score: 13, maxScore: 15, analysis: 'Relevant education.' },
    softSkillsPresentation: { score: 12, maxScore: 15, analysis: 'Clear communication.' }
  },
  keyStrengths: ['Node.js', 'AWS'],
  areasForImprovement: ['Leadership examples'],
  executiveSummary: 'Strong match for the load-test engineering role.',
  suggestedInterviewQuestions: ['Describe a high-traffic service.']
};

const pushCommands = [];
const websocketClient = {
  async send(command) {
    pushCommands.push(command);
    return {};
  }
};

async function processCandidate(index) {
  const startedAt = performance.now();
  const userId = `load_candidate_${String(index).padStart(2, '0')}`;
  const uploadResponse = await handleApplications(
    apiEvent({
      method: 'POST', path: '/api/v1/applications/upload-url', userId,
      body: { jobId: 'load_job', fileName: '01-high-match-backend.pdf', fileType: 'PDF', fileSize: pdfBytes.length }
    }),
    {
      docClient: db, s3Client: s3, tableName, bucketName,
      getSignedUrl: async () => `memory://upload/${userId}`
    }
  );
  assert.equal(uploadResponse.statusCode, 200);
  const upload = responseData(uploadResponse);
  s3.put(bucketName, upload.s3Key, pdfBytes);

  const submitResponse = await handleApplications(
    apiEvent({
      method: 'POST', path: '/api/v1/applications', userId,
      body: {
        jobId: 'load_job', documentId: upload.documentId, s3Key: upload.s3Key,
        consentAi: true, consentTalentPool: true, candidateName: userId,
        candidateEmail: `${userId}@load.test`, cvName: '01-high-match-backend.pdf'
      }
    }),
    { docClient: db, s3Client: s3, tableName, bucketName }
  );
  assert.equal(submitResponse.statusCode, 201);
  const applicationId = responseData(submitResponse).applicationId;
  db.seed({
    PK: `WSCONN#ws_${userId}`, SK: 'METADATA', GSI2PK: `WSUSER#${userId}`, GSI2SK: `CONN#ws_${userId}`,
    connectionId: `ws_${userId}`, entityType: 'WS_CONNECTION'
  });

  const scanEvent = {
    detail: {
      scanResultDetails: { scanResultStatus: 'NO_THREATS_FOUND' },
      s3ObjectDetails: { bucketName, objectKey: upload.s3Key, versionId: 'version-1' }
    }
  };
  const resolved = await resolveAndLock(scanEvent, { docClient: db, s3Client: s3, tableName, bucketName });
  assert.equal(resolved.skip, false);

  const persisted = await persistPipelineResult(
    {
      persistMode: 'COMPLETED', applicationId, jobId: 'load_job', candidateId: userId,
      companyId: 'load_company', evaluation, modelUsed: 'local-load-test', latencyMs: 1
    },
    { docClient: db, tableName }
  );
  assert.equal(persisted.aiStatus, 'COMPLETED');

  const notified = await handleNotify(
    { ...persisted, aiStatus: 'COMPLETED', aiScore: 88 },
    {
      docClient: db, tableName, wsEndpoint: 'https://ws.local.test/dev', apiGwClient: websocketClient
    }
  );
  assert.equal(notified.sent, 1);
  assert.equal(notified.failed, 0);
  assert.equal(notified.cleaned, 0);
  return { applicationId, latencyMs: performance.now() - startedAt };
}

const totalStartedAt = performance.now();
const outcomes = await Promise.allSettled(
  Array.from({ length: candidateCount }, (_, index) => processCandidate(index + 1))
);
const totalMs = performance.now() - totalStartedAt;
const failures = outcomes.filter((outcome) => outcome.status === 'rejected');
const successful = outcomes.filter((outcome) => outcome.status === 'fulfilled').map((outcome) => outcome.value);

if (failures.length > 0) {
  for (const failure of failures) console.error(`Load candidate failed: ${failure.reason?.stack || failure.reason}`);
}

const applicationItems = db.all().filter((item) => item.entityType === 'APPLICATION');
const evaluationItems = db.all().filter((item) => item.entityType === 'AI_EVAL_VERSION');
const applicationIds = new Set(applicationItems.map((item) => item.applicationId));
assert.equal(successful.length, candidateCount, `Expected ${candidateCount} successful workflows`);
assert.equal(failures.length, 0, 'Expected zero failed workflows');
assert.equal(applicationItems.length, candidateCount, 'Expected 50 persisted applications');
assert.equal(evaluationItems.length, candidateCount, 'Expected 50 EVAL#v001 records');
assert.equal(applicationIds.size, candidateCount, 'Expected 50 unique application IDs');
assert.equal(pushCommands.length, candidateCount, 'Expected one WebSocket push per candidate');

const latencies = successful.map((item) => item.latencyMs).sort((a, b) => a - b);
const percentile = (values, p) => values[Math.max(0, Math.ceil(p * values.length) - 1)];
console.log('Local 50-CV concurrent handler benchmark');
console.log(`Succeeded: ${successful.length}/${candidateCount}; failed: ${failures.length}; dropped: ${candidateCount - applicationItems.length}`);
console.log(`WebSocket pushes: ${pushCommands.length}/${candidateCount}`);
console.log(`Latency ms: min=${latencies[0].toFixed(2)}, p50=${percentile(latencies, 0.50).toFixed(2)}, p95=${percentile(latencies, 0.95).toFixed(2)}, max=${latencies.at(-1).toFixed(2)}, totalMs=${totalMs.toFixed(2)}`);

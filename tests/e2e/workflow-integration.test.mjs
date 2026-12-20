import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { handleApplications } from '../../backend/dist/functions/api/applications/index.js';
import { handleAiReview } from '../../backend/dist/functions/api/ai-review/index.js';
import { handlePrivacy } from '../../backend/dist/functions/api/privacy/index.js';
import { handleAdmin } from '../../backend/dist/functions/api/admin/index.js';
import { resolveAndLock } from '../../backend/dist/functions/pipeline/resolve/index.js';
import { persistPipelineResult } from '../../backend/dist/functions/pipeline/persist/index.js';
import { executeDsrAnonymization } from '../../backend/dist/functions/pipeline/dsr-anonymize/index.js';
import { handleNotify } from '../../backend/dist/functions/ws/notify/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const goodPdf = fs.readFileSync(path.resolve(currentDir, '../../samples/cvs/01-high-match-backend.pdf'));
const testTable = 'workflow-integration-table';
const testBucket = 'workflow-integration-bucket';

function failAws(name, message) {
  const error = new Error(message || name);
  error.name = name;
  return error;
}

function splitTopLevel(input, delimiter = ',') {
  const result = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    if (input[i] === '(') depth += 1;
    if (input[i] === ')') depth -= 1;
    if (input[i] === delimiter && depth === 0) {
      result.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  result.push(input.slice(start).trim());
  return result.filter(Boolean);
}

function resolveFieldName(name, expressionAttributeNames = {}) {
  const cleanName = name.trim();
  return expressionAttributeNames[cleanName] || cleanName;
}

class MemoryDynamo {
  constructor() {
    this.items = new Map();
  }

  keyFor(key) {
    return `${key.PK}\u0000${key.SK}`;
  }

  seed(item) {
    this.items.set(this.keyFor(item), structuredClone(item));
  }

  read(key) {
    const item = this.items.get(this.keyFor(key));
    return item ? structuredClone(item) : undefined;
  }

  all() {
    return [...this.items.values()].map((item) => structuredClone(item));
  }

  async send(command) {
    return this.applyCommand(this.items, command);
  }

  applyCondition(expression, item, input) {
    if (!expression) return true;
    const names = input.ExpressionAttributeNames || {};
    const values = input.ExpressionAttributeValues || {};
    const condition = expression.trim();

    const existsMatch = condition.match(/^attribute_not_exists\(([^)]+)\)$/);
    if (existsMatch) return item[resolveFieldName(existsMatch[1], names)] === undefined;

    const statusIn = condition.match(/^aiStatus\s+IN\s*\(([^)]+)\)$/);
    if (statusIn) {
      return splitTopLevel(statusIn[1]).some((placeholder) => item.aiStatus === values[placeholder]);
    }

    const pendingWithVersion = condition.match(/^aiStatus\s*=\s*(:\w+)\s+AND\s+\(attribute_not_exists\(([^)]+)\)\s+OR\s+([\w#]+)\s*<>\s*(:\w+)\)$/);
    if (pendingWithVersion) {
      const [, pendingValue, absentField, versionField, versionValue] = pendingWithVersion;
      return item.aiStatus === values[pendingValue] &&
        (item[resolveFieldName(absentField, names)] === undefined ||
          item[resolveFieldName(versionField, names)] !== values[versionValue]);
    }

    const countLimit = condition.match(/^attribute_not_exists\(([^)]+)\)\s+OR\s+([\w#]+)\s*<\s*(:\w+)$/);
    if (countLimit) {
      const [, absentField, countField, limitValue] = countLimit;
      const resolvedCount = resolveFieldName(countField, names);
      return item[resolveFieldName(absentField, names)] === undefined || Number(item[resolvedCount]) < Number(values[limitValue]);
    }

    const equality = condition.match(/^([\w#]+)\s*=\s*(:\w+)$/);
    if (equality) {
      return item[resolveFieldName(equality[1], names)] === values[equality[2]];
    }

    throw new Error(`MemoryDynamo does not implement condition: ${expression}`);
  }

  applyUpdateExpression(item, input) {
    const setClause = input.UpdateExpression.match(/\bSET\s+([\s\S]*?)(?=\s+(?:REMOVE|ADD|DELETE)\s+|$)/i)?.[1];
    if (!setClause) return item;
    const names = input.ExpressionAttributeNames || {};
    const values = input.ExpressionAttributeValues || {};
    for (const assignment of splitTopLevel(setClause)) {
      const match = assignment.match(/^([\w#.]+)\s*=\s*(.+)$/);
      if (!match) throw new Error(`MemoryDynamo does not implement update: ${assignment}`);
      const [, rawName, rawValue] = match;
      const name = resolveFieldName(rawName, names);
      const valueExpression = rawValue.trim();
      const directValue = valueExpression.match(/^(:\w+)$/);
      if (directValue) {
        item[name] = structuredClone(values[directValue[1]]);
        continue;
      }
      const increment = valueExpression.match(/^if_not_exists\(([^,]+),\s*(:\w+)\)\s*\+\s*(:\w+)$/);
      if (increment) {
        const [, rawTarget, initialValue, addValue] = increment;
        const target = resolveFieldName(rawTarget, names);
        item[name] = Number(item[target] ?? values[initialValue]) + Number(values[addValue]);
        continue;
      }
      throw new Error(`MemoryDynamo does not implement update value: ${valueExpression}`);
    }
    return item;
  }

  applyCommand(items, command) {
    const type = command.constructor.name;
    const input = command.input;

    if (type === 'GetCommand') {
      const item = items.get(this.keyFor(input.Key));
      return { Item: item ? structuredClone(item) : undefined };
    }
    if (type === 'PutCommand') {
      const key = this.keyFor(input.Item);
      if (!this.applyCondition(input.ConditionExpression, items.get(key) || {}, input)) {
        throw failAws('ConditionalCheckFailedException');
      }
      items.set(key, structuredClone(input.Item));
      return {};
    }
    if (type === 'DeleteCommand') {
      items.delete(this.keyFor(input.Key));
      return {};
    }
    if (type === 'UpdateCommand') {
      const key = this.keyFor(input.Key);
      const current = structuredClone(items.get(key) || input.Key);
      if (!this.applyCondition(input.ConditionExpression, current, input)) {
        throw failAws('ConditionalCheckFailedException');
      }
      const updated = this.applyUpdateExpression(current, input);
      items.set(key, updated);
      if (input.ReturnValues) return { Attributes: structuredClone(updated) };
      return {};
    }
    if (type === 'QueryCommand') {
      const expression = input.KeyConditionExpression || '';
      const equalMatch = expression.match(/([\w#]+)\s*=\s*(:\w+)/);
      if (!equalMatch) throw new Error(`MemoryDynamo does not implement query: ${expression}`);
      const fieldName = resolveFieldName(equalMatch[1], input.ExpressionAttributeNames || {});
      const fieldValue = input.ExpressionAttributeValues[equalMatch[2]];
      const prefixMatch = expression.match(/begins_with\(([^,]+),\s*(:\w+)\)/i);
      const prefixField = prefixMatch
        ? resolveFieldName(prefixMatch[1], input.ExpressionAttributeNames || {})
        : undefined;
      const prefixValue = prefixMatch ? String(input.ExpressionAttributeValues[prefixMatch[2]]) : undefined;
      let matches = [...items.values()].filter((item) =>
        item[fieldName] === fieldValue &&
        (!prefixField || String(item[prefixField] || '').startsWith(prefixValue))
      );
      if (input.ScanIndexForward === false) matches = matches.reverse();
      return { Items: matches.map((item) => structuredClone(item)) };
    }
    if (type === 'ScanCommand') {
      return { Items: [...items.values()].map((item) => structuredClone(item)) };
    }
    if (type === 'TransactWriteCommand') {
      const staged = new Map([...items.entries()].map(([key, value]) => [key, structuredClone(value)]));
      try {
        for (const transaction of input.TransactItems) {
          if (transaction.Put) {
            const put = transaction.Put;
            const key = this.keyFor(put.Item);
            if (!this.applyCondition(put.ConditionExpression, staged.get(key) || {}, put)) {
              throw failAws('ConditionalCheckFailedException');
            }
            staged.set(key, structuredClone(put.Item));
          } else if (transaction.Update) {
            const update = transaction.Update;
            const key = this.keyFor(update.Key);
            const current = structuredClone(staged.get(key) || update.Key);
            if (!this.applyCondition(update.ConditionExpression, current, update)) {
              throw failAws('ConditionalCheckFailedException');
            }
            staged.set(key, this.applyUpdateExpression(current, update));
          } else if (transaction.Delete) {
            staged.delete(this.keyFor(transaction.Delete.Key));
          } else {
            throw new Error('MemoryDynamo received an unsupported transaction action');
          }
        }
      } catch (error) {
        throw failAws('TransactionCanceledException', error.message);
      }
      items.clear();
      for (const [key, value] of staged) items.set(key, value);
      return {};
    }

    throw new Error(`MemoryDynamo does not implement ${type}`);
  }
}

class MemoryS3 {
  constructor() {
    this.objects = new Map();
  }

  objectKey(bucket, key) {
    return `${bucket}\u0000${key}`;
  }

  seed(bucket, key, body, versionId = 'v1', tagSet = []) {
    this.objects.set(this.objectKey(bucket, key), { body: Buffer.from(body), versionId, tagSet });
  }

  async send(command) {
    const type = command.constructor.name;
    const input = command.input;
    const key = this.objectKey(input.Bucket, input.Key);
    const object = this.objects.get(key);
    if (type === 'HeadObjectCommand') {
      if (!object) throw failAws('NotFound');
      return { VersionId: object.versionId };
    }
    if (type === 'GetObjectCommand') {
      if (!object) throw failAws('NoSuchKey');
      return { Body: { transformToByteArray: async () => Uint8Array.from(object.body) } };
    }
    if (type === 'GetObjectTaggingCommand') {
      return { TagSet: object?.tagSet || [] };
    }
    if (type === 'PutObjectCommand') {
      this.seed(input.Bucket, input.Key, input.Body || Buffer.alloc(0));
      return {};
    }
    if (type === 'DeleteObjectCommand') {
      this.objects.delete(key);
      return {};
    }
    throw new Error(`MemoryS3 does not implement ${type}`);
  }
}

function makeApiEvent({
  method,
  path: requestPath,
  role = 'candidate',
  userId = 'candidate_1',
  companyId = 'company_1',
  body,
  pathParameters = {},
  sourceIp = '203.0.113.42',
  headers = {}
}) {
  return {
    httpMethod: method,
    path: requestPath,
    pathParameters,
    headers: {
      'x-mock-user-id': userId,
      'x-mock-email': `${userId}@example.test`,
      'x-mock-role': role,
      'x-mock-company-id': companyId,
      ...headers
    },
    requestContext: { identity: { sourceIp }, authorizer: {} },
    body: body === undefined ? null : JSON.stringify(body)
  };
}

function dataOf(response) {
  return JSON.parse(response.body).data;
}

function seedJob(db, { jobId = 'job_001', companyId = 'company_1' } = {}) {
  db.seed({
    PK: `JOB#${jobId}`,
    SK: 'METADATA',
    entityType: 'JOB',
    jobId,
    companyId,
    companyName: 'Example Company',
    title: 'Backend Engineer',
    status: 'OPEN',
    createdBy: 'recruiter_1'
  });
}

async function createDirectApplication({ db, s3, jobId = 'job_001', userId = 'candidate_1', companyId = 'company_1' }) {
  const uploadResponse = await handleApplications(
    makeApiEvent({
      method: 'POST',
      path: '/api/v1/applications/upload-url',
      userId,
      body: { jobId, fileName: '01-high-match-backend.pdf', fileType: 'PDF', fileSize: goodPdf.length }
    }),
    {
      docClient: db,
      s3Client: s3,
      tableName: testTable,
      bucketName: testBucket,
      getSignedUrl: async () => 'memory://presigned-upload'
    }
  );
  assert.equal(uploadResponse.statusCode, 200);
  const upload = dataOf(uploadResponse);
  s3.seed(testBucket, upload.s3Key, goodPdf, 'v1', [{ Key: 'GuardDutyMalwareScanStatus', Value: 'NO_THREATS_FOUND' }]);

  const submitResponse = await handleApplications(
    makeApiEvent({
      method: 'POST',
      path: '/api/v1/applications',
      userId,
      body: {
        jobId,
        documentId: upload.documentId,
        s3Key: upload.s3Key,
        consentAi: true,
        consentTalentPool: true,
        candidateName: 'Test Candidate',
        candidateEmail: `${userId}@example.test`,
        cvName: '01-high-match-backend.pdf'
      }
    }),
    {
      docClient: db,
      s3Client: s3,
      tableName: testTable,
      bucketName: testBucket,
      getSignedUrl: async () => 'memory://presigned'
    }
  );
  return { upload, submitResponse, application: dataOf(submitResponse) };
}

function evaluation88() {
  return {
    totalScore: 88,
    matchLevel: 'STRONG_MATCH',
    criteriaScores: {
      technicalSkills: { score: 36, maxScore: 40, analysis: 'Strong technical skills' },
      workExperience: { score: 27, maxScore: 30, analysis: 'Relevant experience' },
      educationCertifications: { score: 13, maxScore: 15, analysis: 'Relevant education' },
      softSkillsPresentation: { score: 12, maxScore: 15, analysis: 'Clear communication' }
    },
    keyStrengths: ['Node.js', 'AWS'],
    areasForImprovement: ['More leadership examples'],
    executiveSummary: 'Strong candidate for the backend role.',
    suggestedInterviewQuestions: ['Describe a production incident.']
  };
}

test('Journey 1: upload, GuardDuty resolve/idempotency, persist, WebSocket notify, and audited recruiter CV access', async () => {
  const db = new MemoryDynamo();
  const s3 = new MemoryS3();
  seedJob(db);
  const created = await createDirectApplication({ db, s3 });
  assert.equal(created.submitResponse.statusCode, 201);
  const applicationId = created.application.applicationId;
  assert.ok(db.read({ PK: `APP#${applicationId}`, SK: 'METADATA' }));
  assert.ok(db.read({ PK: 'USER#candidate_1', SK: `ACTIVE_APP#job_001` }));
  assert.ok(db.all().some((item) => item.PK === 'USER#candidate_1' && item.SK.startsWith('CONSENT#')));
  assert.ok(db.read({ PK: `DOC#${created.upload.documentId}`, SK: 'METADATA' }));

  const guardDutyEvent = {
    detail: {
      scanResultDetails: { scanResultStatus: 'NO_THREATS_FOUND' },
      s3ObjectDetails: { bucketName: testBucket, objectKey: created.upload.s3Key, versionId: 'v1' }
    }
  };
  const resolveDeps = { docClient: db, s3Client: s3, tableName: testTable, bucketName: testBucket };
  const firstResolve = await resolveAndLock(guardDutyEvent, resolveDeps);
  assert.equal(firstResolve.skip, false);
  assert.equal(db.read({ PK: `APP#${applicationId}`, SK: 'METADATA' }).aiStatus, 'EXTRACTING');
  const duplicateResolve = await resolveAndLock(guardDutyEvent, resolveDeps);
  assert.equal(duplicateResolve.skip, true);
  assert.equal(duplicateResolve.reason, 'ALREADY_PROCESSED');

  const persisted = await persistPipelineResult(
    {
      persistMode: 'COMPLETED',
      applicationId,
      jobId: 'job_001',
      candidateId: 'candidate_1',
      companyId: 'company_1',
      evaluation: evaluation88(),
      modelUsed: 'test-model',
      latencyMs: 1200
    },
    { docClient: db, tableName: testTable }
  );
  assert.equal(persisted.aiStatus, 'COMPLETED');
  assert.equal(db.read({ PK: `APP#${applicationId}`, SK: 'EVAL#v001' }).totalScore, 88);
  assert.equal(db.read({ PK: `APP#${applicationId}`, SK: 'METADATA' }).GSI1SK, `SCORE#088#${applicationId}`);

  db.seed({
    PK: 'WSCONN#ws_candidate', SK: 'METADATA', GSI2PK: 'WSUSER#candidate_1', GSI2SK: 'CONN#ws_candidate',
    connectionId: 'ws_candidate', entityType: 'WS_CONNECTION'
  });
  db.seed({
    PK: 'WSCONN#ws_company', SK: 'METADATA', GSI2PK: 'WSCOMP#company_1', GSI2SK: 'CONN#ws_company',
    connectionId: 'ws_company', entityType: 'WS_CONNECTION'
  });
  const posted = [];
  const notify = await handleNotify(
    { ...persisted, aiStatus: 'COMPLETED', aiScore: 88 },
    {
      docClient: db,
      tableName: testTable,
      wsEndpoint: 'https://ws.example.test/dev',
      apiGwClient: { async send(command) { posted.push(command); return {}; } }
    }
  );
  assert.deepEqual(notify, { sent: 2, failed: 0, cleaned: 0 });
  const messages = posted.map((command) => JSON.parse(Buffer.from(command.input.Data).toString('utf8')));
  assert.ok(messages.every((message) => message.type === 'APPLICATION_AI_STATUS' && message.aiScore === 88));

  const getCvUrl = (requestCompanyId) => handleApplications(
    makeApiEvent({
      method: 'POST',
      path: `/api/v1/applications/${applicationId}/cv-access-url`,
      role: 'recruiter',
      userId: 'recruiter_1',
      companyId: requestCompanyId,
      pathParameters: { id: applicationId },
      sourceIp: '198.51.100.7'
    }),
    {
      docClient: db,
      s3Client: s3,
      tableName: testTable,
      bucketName: testBucket,
      getSignedUrl: async () => 'memory://presigned-cv'
    }
  );
  const allowed = await getCvUrl('company_1');
  assert.equal(allowed.statusCode, 200);
  const accessLog = db.all().find((item) => item.PK === `APP#${applicationId}` && item.entityType === 'CV_ACCESS_LOG');
  assert.equal(accessLog.recruiterId, 'recruiter_1');
  assert.equal(accessLog.sourceIp, '198.51.100.7');
  const denied = await getCvUrl('comp_other');
  assert.equal(denied.statusCode, 403);
});

test('Journey 2: manual-review fallback is completed by recruiter with an immutable audit record', async () => {
  const db = new MemoryDynamo();
  seedJob(db);
  db.seed({
    PK: 'APP#app_manual', SK: 'METADATA', entityType: 'APPLICATION', applicationId: 'app_manual',
    jobId: 'job_001', companyId: 'company_1', candidateId: 'candidate_1', aiStatus: 'SCORING', status: 'SUBMITTED', evalVersion: 0
  });
  const manualState = await persistPipelineResult(
    {
      persistMode: 'MANUAL_REVIEW',
      applicationId: 'app_manual',
      jobId: 'job_001',
      candidateId: 'candidate_1',
      companyId: 'company_1',
      manualReviewReason: 'LOW_OCR_CONFIDENCE'
    },
    { docClient: db, tableName: testTable }
  );
  assert.equal(manualState.aiStatus, 'NEEDS_MANUAL_REVIEW');

  const response = await handleAiReview(
    makeApiEvent({
      method: 'POST',
      path: '/api/v1/applications/app_manual/reviews',
      role: 'recruiter',
      userId: 'recruiter_1',
      companyId: 'company_1',
      headers: { 'x-mock-company-role': 'company_owner' },
      pathParameters: { id: 'app_manual' },
      body: {
        rating: 5,
        comment: 'Strong evidence across the required engineering criteria and project experience.',
        decision: 'SHORTLIST',
        manualScores: {
          technicalSkills: 35,
          workExperience: 25,
          educationCertifications: 12,
          softSkillsPresentation: 13
        }
      }
    }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(response.statusCode, 200);
  const application = db.read({ PK: 'APP#app_manual', SK: 'METADATA' });
  assert.equal(application.aiStatus, 'COMPLETED');
  assert.equal(application.aiScore, 85);
  assert.equal(application.scoredBy, 'HUMAN');
  assert.equal(application.GSI1SK, 'SCORE#085#app_manual');
  const audit = db.all().find((item) => item.PK === 'APP#app_manual' && item.action === 'MANUAL_REVIEW_SCORED');
  assert.equal(audit.actorId, 'recruiter_1');
  assert.equal(audit.details.totalScore, 85);
});

test('Journey 3: duplicate application lock, withdrawal, reapplication, and terminal-state rejection', async () => {
  const db = new MemoryDynamo();
  const s3 = new MemoryS3();
  seedJob(db);
  const first = await createDirectApplication({ db, s3 });
  const duplicateResponse = await handleApplications(
    makeApiEvent({
      method: 'POST',
      path: '/api/v1/applications',
      body: {
        jobId: 'job_001',
        documentId: first.upload.documentId,
        s3Key: first.upload.s3Key,
        consentAi: true,
        consentTalentPool: true
      }
    }),
    { docClient: db, s3Client: s3, tableName: testTable, bucketName: testBucket }
  );
  assert.equal(duplicateResponse.statusCode, 409);
  assert.equal(JSON.parse(duplicateResponse.body).error.code, 'CONFLICT');

  const applicationId = first.application.applicationId;
  const withdrawn = await handleApplications(
    makeApiEvent({
      method: 'POST',
      path: `/api/v1/applications/${applicationId}/withdraw`,
      pathParameters: { id: applicationId }
    }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(withdrawn.statusCode, 200);
  assert.equal(db.read({ PK: `APP#${applicationId}`, SK: 'METADATA' }).status, 'WITHDRAWN');
  assert.equal(db.read({ PK: 'USER#candidate_1', SK: 'ACTIVE_APP#job_001' }), undefined);

  const second = await createDirectApplication({ db, s3 });
  assert.equal(second.submitResponse.statusCode, 201);
  const secondId = second.application.applicationId;
  const secondItem = db.read({ PK: `APP#${secondId}`, SK: 'METADATA' });
  secondItem.status = 'INVITED';
  db.seed(secondItem);
  const rejected = await handleApplications(
    makeApiEvent({
      method: 'POST',
      path: `/api/v1/applications/${secondId}/withdraw`,
      pathParameters: { id: secondId }
    }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(rejected.statusCode, 409);
  assert.equal(db.read({ PK: `APP#${secondId}`, SK: 'METADATA' }).status, 'INVITED');
});

test('Journey 4: talent-pool eligibility and consent revocation remove the saved candidate', async () => {
  const db = new MemoryDynamo();
  seedJob(db);
  db.seed({
    PK: 'APP#app_pool', SK: 'METADATA', entityType: 'APPLICATION', applicationId: 'app_pool', jobId: 'job_001',
    companyId: 'company_1', candidateId: 'candidate_1', candidateName: 'Test Candidate', candidateEmail: 'candidate_1@example.test',
    jobTitle: 'Backend Engineer', aiScore: 88, matchLevel: 'STRONG_MATCH', consentTalentPool: true,
    aiEvaluation: { keyStrengths: ['Node.js', 'AWS'] }
  });
  const saved = await handleAiReview(
    makeApiEvent({
      method: 'POST', path: '/api/v1/talent-pool', role: 'recruiter', userId: 'recruiter_1', companyId: 'company_1',
      body: { applicationId: 'app_pool', tags: ['backend'] }
    }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(saved.statusCode, 201);
  assert.ok(db.read({ PK: 'COMPANY#company_1', SK: 'POOL#candidate_1' }));

  const revoked = await handlePrivacy(
    makeApiEvent({
      method: 'POST', path: '/api/v1/privacy/consent',
      body: { purpose: 'TALENT_POOL', status: 'REVOKED', termsVersion: 'v1.0' }
    }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(revoked.statusCode, 200);
  assert.equal(dataOf(revoked).removedFromPools, 1);
  assert.equal(db.read({ PK: 'COMPANY#company_1', SK: 'POOL#candidate_1' }), undefined);
  assert.equal(db.read({ PK: 'USER#candidate_1', SK: 'PROFILE' }).consentTalentPool, false);
  assert.ok(db.all().some((item) => item.PK === 'USER#candidate_1' && item.entityType === 'CONSENT_LOG' && item.status === 'REVOKED'));
});

test('Journey 5: privacy export, DSR anonymization, S3 deletion, Cognito disable, and Admin RBAC', async () => {
  const db = new MemoryDynamo();
  const s3 = new MemoryS3();
  const candidateId = 'candidate_1';
  const applicationId = 'app_dsr';
  const cvKey = 'quarantine/company_1/job_001/dsr.pdf';
  db.seed({
    PK: `USER#${candidateId}`, SK: 'PROFILE', entityType: 'USER_PROFILE', userId: candidateId,
    fullName: 'Test Candidate', email: 'candidate_1@example.test', phone: '+84901234567', skills: ['Node.js']
  });
  db.seed({
    PK: `APP#${applicationId}`, SK: 'METADATA', entityType: 'APPLICATION', applicationId, jobId: 'job_001',
    jobTitle: 'Backend Engineer', companyId: 'company_1', companyName: 'Example Company', candidateId,
    candidateName: 'Test Candidate', candidateEmail: 'candidate_1@example.test', candidatePhone: '+84901234567',
    GSI2PK: `USER#${candidateId}`, GSI2SK: 'APP#2026-12-08T00:00:00.000Z', s3Key: cvKey,
    status: 'SUBMITTED', aiStatus: 'COMPLETED', aiScore: 88, matchLevel: 'STRONG_MATCH', cvName: 'dsr.pdf'
  });
  db.seed({
    PK: `DSR#request_dsr`, SK: 'METADATA', entityType: 'DSR_REQUEST', requestId: 'request_dsr', userId: candidateId,
    status: 'PENDING_APPROVAL'
  });
  db.seed({
    PK: `USER#${candidateId}`, SK: 'DSR#request_dsr', entityType: 'USER_DSR_COPY', requestId: 'request_dsr', status: 'PENDING_APPROVAL'
  });
  s3.seed(testBucket, cvKey, goodPdf);

  const exported = await handlePrivacy(
    makeApiEvent({ method: 'GET', path: '/api/v1/privacy/export-data', userId: candidateId }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(exported.statusCode, 200);
  assert.equal(dataOf(exported).userProfile.fullName, 'Test Candidate');
  assert.equal(dataOf(exported).applications.length, 1);
  assert.equal(dataOf(exported).applications[0].applicationId, applicationId);

  const cognitoCommands = [];
  const dsrResult = await executeDsrAnonymization(
    { requestId: 'request_dsr', userId: candidateId, cognitoUsername: 'candidate-user', approvedBy: 'admin_1' },
    {
      docClient: db,
      s3Client: s3,
      cognitoClient: { async send(command) { cognitoCommands.push(command); return {}; } },
      tableName: testTable,
      bucketName: testBucket,
      userPoolId: 'test-user-pool'
    }
  );
  assert.equal(dsrResult.status, 'COMPLETED');
  assert.equal(dsrResult.summary.anonymizedApplications, 1);
  assert.equal(s3.objects.has(s3.objectKey(testBucket, cvKey)), false);
  const anonymizedApplication = db.read({ PK: `APP#${applicationId}`, SK: 'METADATA' });
  assert.equal(anonymizedApplication.candidateId, 'ANONYMIZED_USER');
  assert.equal(anonymizedApplication.candidateName, 'ANONYMIZED_USER');
  assert.equal(db.read({ PK: `USER#${candidateId}`, SK: 'PROFILE' }), undefined);
  assert.ok(cognitoCommands.some((command) => command.constructor.name === 'AdminDisableUserCommand'));
  assert.equal(db.read({ PK: 'DSR#request_dsr', SK: 'METADATA' }).status, 'COMPLETED');

  const nonAdmin = await handleAdmin(
    makeApiEvent({ method: 'GET', path: '/api/v1/admin/overview', role: 'candidate', userId: candidateId }),
    { docClient: db, tableName: testTable }
  );
  assert.equal(nonAdmin.statusCode, 403);
});

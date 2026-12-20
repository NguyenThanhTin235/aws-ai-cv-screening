const test = require('node:test');
const assert = require('node:assert');
const { handleJobs } = require('../../../dist/functions/api/jobs/index.js');

const emptyDdb = { async send() { return {}; } };

test('POST /api/v1/jobs rejects unauthenticated requests', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/jobs',
    body: JSON.stringify({ title: 'DevOps Engineer' })
  };

  const response = await handleJobs(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 401);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.success, false);
  assert.strictEqual(body.error.code, 'UNAUTHORIZED');
});

test('POST /api/v1/jobs rejects candidate role (requires recruiter)', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/jobs',
    headers: {
      'x-mock-user-id': 'cdd_123',
      'x-mock-role': 'candidate'
    },
    body: JSON.stringify({ title: 'DevOps Engineer' })
  };

  const response = await handleJobs(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 403);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'FORBIDDEN');
});

test('POST /api/v1/jobs rejects invalid Rubric weights not summing to 100', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/jobs',
    headers: {
      'x-mock-user-id': 'rct_123',
      'x-mock-role': 'recruiter',
      'x-mock-company-id': 'comp_test_01'
    },
    body: JSON.stringify({
      title: 'Senior DevOps Engineer',
      companyId: 'comp_test_01',
      description: 'Mô tả công việc...',
      rubricWeights: {
        skills: 40,
        experience: 40,
        education: 15,
        culture: 15 // sum = 110 != 100
      }
    })
  };

  const response = await handleJobs(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 400);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'BAD_REQUEST');
  assert.ok(body.error.message.includes('100 điểm'));
});

test('POST /api/v1/jobs enforces company isolation (Anti-IDOR)', async () => {
  const event = {
    httpMethod: 'POST',
    path: '/api/v1/jobs',
    headers: {
      'x-mock-user-id': 'rct_123',
      'x-mock-role': 'recruiter',
      'x-mock-company-id': 'comp_my_company'
    },
    body: JSON.stringify({
      title: 'DevOps Lead',
      companyId: 'comp_other_company', // Mismatched company!
      description: 'Mô tả...'
    })
  };

  const response = await handleJobs(event, { docClient: emptyDdb, tableName: 'test-table' });
  assert.strictEqual(response.statusCode, 403);
  const body = JSON.parse(response.body);
  assert.strictEqual(body.error.code, 'FORBIDDEN');
  assert.ok(body.error.message.includes('IDOR Guard'));
});

test('GET /api/v1/jobs/{id} strips createdByEmail for public callers and hides unapproved jobs anonymously', async () => {
  const approvedJobDdb = {
    async send() {
      return {
        Item: {
          PK: 'JOB#job_pub_1',
          SK: 'METADATA',
          jobId: 'job_pub_1',
          companyId: 'comp_1',
          title: 'Cloud Architect',
          moderationStatus: 'APPROVED',
          createdByEmail: 'recruiter-secret@company.vn'
        }
      };
    }
  };
  const pubRes = await handleJobs(
    { httpMethod: 'GET', path: '/api/v1/jobs/job_pub_1', pathParameters: { id: 'job_pub_1' } },
    { docClient: approvedJobDdb, tableName: 'test-table' }
  );
  assert.strictEqual(pubRes.statusCode, 200);
  const pubBody = JSON.parse(pubRes.body);
  assert.strictEqual(pubBody.data.createdByEmail, undefined);
  assert.strictEqual(pubBody.data.title, 'Cloud Architect');

  const pendingJobDdb = {
    async send() {
      return {
        Item: {
          PK: 'JOB#job_pend_1',
          SK: 'METADATA',
          jobId: 'job_pend_1',
          companyId: 'comp_1',
          title: 'Pending Job',
          moderationStatus: 'PENDING',
          createdByEmail: 'recruiter-secret@company.vn'
        }
      };
    }
  };
  const pendRes = await handleJobs(
    { httpMethod: 'GET', path: '/api/v1/jobs/job_pend_1', pathParameters: { id: 'job_pend_1' } },
    { docClient: pendingJobDdb, tableName: 'test-table' }
  );
  assert.strictEqual(pendRes.statusCode, 404);
});

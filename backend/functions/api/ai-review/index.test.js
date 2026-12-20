import test from 'node:test';
import assert from 'node:assert/strict';

import { handleAiReview } from '../../../dist/functions/api/ai-review/index.js';

function makeEvent(overrides = {}) {
  return {
    httpMethod: 'GET',
    path: '/api/v1/applications/app_1/ai-report',
    pathParameters: { id: 'app_1' },
    headers: {
      'x-mock-user-id': 'usr_rct_1',
      'x-mock-email': 'hr@comp1.com',
      'x-mock-role': 'recruiter',
      'x-mock-company-role': 'company_owner',
      'x-mock-company-id': 'comp_1'
    },
    requestContext: {},
    body: null,
    ...overrides
  };
}

test('GET /ai-report enforces cross-company Anti-IDOR (403)', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK?.startsWith('USER#') || cmd.input?.Key?.PK === 'RBAC#ROLE') return {};
      return {
        Item: {
          applicationId: 'app_1',
          companyId: 'comp_OTHER',
          candidateId: 'usr_cand_1'
        }
      };
    }
  };

  const res = await handleAiReview(makeEvent(), { docClient: mockDdb });
  assert.equal(res.statusCode, 403);
});

test('POST /rescore returns 429 RATE_LIMIT_EXCEEDED when rate limit ConditionExpression fails', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        if (cmd.input?.Key?.PK?.startsWith('USER#') || cmd.input?.Key?.PK === 'RBAC#ROLE') return {};
        return {
          Item: { applicationId: 'app_1', companyId: 'comp_1', aiStatus: 'COMPLETED' }
        };
      }
      if (cmd.constructor.name === 'UpdateCommand') {
        const err = new Error('Limit reached');
        err.name = 'ConditionalCheckFailedException';
        throw err;
      }
      return {};
    }
  };

  const res = await handleAiReview(
    makeEvent({
      httpMethod: 'POST',
      path: '/api/v1/applications/app_1/rescore'
    }),
    { docClient: mockDdb }
  );
  assert.equal(res.statusCode, 429);
  const body = JSON.parse(res.body);
  assert.equal(body.error.code, 'RATE_LIMIT_EXCEEDED');
});

test('POST /reviews with manualScores updates NEEDS_MANUAL_REVIEW to COMPLETED and writes GSI1SK', async () => {
  const txCalls = [];
  const mockDdb = {
    async send(cmd) {
      if (cmd.constructor.name === 'GetCommand') {
        if (cmd.input?.Key?.PK?.startsWith('USER#') || cmd.input?.Key?.PK === 'RBAC#ROLE') return {};
        return {
          Item: {
            applicationId: 'app_1',
            companyId: 'comp_1',
            candidateId: 'usr_cand_1',
            jobId: 'job_1',
            aiStatus: 'NEEDS_MANUAL_REVIEW',
            evalVersion: 0
          }
        };
      }
      if (cmd.constructor.name === 'TransactWriteCommand') {
        txCalls.push(cmd);
        return {};
      }
      return {};
    }
  };

  const res = await handleAiReview(
    makeEvent({
      httpMethod: 'POST',
      path: '/api/v1/applications/app_1/reviews',
      body: JSON.stringify({
        rating: 5,
        comment: 'Ứng viên có kinh nghiệm thực tế rất tốt với hệ thống phân tán.',
        decision: 'SHORTLIST',
        manualScores: {
          technicalSkills: 35,
          workExperience: 25,
          educationCertifications: 12,
          softSkillsPresentation: 13
        }
      })
    }),
    { docClient: mockDdb }
  );

  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.data.aiStatus, 'COMPLETED');
  assert.equal(body.data.aiScore, 85);
  assert.equal(body.data.scoredBy, 'HUMAN');
  assert.equal(txCalls.length, 1);
  assert.equal(
    txCalls[0].input.TransactItems[2].Update.ExpressionAttributeValues[':gsi1sk'],
    'SCORE#085#app_1'
  );
  const auditPut = txCalls[0].input.TransactItems[3].Put;
  assert.equal(auditPut.Item.entityType, 'AUDIT_TRAIL');
  assert.equal(auditPut.Item.action, 'MANUAL_REVIEW_SCORED');
  assert.equal(auditPut.Item.actorId, 'usr_rct_1');
  assert.equal(auditPut.Item.details.totalScore, 85);
});

test('POST /talent-pool rejects when consentTalentPool is false (BR-POOL-02)', async () => {
  const mockDdb = {
    async send(cmd) {
      if (cmd.input?.Key?.PK?.startsWith('USER#') || cmd.input?.Key?.PK === 'RBAC#ROLE') return {};
      return {
        Item: {
          applicationId: 'app_1',
          companyId: 'comp_1',
          candidateId: 'usr_cand_1',
          matchLevel: 'STRONG_MATCH',
          consentTalentPool: false
        }
      };
    }
  };

  const res = await handleAiReview(
    makeEvent({
      httpMethod: 'POST',
      path: '/api/v1/talent-pool',
      body: JSON.stringify({ applicationId: 'app_1' })
    }),
    { docClient: mockDdb }
  );
  assert.equal(res.statusCode, 403);
});

function makeInterviewerEvent(overrides = {}) {
  return makeEvent({
    headers: {
      'x-mock-user-id': 'usr_interviewer_1',
      'x-mock-email': 'interviewer@example.test',
      'x-mock-platform-role': 'recruiter',
      'x-mock-company-role': 'interviewer',
      'x-mock-company-id': 'comp_1'
    },
    ...overrides
  });
}

function makeApplicationAndJobDdb() {
  return {
    async send(command) {
      if (command.constructor.name === 'GetCommand') {
        if (command.input.Key.PK.startsWith('APP#')) {
          return { Item: { applicationId: 'app_1', companyId: 'comp_1', candidateId: 'usr_cand_1', jobId: 'job_1' } };
        }
        if (command.input.Key.PK.startsWith('JOB#')) {
          return { Item: { jobId: 'job_1', companyId: 'comp_1', createdBy: 'usr_other' } };
        }
      }
      if (command.constructor.name === 'QueryCommand') return { Items: [] };
      return {};
    }
  };
}

test('Interviewer can read an application AI report', async () => {
  const response = await handleAiReview(makeInterviewerEvent(), { docClient: makeApplicationAndJobDdb() });
  assert.equal(response.statusCode, 200);
});

test('Interviewer can submit a comment review without a hiring decision', async () => {
  const response = await handleAiReview(
    makeInterviewerEvent({
      httpMethod: 'POST',
      path: '/api/v1/applications/app_1/reviews',
      body: JSON.stringify({ rating: 4, comment: 'Đã rà soát kinh nghiệm chuyên môn.', decision: 'COMMENT' })
    }),
    { docClient: makeApplicationAndJobDdb() }
  );
  assert.equal(response.statusCode, 200);
});

test('Interviewer cannot rescore, submit a decision, write manual scores, or manage talent pool', async () => {
  const requests = [
    { httpMethod: 'POST', path: '/api/v1/applications/app_1/rescore' },
    {
      httpMethod: 'POST',
      path: '/api/v1/applications/app_1/reviews',
      body: JSON.stringify({ rating: 4, comment: 'Đề nghị tuyển dụng.', decision: 'SHORTLIST' })
    },
    {
      httpMethod: 'POST',
      path: '/api/v1/applications/app_1/reviews',
      body: JSON.stringify({ rating: 4, comment: 'Đánh giá thủ công.', manualScores: { technicalSkills: 30 } })
    },
    { httpMethod: 'POST', path: '/api/v1/talent-pool', body: JSON.stringify({ applicationId: 'app_1' }) }
  ];
  for (const request of requests) {
    const response = await handleAiReview(makeInterviewerEvent(request), { docClient: makeApplicationAndJobDdb() });
    assert.equal(response.statusCode, 403, request.path);
    assert.equal(JSON.parse(response.body).error.code, 'FORBIDDEN', request.path);
  }
});

test('Recruiter member cannot read reports for another member job', async () => {
  const response = await handleAiReview(
    makeEvent({
      headers: {
        'x-mock-user-id': 'usr_member_1',
        'x-mock-platform-role': 'recruiter',
        'x-mock-company-role': 'recruiter_member',
        'x-mock-company-id': 'comp_1'
      }
    }),
    { docClient: makeApplicationAndJobDdb() }
  );
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error.code, 'FORBIDDEN');
});

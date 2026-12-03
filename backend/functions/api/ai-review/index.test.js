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
      'x-mock-company-id': 'comp_1'
    },
    requestContext: {},
    body: null,
    ...overrides
  };
}

test('GET /ai-report enforces cross-company Anti-IDOR (403)', async () => {
  const mockDdb = {
    async send() {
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
    async send() {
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

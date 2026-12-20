import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { ApiGatewayManagementApiClient, PostToConnectionCommand } from '@aws-sdk/client-apigatewaymanagementapi';
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import {
  requireActiveAuth,
  assertPermission,
  assertCompanyAccess,
  assertJobReadAccess,
  assertJobOwnership,
  AuthError
} from '../../../shared/tenant-guard.js';
import {
  AIEvaluationSchema,
  padScore,
  computeMatchLevel
} from '../../../shared/ai/evaluation-schema.js';
import { buildRediscoveryUserPrompt } from '../../../shared/ai/prompts.js';
import { rediscoverTalent } from '../../../shared/ai/bedrock-client.js';
import { sendTemplatedEmail } from '../../../shared/email/ses-service.js';
import { buildTalentPoolInviteEmail } from '../../../shared/email/templates.js';
import { publishNotificationEvent } from '../../../shared/notifications/publisher.js';

const region = process.env.AWS_REGION || 'us-east-1';
const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN || '';
const WS_API_ENDPOINT = process.env.WS_API_ENDPOINT || '';

const defaultSfn = new SFNClient({ region });

export interface AiReviewDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  sfnClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  bedrockClient?: { send: (cmd: unknown) => Promise<unknown> };
  tableName?: string;
  stateMachineArn?: string;
}

function normalizeId(raw: string, prefix: string): string {
  return raw.startsWith(prefix) ? raw : `${prefix}${raw}`;
}

const wsClientCache = new Map<string, ApiGatewayManagementApiClient>();

function getWsClient(endpoint: string): ApiGatewayManagementApiClient {
  let client = wsClientCache.get(endpoint);
  if (!client) {
    client = new ApiGatewayManagementApiClient({ endpoint });
    wsClientCache.set(endpoint, client);
  }
  return client;
}

function isGoneWsError(err: unknown): boolean {
  const e = err as { name?: string; statusCode?: number; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'GoneException' || e?.statusCode === 410 || e?.$metadata?.httpStatusCode === 410;
}

async function pushWsStatusBestEffort(
  ddb: { send: (cmd: unknown) => Promise<Record<string, unknown>> },
  tableName: string,
  payload: {
    applicationId: string;
    jobId?: string;
    candidateId?: string;
    companyId?: string;
    aiStatus: string;
    aiScore?: number;
    matchLevel?: string;
  }
) {
  if (!WS_API_ENDPOINT) return;
  try {
    const wsClient = getWsClient(WS_API_ENDPOINT);
    const queryConn = async (pk: string) => {
      const r = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI2',
          KeyConditionExpression: 'GSI2PK = :pk AND begins_with(GSI2SK, :p)',
          ExpressionAttributeValues: { ':pk': pk, ':p': 'CONN#' }
        })
      );
      return ((r.Items as Array<Record<string, unknown>>) || [])
        .map((i) => String(i.connectionId || ''))
        .filter(Boolean);
    };

    const [c1, c2] = await Promise.all([
      payload.candidateId ? queryConn(`WSUSER#${payload.candidateId}`) : Promise.resolve([]),
      payload.companyId ? queryConn(`WSCOMP#${payload.companyId}`) : Promise.resolve([])
    ]);
    const conns = new Set([...c1, ...c2]);
    const data = Buffer.from(
      JSON.stringify({
        type: 'APPLICATION_AI_STATUS',
        ...payload,
        at: new Date().toISOString()
      })
    );
    await Promise.all(
      Array.from(conns).map((cid) =>
        wsClient
          .send(new PostToConnectionCommand({ ConnectionId: cid, Data: data }))
          .catch(async (err: unknown) => {
            if (isGoneWsError(err)) {
              await Promise.allSettled([
                ddb.send(new DeleteCommand({ TableName: tableName, Key: { PK: `WSCONN#${cid}`, SK: 'METADATA' } })),
                ddb.send(new DeleteCommand({ TableName: tableName, Key: { PK: `WSCONN_COMP#${cid}`, SK: 'METADATA' } }))
              ]);
            }
          })
      )
    );
  } catch {
    // Non-blocking best-effort notification
  }
}

export async function handleAiReview(
  event: APIGatewayProxyEvent,
  deps: AiReviewDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const sfn = deps.sfnClient || (defaultSfn as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const stateMachineArn = deps.stateMachineArn || STATE_MACHINE_ARN;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    // 1. GET /api/v1/applications/{id}/ai-report
    if (method === 'GET' && path.includes('/applications/') && path.endsWith('/ai-report')) {
      const user = await requireActiveAuth(event, ddb, tableName);

      const rawId = pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '';
      const applicationId = normalizeId(rawId, 'app_');

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );
      const app = appRes.Item as Record<string, unknown> | undefined;
      if (!app) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }

      if (user.platformRole === 'candidate') {
        if (app.candidateId !== user.userId) {
          return errorResponse('FORBIDDEN', 'Bạn không có quyền xem báo cáo của đơn ứng tuyển này.', 403);
        }
      } else {
        assertPermission(user, 'applications:read');
        if (user.platformRole === 'recruiter') {
          assertCompanyAccess(user, String(app.companyId || ''));
          if (app.jobId) {
            const jobRes = await ddb.send(new GetCommand({
              TableName: tableName,
              Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
            }));
            if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
            assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);
          }
        }
      }

      const evalsRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
          ExpressionAttributeValues: {
            ':pk': `APP#${applicationId}`,
            ':prefix': 'EVAL#v'
          },
          ScanIndexForward: false
        })
      );

      const rawEvaluation = app.aiEvaluation as Record<string, unknown> | undefined;
      const evaluation =
        user.role === 'candidate' && rawEvaluation
          ? { ...rawEvaluation, suggestedInterviewQuestions: undefined }
          : rawEvaluation || null;

      return successResponse({
        applicationId,
        aiStatus: app.aiStatus || 'PENDING',
        aiScore: app.aiScore ?? 0,
        matchLevel: app.matchLevel || 'PENDING',
        scoredBy: app.scoredBy || 'AI',
        manualReviewReason: app.manualReviewReason,
        failureReason: app.failureReason,
        evaluatedAt: app.evaluatedAt,
        aiEvaluation: evaluation,
        versions: user.role === 'candidate' ? [] : evalsRes.Items || []
      });
    }

    // 2. GET /api/v1/applications/{id}/reviews
    if (method === 'GET' && path.includes('/applications/') && path.endsWith('/reviews')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'applications:read');

      const rawId = pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '';
      const applicationId = normalizeId(rawId, 'app_');

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );
      const app = appRes.Item as Record<string, unknown> | undefined;
      if (!app) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }
      assertCompanyAccess(user, String(app.companyId || ''));
      if (app.jobId) {
        const jobRes = await ddb.send(new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
        }));
        if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
        assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);
      }

      const [reviewsRes, auditRes] = await Promise.all([
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: { ':pk': `APP#${applicationId}`, ':prefix': 'REVIEW#' }
          })
        ),
        ddb.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
            ExpressionAttributeValues: { ':pk': `APP#${applicationId}`, ':prefix': 'AUDIT#' },
            ScanIndexForward: false
          })
        )
      ]);

      return successResponse({
        applicationId,
        reviews: reviewsRes.Items || [],
        auditTrail: auditRes.Items || []
      });
    }

    // 3. POST /api/v1/applications/{id}/reviews (including A2I Manual Review Override)
    if (method === 'POST' && path.includes('/applications/') && path.endsWith('/reviews')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'applications:review');

      const rawId = pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '';
      const applicationId = normalizeId(rawId, 'app_');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu đánh giá', 400);
      }
      const body = JSON.parse(event.body) as Record<string, unknown>;
      const rating = Number(body.rating || 0);
      const comment = String(body.comment || '').trim();
      const decision = String(body.decision || 'COMMENT');

      if (rating < 1 || rating > 5) {
        return errorResponse('BAD_REQUEST', 'Điểm sao (rating) phải từ 1 đến 5', 400);
      }

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );
      const app = appRes.Item as Record<string, unknown> | undefined;
      if (!app) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }
      assertCompanyAccess(user, String(app.companyId || ''));
      if (app.jobId) {
        const jobRes = await ddb.send(new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
        }));
        if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
        assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);
      }
      if (body.manualScores) assertPermission(user, 'applications:rescore');
      if (decision !== 'COMMENT') assertPermission(user, 'applications:decide');

      const now = new Date().toISOString();
      const auditId = `aud_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      // Check if this is a Manual Review Score Override for NEEDS_MANUAL_REVIEW
      const manualScores = body.manualScores as Record<string, unknown> | undefined;
      if (manualScores) {
        const tech = Number(manualScores.technicalSkills || 0);
        const exp = Number(manualScores.workExperience || 0);
        const edu = Number(manualScores.educationCertifications || 0);
        const soft = Number(manualScores.softSkillsPresentation || 0);
        const total = tech + exp + edu + soft;

        const manualEval = {
          totalScore: total,
          matchLevel: computeMatchLevel(total),
          criteriaScores: {
            technicalSkills: {
              score: tech,
              maxScore: 40,
              analysis: String(manualScores.technicalAnalysis || 'Đánh giá thủ công bởi nhà tuyển dụng.')
            },
            workExperience: {
              score: exp,
              maxScore: 30,
              analysis: String(manualScores.experienceAnalysis || 'Đánh giá thủ công bởi nhà tuyển dụng.')
            },
            educationCertifications: {
              score: edu,
              maxScore: 15,
              analysis: String(manualScores.educationAnalysis || 'Đánh giá thủ công bởi nhà tuyển dụng.')
            },
            softSkillsPresentation: {
              score: soft,
              maxScore: 15,
              analysis: String(manualScores.softSkillsAnalysis || 'Đánh giá thủ công bởi nhà tuyển dụng.')
            }
          },
          keyStrengths: Array.isArray(manualScores.keyStrengths) && manualScores.keyStrengths.length > 0
            ? (manualScores.keyStrengths as string[])
            : ['Đánh giá trực tiếp bởi HR'],
          areasForImprovement: Array.isArray(manualScores.areasForImprovement) && manualScores.areasForImprovement.length > 0
            ? (manualScores.areasForImprovement as string[])
            : ['Cần trao đổi thêm khi phỏng vấn'],
          executiveSummary:
            comment.length >= 20
              ? comment
              : `Hồ sơ được nhà tuyển dụng ${user.fullName || user.email} chấm điểm thủ công (${total}/100).`,
          suggestedInterviewQuestions: [
            'Trao đổi sâu hơn về các dự án trọng tâm trong CV.',
            'Xác minh mức độ phù hợp văn hóa và kỳ vọng công việc.'
          ]
        };

        const validated = AIEvaluationSchema.safeParse(manualEval);
        if (!validated.success) {
          return errorResponse(
            'BAD_REQUEST',
            'Điểm Rubric chấm tay không hợp lệ: ' + validated.error.issues.map((i) => i.message).join('; '),
            400
          );
        }

        const nextVersion = (typeof app.evalVersion === 'number' ? app.evalVersion : 0) + 1;
        const evalSk = `EVAL#v${String(nextVersion).padStart(3, '0')}`;
        const gsi1Sk = `SCORE#${padScore(total)}#${applicationId}`;

        try {
          await ddb.send(
            new TransactWriteCommand({
              TransactItems: [
                {
                  Put: {
                    TableName: tableName,
                    Item: {
                      PK: `APP#${applicationId}`,
                      SK: `REVIEW#${user.userId}`,
                      entityType: 'APPLICATION_REVIEW',
                      applicationId,
                      reviewerId: user.userId,
                      reviewerName: user.fullName || user.email,
                      rating,
                      comment,
                      decision,
                      updatedAt: now
                    }
                  }
                },
                {
                  Put: {
                    TableName: tableName,
                    Item: {
                      PK: `APP#${applicationId}`,
                      SK: evalSk,
                      entityType: 'AI_EVAL_VERSION',
                      applicationId,
                      version: nextVersion,
                      evaluation: validated.data,
                      totalScore: total,
                      matchLevel: validated.data.matchLevel,
                      modelUsed: 'HUMAN_REVIEWER',
                      scoredBy: 'HUMAN',
                      evaluatedAt: now
                    }
                  }
                },
                {
                  Update: {
                    TableName: tableName,
                    Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
                    UpdateExpression:
                      'SET aiStatus = :completed, aiScore = :score, matchLevel = :ml, aiEvaluation = :eval, GSI1SK = :gsi1sk, evalVersion = :ver, scoredBy = :human, evaluatedAt = :now, updatedAt = :now',
                    ConditionExpression: 'aiStatus = :needsManual',
                    ExpressionAttributeValues: {
                      ':completed': 'COMPLETED',
                      ':needsManual': 'NEEDS_MANUAL_REVIEW',
                      ':score': total,
                      ':ml': validated.data.matchLevel,
                      ':eval': validated.data,
                      ':gsi1sk': gsi1Sk,
                      ':ver': nextVersion,
                      ':human': 'HUMAN',
                      ':now': now
                    }
                  }
                },
                {
                  Put: {
                    TableName: tableName,
                    Item: {
                      PK: `APP#${applicationId}`,
                      SK: `AUDIT#${now}#${auditId}`,
                      GSI1PK: `ACTOR#${user.userId}`,
                      GSI1SK: `AUDIT#${now}`,
                      entityType: 'AUDIT_TRAIL',
                      applicationId,
                      actorId: user.userId,
                      actorRole: user.role,
                      action: 'MANUAL_REVIEW_SCORED',
                      details: { totalScore: total, rating, decision },
                      timestamp: now
                    }
                  }
                }
              ]
            })
          );
        } catch (err: unknown) {
          if ((err as { name?: string })?.name === 'TransactionCanceledException') {
            return errorResponse(
              'CONFLICT',
              'Đơn ứng tuyển không ở trạng thái NEEDS_MANUAL_REVIEW hoặc đang được xử lý.',
              409
            );
          }
          throw err;
        }

        await pushWsStatusBestEffort(ddb, tableName, {
          applicationId,
          jobId: String(app.jobId || ''),
          candidateId: String(app.candidateId || ''),
          companyId: String(app.companyId || ''),
          aiStatus: 'COMPLETED',
          aiScore: total,
          matchLevel: validated.data.matchLevel
        });

        return successResponse({
          applicationId,
          aiStatus: 'COMPLETED',
          aiScore: total,
          matchLevel: validated.data.matchLevel,
          scoredBy: 'HUMAN'
        });
      }

      // Standard HR review (rating + comment + audit trail + aggregate update)
      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            PK: `APP#${applicationId}`,
            SK: `REVIEW#${user.userId}`,
            entityType: 'APPLICATION_REVIEW',
            applicationId,
            reviewerId: user.userId,
            reviewerName: user.fullName || user.email,
            rating,
            comment,
            decision,
            updatedAt: now
          }
        })
      );

      const allReviewsRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
          ExpressionAttributeValues: { ':pk': `APP#${applicationId}`, ':prefix': 'REVIEW#' }
        })
      );
      const reviews = (allReviewsRes.Items as Array<Record<string, unknown>>) || [];
      const reviewCount = reviews.length;
      const avgRating =
        reviewCount > 0
          ? Number(
              (
                reviews.reduce((acc, r) => acc + Number(r.rating || 0), 0) / reviewCount
              ).toFixed(2)
            )
          : rating;

      await Promise.all([
        ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
            UpdateExpression:
              'SET reviewCount = :rc, avgRating = :ar, latestReviewedAt = :now, updatedAt = :now',
            ExpressionAttributeValues: { ':rc': reviewCount, ':ar': avgRating, ':now': now }
          })
        ),
        ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              PK: `APP#${applicationId}`,
              SK: `AUDIT#${now}#${auditId}`,
              GSI1PK: `ACTOR#${user.userId}`,
              GSI1SK: `AUDIT#${now}`,
              entityType: 'AUDIT_TRAIL',
              applicationId,
              actorId: user.userId,
              actorRole: user.role,
              action: 'HR_REVIEW_SUBMITTED',
              details: { rating, decision },
              timestamp: now
            }
          })
        )
      ]);

      return successResponse({
        applicationId,
        reviewCount,
        avgRating,
        latestReviewedAt: now
      });
    }

    // 4. POST /api/v1/applications/{id}/rescore
    if (method === 'POST' && path.includes('/applications/') && path.endsWith('/rescore')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'applications:rescore');

      const rawId = pathParams.id || path.split('/applications/')[1]?.split('/')[0] || '';
      const applicationId = normalizeId(rawId, 'app_');

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );
      const app = appRes.Item as Record<string, unknown> | undefined;
      if (!app) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }
      assertCompanyAccess(user, String(app.companyId || ''));
      if (app.jobId) {
        const jobRes = await ddb.send(new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
        }));
        if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
        assertJobOwnership(user, jobRes.Item as Record<string, unknown>);
      }

      const now = new Date().toISOString();
      const hourSlot = now.slice(0, 13);
      const rateLimitTtl = Math.floor(Date.now() / 1000) + 3600;
      let remainingRescoresThisHour = 2;

      try {
        const rateRes = await ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `RATELIMIT#${applicationId}`, SK: `RESCORE#${hourSlot}` },
            UpdateExpression: 'SET #cnt = if_not_exists(#cnt, :zero) + :one, expire_at = :ttl',
            ConditionExpression: 'attribute_not_exists(#cnt) OR #cnt < :max',
            ExpressionAttributeNames: { '#cnt': 'count' },
            ExpressionAttributeValues: {
              ':zero': 0,
              ':one': 1,
              ':max': 3,
              ':ttl': rateLimitTtl
            },
            ReturnValues: 'ALL_NEW'
          })
        );
        const usedCount = Number((rateRes.Attributes as Record<string, unknown> | undefined)?.count || 1);
        remainingRescoresThisHour = Math.max(0, 3 - usedCount);
      } catch (rateErr: unknown) {
        if ((rateErr as { name?: string })?.name === 'ConditionalCheckFailedException') {
          return errorResponse(
            'RATE_LIMIT_EXCEEDED',
            'Đã vượt quá giới hạn chấm điểm lại (tối đa 3 lần/giờ cho mỗi hồ sơ).',
            429
          );
        }
        throw rateErr;
      }

      try {
        await ddb.send(
          new UpdateCommand({
            TableName: tableName,
            Key: { PK: `APP#${applicationId}`, SK: 'METADATA' },
            UpdateExpression: 'SET aiStatus = :pending, updatedAt = :now',
            ConditionExpression: 'aiStatus IN (:completed, :failed, :manual)',
            ExpressionAttributeValues: {
              ':pending': 'PENDING',
              ':completed': 'COMPLETED',
              ':failed': 'FAILED',
              ':manual': 'NEEDS_MANUAL_REVIEW',
              ':now': now
            }
          })
        );
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'ConditionalCheckFailedException') {
          return errorResponse('CONFLICT', 'Hồ sơ hiện đang trong quá trình xử lý AI.', 409);
        }
        throw err;
      }

      if (stateMachineArn) {
        await sfn.send(
          new StartExecutionCommand({
            stateMachineArn,
            input: JSON.stringify({ mode: 'RESCORE', applicationId })
          })
        );
      }

      return successResponse(
        {
          applicationId,
          aiStatus: 'PENDING',
          remainingRescoresThisHour,
          message: 'Đã kích hoạt chấm điểm lại AI'
        },
        undefined,
        202
      );
    }

    // 5. GET /api/v1/jobs/{id}/skill-gap-analytics
    if (method === 'GET' && path.includes('/jobs/') && path.endsWith('/skill-gap-analytics')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'applications:read');

      const rawJobId = pathParams.id || path.split('/jobs/')[1]?.split('/')[0] || '';
      const jobId = normalizeId(rawJobId, 'job_');

      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );
      const job = jobRes.Item as Record<string, unknown> | undefined;
      if (!job) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }
      assertJobReadAccess(user, job);

      const appsRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :jpk AND begins_with(GSI1SK, :scorePrefix)',
          ExpressionAttributeValues: { ':jpk': `JOB#${jobId}`, ':scorePrefix': 'SCORE#' }
        })
      );

      const completed = ((appsRes.Items as Array<Record<string, unknown>>) || []).filter(
        (a) => a.aiStatus === 'COMPLETED' && a.aiEvaluation
      );

      const gapCounts = new Map<string, number>();
      let sumTech = 0;
      let sumExp = 0;
      let sumEdu = 0;
      let sumSoft = 0;

      for (const app of completed) {
        const ev = app.aiEvaluation as Record<string, unknown>;
        const criteria = (ev.criteriaScores || {}) as Record<string, { score?: number }>;
        sumTech += Number(criteria.technicalSkills?.score || 0);
        sumExp += Number(criteria.workExperience?.score || 0);
        sumEdu += Number(criteria.educationCertifications?.score || 0);
        sumSoft += Number(criteria.softSkillsPresentation?.score || 0);

        const areas = Array.isArray(ev.areasForImprovement) ? (ev.areasForImprovement as string[]) : [];
        for (const area of areas) {
          const key = area.trim();
          if (key) gapCounts.set(key, (gapCounts.get(key) || 0) + 1);
        }
      }

      const n = completed.length || 1;
      const topGaps = Array.from(gapCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([gap, count]) => ({ gap, count, percentage: Math.round((count / n) * 100) }));

      return successResponse({
        jobId,
        totalCompleted: completed.length,
        averageCriteria: {
          technicalSkills: completed.length ? Number((sumTech / n).toFixed(1)) : 0,
          workExperience: completed.length ? Number((sumExp / n).toFixed(1)) : 0,
          educationCertifications: completed.length ? Number((sumEdu / n).toFixed(1)) : 0,
          softSkillsPresentation: completed.length ? Number((sumSoft / n).toFixed(1)) : 0
        },
        topGaps
      });
    }

    // 6. POST /api/v1/talent-pool
    if (method === 'POST' && path.endsWith('/talent-pool')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'talent_pool:manage');

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu lưu kho tài năng', 400);
      }
      const body = JSON.parse(event.body) as Record<string, unknown>;
      const applicationId = String(body.applicationId || '');
      if (!applicationId) {
        return errorResponse('BAD_REQUEST', 'applicationId là bắt buộc', 400);
      }

      const appRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `APP#${applicationId}`, SK: 'METADATA' }
        })
      );
      const app = appRes.Item as Record<string, unknown> | undefined;
      if (!app) {
        return errorResponse('NOT_FOUND', `Không tìm thấy đơn ứng tuyển: ${applicationId}`, 404);
      }
      assertCompanyAccess(user, String(app.companyId || ''));
      if (app.jobId) {
        const jobRes = await ddb.send(new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${String(app.jobId)}`, SK: 'METADATA' }
        }));
        if (!jobRes.Item) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
        assertJobReadAccess(user, jobRes.Item as Record<string, unknown>);
      }

      // BR-POOL-01: STRONG_MATCH, GOOD_MATCH, or POTENTIAL_MATCH only
      const matchLevel = String(app.matchLevel || '');
      if (matchLevel !== 'STRONG_MATCH' && matchLevel !== 'POTENTIAL_MATCH' && matchLevel !== 'GOOD_MATCH') {
        return errorResponse(
          'BAD_REQUEST',
          'Chỉ có thể lưu ứng viên đạt mức Rất phù hợp hoặc Tiềm năng vào Kho tài năng.',
          400
        );
      }

      // BR-POOL-02: Explicit Talent Pool consent
      if (app.consentTalentPool !== true) {
        return errorResponse(
          'FORBIDDEN',
          'Ứng viên chưa đồng ý cho phép lưu hồ sơ vào Kho tài năng doanh nghiệp (BR-POOL-02).',
          403
        );
      }

      const companyId = String(app.companyId);
      const candidateId = String(app.candidateId);
      const aiScore = Number(app.aiScore || 0);
      const now = new Date().toISOString();
      const ev = (app.aiEvaluation || {}) as Record<string, unknown>;

      await ddb.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            PK: `COMPANY#${companyId}`,
            SK: `POOL#${candidateId}`,
            GSI1PK: `POOL#${companyId}`,
            GSI1SK: `SCORE#${padScore(aiScore)}#${candidateId}`,
            GSI2PK: `USER#${candidateId}`,
            GSI2SK: `COMPANY#${companyId}`,
            entityType: 'TALENT_POOL',
            companyId,
            candidateId,
            candidateName: app.candidateName || 'Ứng viên',
            candidateEmail: app.candidateEmail || '',
            sourceApplicationId: applicationId,
            pastRole: app.jobTitle || '',
            aiScore,
            matchLevel,
            keyStrengths: ev.keyStrengths || [],
            tags: Array.isArray(body.tags) ? body.tags : [],
            addedBy: user.userId,
            addedAt: now
          }
        })
      );

      return successResponse({ companyId, candidateId, aiScore, addedAt: now }, undefined, 201);
    }

    // 7. GET /api/v1/talent-pool
    if (method === 'GET' && path.endsWith('/talent-pool')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'talent_pool:manage');

      const companyId = event.queryStringParameters?.companyId || user.companyId || '';
      if (!companyId) {
        return errorResponse('BAD_REQUEST', 'Thiếu companyId', 400);
      }
      assertCompanyAccess(user, companyId);

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
          ExpressionAttributeValues: {
            ':pk': `POOL#${companyId}`,
            ':prefix': 'SCORE#'
          },
          ScanIndexForward: false
        })
      );

      return successResponse(res.Items || []);
    }

    // 8. DELETE /api/v1/talent-pool/{candidateId}
    if (method === 'DELETE' && path.includes('/talent-pool/')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'talent_pool:manage');

      const candidateId = pathParams.candidateId || path.split('/talent-pool/')[1]?.split('/')[0] || '';
      const companyId = event.queryStringParameters?.companyId || user.companyId || '';
      if (!candidateId || !companyId) {
        return errorResponse('BAD_REQUEST', 'Thiếu candidateId hoặc companyId', 400);
      }
      assertCompanyAccess(user, companyId);

      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: { PK: `COMPANY#${companyId}`, SK: `POOL#${candidateId}` }
        })
      );

      return successResponse({ candidateId, companyId, removed: true });
    }

    // 9. GET /api/v1/jobs/{id}/talent-rediscovery
    if (method === 'GET' && path.includes('/jobs/') && path.endsWith('/talent-rediscovery')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'talent_pool:manage');

      const rawJobId = pathParams.id || path.split('/jobs/')[1]?.split('/')[0] || '';
      const jobId = normalizeId(rawJobId, 'job_');

      const jobRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `JOB#${jobId}`, SK: 'METADATA' }
        })
      );
      const job = jobRes.Item as Record<string, unknown> | undefined;
      if (!job) {
        return errorResponse('NOT_FOUND', `Không tìm thấy tin tuyển dụng: ${jobId}`, 404);
      }
      const companyId = String(job.companyId || '');
      assertJobReadAccess(user, job);

      const poolRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :prefix)',
          ExpressionAttributeValues: { ':pk': `POOL#${companyId}`, ':prefix': 'SCORE#' },
          ScanIndexForward: false,
          Limit: 30
        })
      );

      const candidates = ((poolRes.Items as Array<Record<string, unknown>>) || []).map((p) => ({
        candidateId: String(p.candidateId || ''),
        candidateName: String(p.candidateName || 'Ứng viên'),
        pastRole: String(p.pastRole || ''),
        pastScore: Number(p.aiScore || 0),
        pastStrengths: Array.isArray(p.keyStrengths) ? (p.keyStrengths as string[]) : [],
        skillsList: Array.isArray(p.tags) ? (p.tags as string[]) : []
      }));

      if (candidates.length === 0) {
        return successResponse({ jobId, recommendations: [] });
      }

      const userPrompt = buildRediscoveryUserPrompt(
        {
          jobTitle: String(job.title || ''),
          requiredSkills: Array.isArray(job.skills) ? (job.skills as string[]) : [],
          jobDescription: String(job.description || '')
        },
        candidates
      );

      const out = await rediscoverTalent({
        userPrompt,
        region,
        client: deps.bedrockClient as { send: (cmd: unknown) => Promise<unknown> } | undefined
      });

      return successResponse({
        jobId,
        recommendations: out.result.recommendations
      });
    }

    // 10. POST /api/v1/talent-pool/{candidateId}/invite
    if (method === 'POST' && path.includes('/talent-pool/') && path.endsWith('/invite')) {
      const user = await requireActiveAuth(event, ddb, tableName);
      assertPermission(user, 'talent_pool:manage');

      const candidateId = pathParams.candidateId || path.split('/talent-pool/')[1]?.split('/')[0] || '';
      const body = event.body ? (JSON.parse(event.body) as Record<string, unknown>) : {};
      const companyId = String(body.companyId || event.queryStringParameters?.companyId || user.companyId || '');
      if (!candidateId || !companyId) {
        return errorResponse('BAD_REQUEST', 'Thiếu candidateId hoặc companyId', 400);
      }
      assertCompanyAccess(user, companyId);

      const poolRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: { PK: `COMPANY#${companyId}`, SK: `POOL#${candidateId}` }
        })
      );
      const poolItem = poolRes.Item as Record<string, unknown> | undefined;
      if (!poolItem) {
        return errorResponse('NOT_FOUND', `Không tìm thấy ứng viên ${candidateId} trong Kho tài năng`, 404);
      }

      let jobTitle = String(body.jobTitle || poolItem.pastRole || 'Vị trí mới phù hợp');
      let companyName = 'Doanh nghiệp đối tác';
      if (typeof body.jobId === 'string' && body.jobId) {
        const jobRes = await ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: { PK: `JOB#${normalizeId(body.jobId, 'job_')}`, SK: 'METADATA' }
          })
        );
        const jobItem = jobRes.Item as Record<string, unknown> | undefined;
        if (!jobItem) return errorResponse('NOT_FOUND', 'Không tìm thấy tin tuyển dụng liên quan.', 404);
        if (String(jobItem.companyId || '') !== companyId) {
          return errorResponse('FORBIDDEN', 'Tin tuyển dụng không thuộc doanh nghiệp được chọn.', 403);
        }
        assertJobReadAccess(user, jobItem);
        jobTitle = String(jobItem.title || jobTitle);
        companyName = String(jobItem.companyName || companyName);
      }

      const email = String(poolItem.candidateEmail || '');
      const tpl = buildTalentPoolInviteEmail({
        candidateName: String(poolItem.candidateName || 'Ứng viên'),
        jobTitle,
        companyName,
        customMessage: typeof body.message === 'string' ? body.message : undefined
      });
      const mailRes = await sendTemplatedEmail({
        to: email,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text
      });

      const now = new Date().toISOString();
      if (poolItem.sourceApplicationId) {
        await ddb.send(
          new PutCommand({
            TableName: tableName,
            Item: {
              PK: `APP#${String(poolItem.sourceApplicationId)}`,
              SK: `AUDIT#${now}#pool_invite`,
              GSI1PK: `ACTOR#${user.userId}`,
              GSI1SK: `AUDIT#${now}`,
              entityType: 'AUDIT_TRAIL',
              applicationId: String(poolItem.sourceApplicationId),
              actorId: user.userId,
              actorRole: user.role,
              action: 'TALENT_POOL_INVITE_SENT',
              details: { candidateId, jobTitle, emailSent: mailRes.sent },
              timestamp: now
            }
          })
        );
      }

      await publishNotificationEvent({
        eventType: 'TALENT_POOL_INVITED',
        idempotencyKey: `pool_invite_${companyId}_${candidateId}_${now}`,
        recipientUserId: candidateId,
        recipientRole: 'candidate',
        recipientEmail: email,
        recipientName: String(poolItem.candidateName || 'Ứng viên'),
        title: `Lời mời ứng tuyển từ ${companyName}`,
        summary: `${companyName} mời bạn ứng tuyển vị trí ${jobTitle}.`,
        body:
          typeof body.message === 'string' && body.message.trim()
            ? body.message
            : `Từ Kho tài năng doanh nghiệp, ${companyName} đánh giá cao hồ sơ của bạn và trân trọng mời bạn ứng tuyển vị trí ${jobTitle}.`,
        category: 'INTERVIEW',
        severity: 'SUCCESS',
        sendEmail: false,
        actionUrl: '/candidate',
        metadata: { candidateId, companyId, companyName, jobTitle }
      });

      return successResponse({
        candidateId,
        companyId,
        jobTitle,
        emailSent: mailRes.sent,
        reason: mailRes.reason
      });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[AiReviewHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý AI review',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleAiReview(event);
};

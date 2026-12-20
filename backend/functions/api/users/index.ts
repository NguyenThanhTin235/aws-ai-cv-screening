import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { AdminUserGlobalSignOutCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand
} from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';
import { PERMISSION_CATALOG, resolveEffectivePermissions, toCoarseRole, type AccountStatus, type CompanyRole, type PlatformRole, type Permission } from '../../../shared/rbac/permissions.js';
import { successResponse, errorResponse } from '../../../shared/response.js';
import {
  requireActiveAuth,
  assertPermission,
  assertCandidateOwnership,
  AuthError,
  type AuthUser
} from '../../../shared/tenant-guard.js';

const region = process.env.AWS_REGION || 'us-east-1';
const USER_POOL_ID = process.env.USER_POOL_ID || '';
const defaultCognito = new CognitoIdentityProviderClient({ region });
const QUARANTINE_BUCKET = process.env.QUARANTINE_BUCKET || 'cv-portal-dev-quarantine-145443242997';
const defaultS3 = new S3Client({ region });

export interface UsersDeps {
  docClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  s3Client?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  tableName?: string;
  bucketName?: string;
  cognitoClient?: { send: (cmd: unknown) => Promise<Record<string, unknown>> };
  userPoolId?: string;
}

export interface UserProfileEntity {
  PK: string;
  SK: string;
  GSI1PK?: string;
  GSI1SK?: string;
  entityType: 'USER_PROFILE';
  userId: string;
  email: string;
  fullName: string;
  phone?: string;
  role: string;
  companyId?: string;
  title?: string;
  bio?: string;
  skills?: string[];
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

function assertCvVaultAccess(user: AuthUser): void {
  if (user.platformRole !== 'super_admin') {
    assertPermission(user, 'candidate:cv_vault');
  }
}

export async function handleUsers(
  event: APIGatewayProxyEvent,
  deps: UsersDeps = {}
): Promise<APIGatewayProxyResult> {
  const ddb = deps.docClient || (docClient as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const s3 = deps.s3Client || (defaultS3 as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const tableName = deps.tableName || TABLE_NAME;
  const bucketName = deps.bucketName || QUARANTINE_BUCKET;
  const cognito = deps.cognitoClient || (defaultCognito as unknown as { send: (cmd: unknown) => Promise<Record<string, unknown>> });
  const userPoolId = deps.userPoolId ?? USER_POOL_ID;

  const method = event.httpMethod || 'GET';
  const path = event.path || '';
  const pathParams = event.pathParameters || {};

  try {
    const user = await requireActiveAuth(event, ddb, tableName);

    if (method === 'GET' && path.endsWith('/users/me/permissions')) {
      const [profileRes, platformRoleRes, companyRoleRes] = await Promise.all([
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' } })),
        ddb.send(new GetCommand({ TableName: tableName, Key: { PK: 'RBAC#ROLE', SK: `ROLE#${user.platformRole}` } })),
        user.companyRole
          ? ddb.send(new GetCommand({ TableName: tableName, Key: { PK: 'RBAC#ROLE', SK: `ROLE#${user.companyRole}` } }))
          : Promise.resolve({ Item: undefined })
      ]);
      const profile = profileRes.Item as Record<string, unknown> | undefined;
      const platformRole = typeof profile?.platformRole === 'string' ? profile.platformRole as PlatformRole : user.platformRole;
      const companyRole = typeof profile?.companyRole === 'string' ? profile.companyRole as CompanyRole : user.companyRole;
      const accountStatus = typeof profile?.accountStatus === 'string' ? profile.accountStatus as AccountStatus : user.accountStatus;
      if (accountStatus !== 'ACTIVE') {
        throw new AuthError('Tài khoản hiện không hoạt động.', 403, 'ACCOUNT_SUSPENDED');
      }
      const overrides: Partial<Record<PlatformRole | CompanyRole, Permission[]>> = {};
      const platformOverride = (platformRoleRes.Item as Record<string, unknown> | undefined)?.permissions;
      const companyOverride = (companyRoleRes.Item as Record<string, unknown> | undefined)?.permissions;
      const knownCodes = new Set(PERMISSION_CATALOG.map(({ code }) => code));
      if (Array.isArray(platformOverride)) overrides[platformRole] = platformOverride.filter((code): code is Permission => typeof code === 'string' && knownCodes.has(code as Permission));
      if (companyRole && Array.isArray(companyOverride)) overrides[companyRole] = companyOverride.filter((code): code is Permission => typeof code === 'string' && knownCodes.has(code as Permission));
      return successResponse({
        userId: user.userId,
        email: String(profile?.email || user.email),
        fullName: String(profile?.fullName || user.fullName || ''),
        companyName: String(profile?.companyName || '') || undefined,
        role: toCoarseRole(platformRole),
        platformRole,
        companyId: String(profile?.companyId || user.companyId || '') || undefined,
        companyRole,
        accountStatus,
        permissions: resolveEffectivePermissions(platformRole, companyRole, overrides),
        tokenVersion: Number(profile?.tokenVersion || user.tokenVersion || 1)
      });
    }

    if (method === 'POST' && path.endsWith('/users/me/logout-all')) {
      if (!userPoolId) return errorResponse('SERVICE_UNAVAILABLE', 'Dịch vụ xác thực chưa được cấu hình.', 503);
      await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: userPoolId, Username: user.cognitoUsername || user.userId }));
      const now = new Date().toISOString();
      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: `USER#${user.userId}`, SK: 'PROFILE' },
        UpdateExpression: 'SET tokenVersion = if_not_exists(tokenVersion, :zero) + :one, updatedAt = :now',
        ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':now': now }
      }));
      return successResponse({ loggedOutEverywhere: true, tokenVersion: (user.tokenVersion || 0) + 1 });
    }

    // 1. GET /api/v1/users/me or /api/v1/candidate/profile
    if (method === 'GET' && (path.endsWith('/users/me') || path.endsWith('/candidate/profile'))) {
      const defaultProfile = {
        userId: user.userId,
        email: user.email,
        fullName: user.fullName || (user.email.split('@')[0] || 'Người dùng'),
        role: user.role,
        companyId: user.companyId,
        phone: '',
        skills: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      try {
        const res = await ddb.send(
          new GetCommand({
            TableName: tableName,
            Key: {
              PK: `USER#${user.userId}`,
              SK: 'PROFILE'
            }
          })
        );

        if (res.Item) {
          return successResponse(res.Item);
        }
      } catch (ddbErr: unknown) {
        const errName = (ddbErr as { name?: string })?.name;
        if (errName === 'CredentialsProviderError' || errName === 'ResourceNotFoundException') {
          return successResponse(defaultProfile);
        }
        throw ddbErr;
      }

      return successResponse(defaultProfile);
    }

    // 2. PUT /api/v1/users/me or /api/v1/candidate/profile
    if (method === 'PUT' && (path.endsWith('/users/me') || path.endsWith('/candidate/profile'))) {
      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu cập nhật hồ sơ (body empty)', 400);
      }

      const body = JSON.parse(event.body);
      const now = new Date().toISOString();

      const safeProfile = {
        PK: `USER#${user.userId}`,
        SK: 'PROFILE',
        entityType: 'USER_PROFILE' as const,
        userId: user.userId,
        email: user.email,
        fullName: typeof body.fullName === 'string' ? body.fullName.trim() : user.fullName || user.email.split('@')[0],
        phone: typeof body.phone === 'string' ? body.phone.trim() : '',
        title: typeof body.title === 'string' ? body.title.trim() : '',
        bio: typeof body.bio === 'string' ? body.bio : '',
        skills: Array.isArray(body.skills) ? body.skills.filter((skill: unknown): skill is string => typeof skill === 'string') : [],
        avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : '',
        role: user.role,
        companyId: user.companyId,
        updatedAt: now
      };

      await ddb.send(new UpdateCommand({
        TableName: tableName,
        Key: { PK: safeProfile.PK, SK: safeProfile.SK },
        UpdateExpression: 'SET entityType = :entity, userId = :uid, email = :email, fullName = :name, phone = :phone, title = :title, bio = :bio, skills = :skills, avatarUrl = :avatar, #role = :role, GSI1PK = :g1pk, GSI1SK = if_not_exists(GSI1SK, :g1sk), createdAt = if_not_exists(createdAt, :created), updatedAt = :updated' +
          (user.companyId ? ', companyId = :companyId, GSI2PK = :g2pk, GSI2SK = :g2sk' : ''),
        ExpressionAttributeNames: { '#role': 'role' },
        ExpressionAttributeValues: {
          ':entity': safeProfile.entityType,
          ':uid': safeProfile.userId,
          ':email': safeProfile.email,
          ':name': safeProfile.fullName,
          ':phone': safeProfile.phone,
          ':title': safeProfile.title,
          ':bio': safeProfile.bio,
          ':skills': safeProfile.skills,
          ':avatar': safeProfile.avatarUrl,
          ':role': safeProfile.role,
          ':g1pk': `ROLE#${user.role.toUpperCase()}`,
          ':g1sk': `CREATED#${now}`,
          ':created': now,
          ':updated': now,
          ...(user.companyId ? {
            ':companyId': user.companyId,
            ':g2pk': `COMPANY#${user.companyId}`,
            ':g2sk': `MEMBER#${user.userId}`
          } : {})
        },
        ReturnValues: 'ALL_NEW'
      }));

      return successResponse(safeProfile);
    }

    // 3. POST /api/v1/users/me/cvs/upload-url (Presigned PUT URL for Candidate CV Vault)
    if (method === 'POST' && path.endsWith('/users/me/cvs/upload-url')) {
      assertCvVaultAccess(user);
      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu dữ liệu tải lên CV', 400);
      }
      const body = JSON.parse(event.body) as Record<string, unknown>;
      const fileName = String(body.fileName || 'resume.pdf');
      const fileType = String(body.fileType || '').toUpperCase();
      const fileSize = Number(body.fileSize || 0);

      if (fileType !== 'PDF') {
        return errorResponse('BAD_REQUEST', 'Chỉ hỗ trợ tệp định dạng PDF (application/pdf)', 400);
      }
      const MAX_FILE_SIZE = 5 * 1024 * 1024;
      if (!fileSize || fileSize <= 0 || fileSize > MAX_FILE_SIZE) {
        return errorResponse('BAD_REQUEST', 'Dung lượng tệp CV phải lớn hơn 0 và không vượt quá 5MB (BR-CV-01).', 400);
      }

      const existingRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :upk AND begins_with(SK, :cvPrefix)',
          ExpressionAttributeValues: {
            ':upk': `USER#${user.userId}`,
            ':cvPrefix': 'CV#'
          }
        })
      );
      const existingCount = Array.isArray(existingRes.Items) ? existingRes.Items.length : 0;
      if (existingCount >= 10) {
        return errorResponse(
          'CONFLICT',
          'Bạn đã đạt giới hạn tối đa 10 CV gốc trong Kho CV cá nhân (BR-CV-01). Vui lòng xóa bớt trước khi tải lên.',
          409
        );
      }

      const documentId = `doc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const s3Key = `quarantine/vault/${user.userId}/${documentId}.pdf`;
      const putCommand = new PutObjectCommand({
        Bucket: bucketName,
        Key: s3Key,
        ContentType: 'application/pdf',
        ContentLength: fileSize,
        Metadata: {
          'candidate-id': user.userId,
          'document-id': documentId,
          'original-filename': encodeURIComponent(fileName)
        }
      });

      const uploadUrl = await getSignedUrl(s3 as unknown as S3Client, putCommand, { expiresIn: 300 });
      return successResponse({
        uploadUrl,
        s3Key,
        documentId,
        expiresInSeconds: 300
      });
    }

    // 4. GET /api/v1/users/me/cvs (Candidate's CV Vault)
    if (method === 'GET' && path.endsWith('/users/me/cvs')) {
      assertCvVaultAccess(user);

      const res = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :upk AND begins_with(SK, :cvPrefix)',
          ExpressionAttributeValues: {
            ':upk': `USER#${user.userId}`,
            ':cvPrefix': 'CV#'
          }
        })
      );

      return successResponse(res.Items || []);
    }

    // 5. POST /api/v1/users/me/cvs (Save CV to Vault & initialize v0001 ORIGINAL)
    if (method === 'POST' && path.endsWith('/users/me/cvs')) {
      assertCvVaultAccess(user);

      if (!event.body) {
        return errorResponse('BAD_REQUEST', 'Thiếu thông tin CV (body empty)', 400);
      }

      const body = JSON.parse(event.body) as Record<string, unknown>;
      const cvId = `cv_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const now = new Date().toISOString();
      const rawS3Key = String(body.s3Key || '').trim();
      const rawDocumentId = String(body.documentId || '').trim();
      const fileName = String(body.fileName || 'resume.pdf');
      const fileSize = Number(body.fileSize || 0);
      const isDefault = Boolean(body.isDefault);

      if (!rawS3Key) {
        return errorResponse('BAD_REQUEST', 'Thiếu đường dẫn tệp CV (s3Key).', 400);
      }
      if (rawS3Key.includes('..') || rawS3Key.includes('\\')) {
        return errorResponse('BAD_REQUEST', 'Đường dẫn tệp CV (s3Key) không hợp lệ.', 400);
      }
      const escapedUserId = user.userId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const expectedQuarantinePattern = new RegExp(`^quarantine/vault/${escapedUserId}/doc_[a-zA-Z0-9_-]+\\.pdf$`);
      if (!expectedQuarantinePattern.test(rawS3Key)) {
        return errorResponse(
          'BAD_REQUEST',
          'Đường dẫn tệp CV (s3Key) không thuộc vùng tải lên hợp lệ của người dùng.',
          400
        );
      }

      const documentId = rawDocumentId || rawS3Key.split('/').pop()?.replace(/\.pdf$/i, '') || `doc_${Date.now()}`;
      const MAX_FILE_SIZE = 5 * 1024 * 1024;
      let verifiedFileSize = fileSize;

      try {
        const headRes = await s3.send(new HeadObjectCommand({ Bucket: bucketName, Key: rawS3Key }));
        const headMeta = (headRes.Metadata as Record<string, string> | undefined) || {};
        if (headMeta['candidate-id'] && headMeta['candidate-id'] !== user.userId) {
          return errorResponse('FORBIDDEN', 'Tệp CV không thuộc quyền sở hữu của bạn.', 403);
        }
        const actualSize = typeof headRes.ContentLength === 'number' ? headRes.ContentLength : undefined;
        if (actualSize !== undefined) {
          if (actualSize <= 0 || actualSize > MAX_FILE_SIZE) {
            await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: rawS3Key })).catch(() => undefined);
            return errorResponse('BAD_REQUEST', 'Dung lượng tệp CV phải lớn hơn 0 và không vượt quá 5MB (BR-CV-01).', 400);
          }
          verifiedFileSize = actualSize;
        }
      } catch {
        return errorResponse(
          'BAD_REQUEST',
          'Tệp CV chưa được tải lên S3 Quarantine. Vui lòng thử tải lên lại.',
          400
        );
      }

      const finalOriginalKey = `cv-vault/${user.userId}/${cvId}/v0001_original.pdf`;
      await s3.send(
        new CopyObjectCommand({
          Bucket: bucketName,
          CopySource: `${bucketName}/${rawS3Key}`,
          Key: finalOriginalKey
        })
      );

      const cvItem = {
        PK: `USER#${user.userId}`,
        SK: `CV#${cvId}`,
        GSI1PK: `USER#${user.userId}`,
        GSI1SK: `CV#DEFAULT#${isDefault ? '1' : '0'}#${now}`,
        entityType: 'CANDIDATE_CV',
        cvId,
        userId: user.userId,
        title: fileName.replace(/\.pdf$/i, ''),
        fileName,
        fileSize: verifiedFileSize,
        s3Key: finalOriginalKey,
        originalS3Key: finalOriginalKey,
        quarantineS3Key: rawS3Key,
        documentId,
        isDefault,
        parseStatus: 'UPLOADED',
        latestVersionNumber: 1,
        latestVersionId: 'v0001',
        versionCount: 1,
        uploadedAt: now,
        updatedAt: now
      };

      const originalVersionItem = {
        PK: `CV#${cvId}`,
        SK: 'VER#v0001',
        GSI1PK: `USER#${user.userId}`,
        GSI1SK: `CVVER#${cvId}#v0001`,
        entityType: 'CV_VERSION',
        cvId,
        versionId: 'v0001',
        versionNumber: 1,
        userId: user.userId,
        versionType: 'ORIGINAL',
        parentVersionId: null,
        pdfS3Key: finalOriginalKey,
        changeSummary: 'Bản CV gốc tải lên hệ thống',
        usedInApplicationCount: 0,
        createdAt: now
      };

      const docPointerItem = {
        PK: `DOC#${documentId}`,
        SK: 'METADATA',
        entityType: 'DOC_POINTER',
        targetType: 'VAULT_CV',
        documentId,
        userId: user.userId,
        cvId,
        s3Key: rawS3Key || finalOriginalKey,
        createdAt: now,
        expire_at: Math.floor(Date.now() / 1000) + 7 * 86400
      };

      await ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: cvItem } },
            { Put: { TableName: tableName, Item: originalVersionItem } },
            { Put: { TableName: tableName, Item: docPointerItem } }
          ]
        })
      );

      return successResponse(cvItem, undefined, 201);
    }

    // 6. PATCH /api/v1/users/me/cvs/{cvId}/default
    if (method === 'PATCH' && path.includes('/users/me/cvs/') && path.endsWith('/default')) {
      assertCvVaultAccess(user);
      const cvId = pathParams.cvId || path.split('/users/me/cvs/')[1]?.split('/')[0] || '';
      if (!cvId) {
        return errorResponse('BAD_REQUEST', 'Thiếu cvId', 400);
      }

      const listRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :upk AND begins_with(SK, :cvPrefix)',
          ExpressionAttributeValues: {
            ':upk': `USER#${user.userId}`,
            ':cvPrefix': 'CV#'
          }
        })
      );
      const items = (listRes.Items as Array<Record<string, unknown>>) || [];
      const target = items.find((i) => i.cvId === cvId);
      if (!target) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }

      const now = new Date().toISOString();
      await Promise.all(
        items.map((item) => {
          const isTarget = item.cvId === cvId;
          return ddb.send(
            new UpdateCommand({
              TableName: tableName,
              Key: { PK: `USER#${user.userId}`, SK: String(item.SK) },
              UpdateExpression: 'SET isDefault = :def, GSI1SK = :g1sk, updatedAt = :now',
              ExpressionAttributeValues: {
                ':def': isTarget,
                ':g1sk': `CV#DEFAULT#${isTarget ? '1' : '0'}#${now}`,
                ':now': now
              }
            })
          );
        })
      );

      return successResponse({ cvId, isDefault: true, updatedAt: now });
    }

    // 7. DELETE /api/v1/users/me/cvs/{cvId}
    if (method === 'DELETE' && path.includes('/users/me/cvs/')) {
      assertCvVaultAccess(user);
      const cvId = pathParams.cvId || path.split('/users/me/cvs/')[1]?.split('/')[0] || '';
      if (!cvId) {
        return errorResponse('BAD_REQUEST', 'Thiếu cvId', 400);
      }

      const existingCvRes = await ddb.send(
        new GetCommand({
          TableName: tableName,
          Key: {
            PK: `USER#${user.userId}`,
            SK: `CV#${cvId}`
          }
        })
      );
      const existingCv = existingCvRes.Item as Record<string, unknown> | undefined;
      if (!existingCv) {
        return errorResponse('NOT_FOUND', `Không tìm thấy CV: ${cvId}`, 404);
      }
      assertCandidateOwnership(user, String(existingCv.userId || user.userId));

      const allowedUserPrefixes = [
        `cv-vault/${user.userId}/`,
        `cv-artifacts/vault/${user.userId}/`,
        `quarantine/vault/${user.userId}/`
      ];
      const isOwnedVaultKey = (k: unknown): k is string =>
        typeof k === 'string' &&
        k.length > 0 &&
        !k.includes('..') &&
        allowedUserPrefixes.some((prefix) => k.startsWith(prefix));

      // Clean up child versions/analyses/optimizations (never touches submitted-snapshots/)
      const childrenRes = await ddb.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'PK = :cvpk',
          ExpressionAttributeValues: { ':cvpk': `CV#${cvId}` }
        })
      );
      const children = (childrenRes.Items as Array<Record<string, unknown>>) || [];
      for (const child of children) {
        const s3Keys = [
          child.pdfS3Key,
          child.structuredJsonS3Key,
          child.sanitizedTextS3Key,
          child.proposalS3Key,
          child.analysisS3Key
        ].filter(isOwnedVaultKey);

        await Promise.allSettled(
          s3Keys.map((Key) => s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key })))
        );
        await ddb.send(
          new DeleteCommand({
            TableName: tableName,
            Key: { PK: `CV#${cvId}`, SK: String(child.SK) }
          })
        );
      }

      const rootS3Keys = [existingCv.originalS3Key, existingCv.s3Key, existingCv.quarantineS3Key].filter(isOwnedVaultKey);
      await Promise.allSettled(
        [...new Set(rootS3Keys)].map((Key) => s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key })))
      );

      await ddb.send(
        new DeleteCommand({
          TableName: tableName,
          Key: {
            PK: `USER#${user.userId}`,
            SK: `CV#${cvId}`
          }
        })
      );

      return successResponse({ deleted: true, cvId });
    }

    return errorResponse('BAD_REQUEST', `Không hỗ trợ phương thức ${method} trên ${path}`, 400);
  } catch (err) {
    if (err instanceof AuthError) {
      return errorResponse(err.code, err.message, err.statusCode);
    }
    console.error('[UsersHandler Error]:', err);
    return errorResponse(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Lỗi hệ thống khi xử lý hồ sơ người dùng',
      500
    );
  }
}

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  return handleUsers(event);
};

import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';

interface PreTokenEvent {
  userPoolId: string;
  userName: string;
  triggerSource: string;
  request: {
    userAttributes?: Record<string, string>;
    groupConfiguration?: { groupsToOverride?: string[] };
  };
  response: {
    claimsOverrideDetails?: {
      claimsToAddOrOverride?: Record<string, string>;
      claimsToSuppress?: string[];
    };
  };
}

const normalizeRole = (groups: string[], attributes: Record<string, string>) => {
  const claimed = attributes['custom:platform_role'];
  if (claimed === 'super_admin' || groups.includes('super_admin') || groups.includes('admin')) return 'super_admin';
  if (claimed === 'ops_admin' || groups.includes('ops_admin')) return 'ops_admin';
  if (claimed === 'moderator' || groups.includes('moderator')) return 'moderator';
  if (claimed === 'recruiter' || groups.includes('recruiter')) return 'recruiter';
  return 'candidate';
};

export const handler = async (event: PreTokenEvent): Promise<PreTokenEvent> => {
  const attrs = event.request.userAttributes || {};
  const groups = event.request.groupConfiguration?.groupsToOverride || [];
  const userId = String(attrs.sub || '');
  if (!userId) throw new Error('Cognito user sub is required');

  const key = { PK: `USER#${userId}`, SK: 'PROFILE' };
  const current = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: key }));
  let profile = current.Item as Record<string, unknown> | undefined;

  if (!profile) {
    const platformRole = normalizeRole(groups, attrs);
    const now = new Date().toISOString();
    const email = String(attrs.email || '').trim().toLowerCase();
    profile = {
      ...key,
      entityType: 'USER_PROFILE',
      userId,
      email,
      fullName: attrs.name || attrs['custom:full_name'] || email.split('@')[0] || 'CloudJob User',
      role: platformRole === 'super_admin' || platformRole === 'ops_admin' || platformRole === 'moderator' ? 'admin' : platformRole,
      platformRole,
      accountStatus: 'ACTIVE',
      tokenVersion: 1,
      GSI1PK: `ROLE#${platformRole.toUpperCase()}`,
      GSI1SK: `STATUS#ACTIVE#CREATED#${now}`,
      createdAt: now,
      updatedAt: now
    };
    try {
      await docClient.send(new PutCommand({
        TableName: TABLE_NAME,
        Item: profile,
        ConditionExpression: 'attribute_not_exists(PK)'
      }));
      if (email) {
        await docClient.send(new PutCommand({
          TableName: TABLE_NAME,
          Item: { PK: `EMAIL#${email}`, SK: `USER#${userId}`, entityType: 'EMAIL_LOOKUP', userId, createdAt: now },
          ConditionExpression: 'attribute_not_exists(PK)'
        }));
      }
    } catch (error) {
      if ((error as { name?: string })?.name !== 'ConditionalCheckFailedException') throw error;
      const raced = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: key }));
      profile = raced.Item as Record<string, unknown> | undefined;
      if (!profile) throw error;
    }
  }

  const accountStatus = String(profile.accountStatus || 'ACTIVE');
  if (accountStatus === 'SUSPENDED' || accountStatus === 'ANONYMIZED' || accountStatus === 'PENDING_DELETION') {
    throw new Error('Account is not active');
  }

  const platformRole = String(profile.platformRole || normalizeRole(groups, attrs));
  const companyId = typeof profile.companyId === 'string' ? profile.companyId : '';
  const companyRole = typeof profile.companyRole === 'string' ? profile.companyRole : (platformRole === 'recruiter' ? 'recruiter_member' : '');
  const tokenVersion = String(profile.tokenVersion || 1);
  event.response.claimsOverrideDetails = {
    ...(event.response.claimsOverrideDetails || {}),
    claimsToAddOrOverride: {
      ...(event.response.claimsOverrideDetails?.claimsToAddOrOverride || {}),
      'custom:platform_role': platformRole,
      'custom:company_id': companyId,
      'custom:company_role': companyRole,
      'custom:account_status': accountStatus,
      'custom:token_version': tokenVersion
    }
  };
  return event;
};

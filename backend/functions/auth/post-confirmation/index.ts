import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';
import { randomUUID } from 'node:crypto';
import { GetCommand, TransactWriteCommand, type TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import { docClient, TABLE_NAME } from '../../../shared/dynamo-client.js';

interface PostConfirmationEvent {
  userPoolId: string;
  userName: string;
  request: {
    userAttributes?: Record<string, string>;
    clientMetadata?: Record<string, string>;
  };
}

const cognito = new CognitoIdentityProviderClient({});

export interface PostConfirmationDeps {
  docClient?: { send(command: unknown): Promise<Record<string, unknown>> };
  cognitoClient?: { send(command: unknown): Promise<unknown> };
  tableName?: string;
}

export async function handlePostConfirmation(
  event: PostConfirmationEvent,
  deps: PostConfirmationDeps = {}
): Promise<PostConfirmationEvent> {
  const ddb = deps.docClient || (docClient as unknown as { send(command: unknown): Promise<Record<string, unknown>> });
  const cognitoClient = deps.cognitoClient || (cognito as unknown as { send(command: unknown): Promise<unknown> });
  const tableName = deps.tableName || TABLE_NAME;
  const attrs = event.request.userAttributes || {};
  const userId = String(attrs.sub || '');
  const email = String(attrs.email || '').trim().toLowerCase();
  if (!userId || !email) throw new Error('Confirmed Cognito user is missing sub or email');

  // Self-registration may select only candidate/recruiter. Administrative groups are never assigned here.
  const requestedRole = event.request.clientMetadata?.role;
  const role = requestedRole === 'recruiter' ? 'recruiter' : 'candidate';
  const companyName = String(event.request.clientMetadata?.companyName || '').trim();
  if (role === 'recruiter' && !companyName) {
    throw new Error('Recruiter confirmation is missing the company name.');
  }
  const companyId = role === 'recruiter'
    ? `comp_${Date.now()}_${randomUUID().slice(0, 8)}`
    : undefined;

  await cognitoClient.send(new AdminAddUserToGroupCommand({
    UserPoolId: event.userPoolId,
    Username: event.userName,
    GroupName: role
  }));

  const now = new Date().toISOString();
  const profile = {
    PK: `USER#${userId}`,
    SK: 'PROFILE',
    entityType: 'USER_PROFILE',
    userId,
    email,
    fullName: attrs.name || attrs['custom:full_name'] || email.split('@')[0],
    role,
    platformRole: role,
    ...(companyId ? { companyId, companyName, companyRole: 'company_owner' } : {}),
    accountStatus: 'ACTIVE',
    tokenVersion: 1,
    GSI1PK: `ROLE#${role.toUpperCase()}`,
    GSI1SK: `STATUS#ACTIVE#CREATED#${now}`,
    ...(companyId ? { GSI2PK: `COMPANY#${companyId}`, GSI2SK: `MEMBER#${userId}` } : {}),
    createdAt: now,
    updatedAt: now
  };

  const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> = [
    { Put: { TableName: tableName, Item: profile, ConditionExpression: 'attribute_not_exists(PK)' } },
    { Put: {
      TableName: tableName,
      Item: { PK: `EMAIL#${email}`, SK: `USER#${userId}`, entityType: 'EMAIL_LOOKUP', userId, createdAt: now },
      ConditionExpression: 'attribute_not_exists(PK)'
    } }
  ];

  if (companyId) {
    transactItems.push(
      { Put: {
        TableName: tableName,
        Item: {
          PK: `COMPANY#${companyId}`, SK: 'METADATA',
          GSI1PK: 'COMPANIES', GSI1SK: `NAME#${companyName}`,
          GSI2PK: 'STATUS#ACTIVE', GSI2SK: `CREATED#${now}`,
          entityType: 'COMPANY', companyId, ownerId: userId, ownerCount: 1,
          companyName, companyScale: '', website: '', logoUrl: '', description: '', address: '',
          status: 'ACTIVE', isVerified: true, createdAt: now, updatedAt: now
        },
        ConditionExpression: 'attribute_not_exists(PK)'
      } },
      { Put: {
        TableName: tableName,
        Item: {
          PK: `COMPANY#${companyId}`, SK: `MEMBER#${userId}`,
          GSI1PK: `USER#${userId}`, GSI1SK: `MEMBERSHIP#${companyId}`,
          GSI2PK: `COMPANY#${companyId}`, GSI2SK: `ROLE#company_owner#${userId}`,
          entityType: 'COMPANY_MEMBER', userId, email, companyId,
          companyRole: 'company_owner', accountStatus: 'ACTIVE', joinedAt: now, updatedAt: now
        },
        ConditionExpression: 'attribute_not_exists(PK)'
      } }
    );
  }

  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: transactItems }));
  } catch (error) {
    // Cognito may retry this trigger; accept only if this exact user's profile was already created.
    const existing = await ddb.send(new GetCommand({
      TableName: tableName,
      Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
    })).catch(() => undefined);
    if (!existing?.Item) throw error;
  }

  return event;
}

export const handler = async (event: PostConfirmationEvent): Promise<PostConfirmationEvent> =>
  handlePostConfirmation(event);

import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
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

export const handler = async (event: PostConfirmationEvent): Promise<PostConfirmationEvent> => {
  const attrs = event.request.userAttributes || {};
  const userId = String(attrs.sub || '');
  const email = String(attrs.email || '').trim().toLowerCase();
  if (!userId || !email) throw new Error('Confirmed Cognito user is missing sub or email');

  // Self-registration may select only candidate/recruiter. Administrative groups are never assigned here.
  const requestedRole = event.request.clientMetadata?.role;
  const role = requestedRole === 'recruiter' ? 'recruiter' : 'candidate';
  await cognito.send(new AdminAddUserToGroupCommand({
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
    accountStatus: 'ACTIVE',
    tokenVersion: 1,
    GSI1PK: `ROLE#${role.toUpperCase()}`,
    GSI1SK: `STATUS#ACTIVE#CREATED#${now}`,
    createdAt: now,
    updatedAt: now
  };

  try {
    await docClient.send(new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE_NAME, Item: profile, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: {
          TableName: TABLE_NAME,
          Item: { PK: `EMAIL#${email}`, SK: `USER#${userId}`, entityType: 'EMAIL_LOOKUP', userId, createdAt: now },
          ConditionExpression: 'attribute_not_exists(PK)'
        } }
      ]
    }));
  } catch (error) {
    // Cognito may retry this trigger; accept only if this exact user's profile was already created.
    const existing = await docClient.send(new GetCommand({
      TableName: TABLE_NAME,
      Key: { PK: `USER#${userId}`, SK: 'PROFILE' }
    })).catch(() => undefined);
    if (!existing) throw error;
  }

  return event;
};

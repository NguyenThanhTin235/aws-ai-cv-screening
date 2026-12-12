import * as cdk from 'aws-cdk-lib';
import * as path from 'path';
import { Construct } from 'constructs';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import { EnvironmentConfig } from '../../config/environment';

export interface AuthAndEdgeStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  mainTable?: dynamodb.ITable;
  encryptionKey?: kms.IKey;
}

export class AuthAndEdgeStack extends cdk.Stack {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;
  public readonly candidateGroup: cognito.CfnUserPoolGroup;
  public readonly recruiterGroup: cognito.CfnUserPoolGroup;
  public readonly adminGroup: cognito.CfnUserPoolGroup;
  public readonly superAdminGroup: cognito.CfnUserPoolGroup;
  public readonly opsAdminGroup: cognito.CfnUserPoolGroup;
  public readonly moderatorGroup: cognito.CfnUserPoolGroup;
  public readonly webAclArn?: string;

  constructor(scope: Construct, id: string, props: AuthAndEdgeStackProps) {
    super(scope, id, props);

    const { config } = props;

    // 1. Amazon Cognito User Pool
    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: `${config.projectName}-${config.stage}-user-pool`,
      selfSignUpEnabled: true,
      signInAliases: { email: true, username: false },
      autoVerify: { email: true },
      standardAttributes: {
        email: { required: true, mutable: true },
        fullname: { required: false, mutable: true }
      },
      customAttributes: {
        company_id: new cognito.StringAttribute({ mutable: true }),
        platform_role: new cognito.StringAttribute({ mutable: true }),
        company_role: new cognito.StringAttribute({ mutable: true }),
        account_status: new cognito.StringAttribute({ mutable: true }),
        token_version: new cognito.NumberAttribute({ mutable: true })
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: config.removalPolicy
    });

    // 2. Cognito User Pool Groups (RBAC)
    this.superAdminGroup = new cognito.CfnUserPoolGroup(this, 'SuperAdminGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'super_admin',
      description: 'Quản trị viên cấp cao',
      precedence: 1
    });
    this.adminGroup = new cognito.CfnUserPoolGroup(this, 'AdminGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'admin',
      description: 'Nhóm quản trị cũ, tương đương super_admin',
      precedence: 1
    });
    this.opsAdminGroup = new cognito.CfnUserPoolGroup(this, 'OpsAdminGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'ops_admin',
      description: 'Quản trị viên vận hành',
      precedence: 2
    });
    this.moderatorGroup = new cognito.CfnUserPoolGroup(this, 'ModeratorGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'moderator',
      description: 'Kiểm duyệt viên',
      precedence: 3
    });
    this.recruiterGroup = new cognito.CfnUserPoolGroup(this, 'RecruiterGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'recruiter',
      description: 'Nhà tuyển dụng',
      precedence: 4
    });
    this.candidateGroup = new cognito.CfnUserPoolGroup(this, 'CandidateGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'candidate',
      description: 'Ứng viên',
      precedence: 5
    });

    const backendDir = path.join(__dirname, '../../../backend');
    const postConfirmationFn = new nodejs.NodejsFunction(this, 'PostConfirmationGroupAssignFn', {
      functionName: `${config.projectName}-${config.stage}-post-confirmation`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/auth/post-confirmation/index.ts'),
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: { TABLE_NAME: props.mainTable?.tableName || '' },
      bundling: { minify: true, sourceMap: false, target: 'node20' }
    });
    postConfirmationFn.addToRolePolicy(new iam.PolicyStatement({
      actions: ['cognito-idp:AdminAddUserToGroup'],
      resources: [cdk.Stack.of(this).formatArn({ service: 'cognito-idp', resource: 'userpool', resourceName: '*' })]
    }));
    if (props.mainTable) props.mainTable.grantReadWriteData(postConfirmationFn);
    if (props.encryptionKey) props.encryptionKey.grantEncryptDecrypt(postConfirmationFn);
    this.userPool.addTrigger(cognito.UserPoolOperation.POST_CONFIRMATION, postConfirmationFn);

    const preTokenGenerationFn = new nodejs.NodejsFunction(this, 'PreTokenGenerationFn', {
      functionName: `${config.projectName}-${config.stage}-pre-token-generation`,
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      projectRoot: backendDir,
      depsLockFilePath: path.join(backendDir, 'package-lock.json'),
      entry: path.join(backendDir, 'functions/auth/pre-token-generation/index.ts'),
      timeout: cdk.Duration.seconds(10),
      memorySize: 256,
      environment: { TABLE_NAME: props.mainTable?.tableName || '' },
      bundling: { minify: true, sourceMap: false, target: 'node20' }
    });
    if (props.mainTable) props.mainTable.grantReadWriteData(preTokenGenerationFn);
    if (props.encryptionKey) props.encryptionKey.grantEncryptDecrypt(preTokenGenerationFn);
    this.userPool.addTrigger(cognito.UserPoolOperation.PRE_TOKEN_GENERATION, preTokenGenerationFn);

    // 2.5 User Pool Domain for Hosted UI & Social IdP redirects
    this.userPool.addDomain('CognitoDomain', {
      cognitoDomain: {
        domainPrefix: `cv-portal-dev-auth-145443242997`
      }
    });

    // 2.6 Google Identity Provider (Social Sign-In)
    let googleProvider: cognito.UserPoolIdentityProviderGoogle | undefined;
    if (config.googleClientId && config.googleClientSecret) {
      googleProvider = new cognito.UserPoolIdentityProviderGoogle(this, 'GoogleProvider', {
        userPool: this.userPool,
        clientId: config.googleClientId,
        clientSecretValue: cdk.SecretValue.unsafePlainText(config.googleClientSecret),
        scopes: ['profile', 'email', 'openid'],
        attributeMapping: {
          email: cognito.ProviderAttribute.GOOGLE_EMAIL,
          fullname: cognito.ProviderAttribute.GOOGLE_NAME
        }
      });
    }

    // 3. User Pool App Client (SPA React Client)
    this.userPoolClient = new cognito.UserPoolClient(this, 'WebClient', {
      userPool: this.userPool,
      userPoolClientName: `${config.projectName}-${config.stage}-web-client`,
      authFlows: {
        userPassword: true,
        userSrp: true
      },
      writeAttributes: new cognito.ClientAttributes().withStandardAttributes({ fullname: true, email: true }),
      accessTokenValidity: cdk.Duration.minutes(60),
      idTokenValidity: cdk.Duration.minutes(60),
      refreshTokenValidity: cdk.Duration.days(30),
      preventUserExistenceErrors: true,
      supportedIdentityProviders: googleProvider
        ? [
            cognito.UserPoolClientIdentityProvider.COGNITO,
            cognito.UserPoolClientIdentityProvider.GOOGLE
          ]
        : [cognito.UserPoolClientIdentityProvider.COGNITO],
      oAuth: {
        flows: {
          authorizationCodeGrant: true,
          implicitCodeGrant: false
        },
        scopes: [
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.PROFILE
        ],
        callbackUrls: [
          'http://localhost:5173/auth/callback',
          'https://cloudjob.site/auth/callback',
          'https://main.d20bcjcz3jcxrj.amplifyapp.com/auth/callback'
        ],
        logoutUrls: [
          'http://localhost:5173/login',
          'https://cloudjob.site/login',
          'https://main.d20bcjcz3jcxrj.amplifyapp.com/login'
        ]
      }
    });

    if (googleProvider) {
      this.userPoolClient.node.addDependency(googleProvider);
    }

    // 4. AWS WAF WebACL (Regional for API Gateway, toggled by config.enableWaf)
    if (config.enableWaf) {
      const webAcl = new wafv2.CfnWebACL(this, 'RegionalWebAcl', {
        name: `${config.projectName}-${config.stage}-regional-waf`,
        scope: 'REGIONAL',
        defaultAction: { allow: {} },
        visibilityConfig: {
          cloudWatchMetricsEnabled: true,
          metricName: `${config.projectName}-${config.stage}-waf-metrics`,
          sampledRequestsEnabled: true
        },
        rules: [
          {
            name: 'AWS-AWSManagedRulesCommonRuleSet',
            priority: 10,
            statement: {
              managedRuleGroupStatement: {
                vendorName: 'AWS',
                name: 'AWSManagedRulesCommonRuleSet'
              }
            },
            overrideAction: { none: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'CommonRuleSet',
              sampledRequestsEnabled: true
            }
          },
          {
            name: 'AWS-AWSManagedRulesKnownBadInputsRuleSet',
            priority: 20,
            statement: {
              managedRuleGroupStatement: {
                vendorName: 'AWS',
                name: 'AWSManagedRulesKnownBadInputsRuleSet'
              }
            },
            overrideAction: { none: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'KnownBadInputsRuleSet',
              sampledRequestsEnabled: true
            }
          },
          {
            name: 'AWS-AWSManagedRulesAmazonIpReputationList',
            priority: 30,
            statement: {
              managedRuleGroupStatement: {
                vendorName: 'AWS',
                name: 'AWSManagedRulesAmazonIpReputationList'
              }
            },
            overrideAction: { none: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'AmazonIpReputationList',
              sampledRequestsEnabled: true
            }
          },
          {
            name: 'RateLimitPerIp',
            priority: 40,
            statement: {
              rateBasedStatement: {
                limit: 2000,
                aggregateKeyType: 'IP'
              }
            },
            action: { block: {} },
            visibilityConfig: {
              cloudWatchMetricsEnabled: true,
              metricName: 'RateLimitRule',
              sampledRequestsEnabled: true
            }
          }
        ]
      });

      this.webAclArn = webAcl.attrArn;
    }

    // Stack Outputs
    new cdk.CfnOutput(this, 'UserPoolId', {
      value: this.userPool.userPoolId,
      description: 'Cognito User Pool ID',
      exportName: `${config.projectName}-${config.stage}-UserPoolId`
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: this.userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID',
      exportName: `${config.projectName}-${config.stage}-UserPoolClientId`
    });

    new cdk.CfnOutput(this, 'CognitoDomainOutput', {
      value: `cv-portal-dev-auth-145443242997.auth.${config.region}.amazoncognito.com`,
      description: 'Cognito Domain for OAuth2 / Hosted UI'
    });

    if (this.webAclArn) {
      new cdk.CfnOutput(this, 'WebAclArnOutput', {
        value: this.webAclArn,
        description: 'WAF Regional WebACL ARN',
        exportName: `${config.projectName}-${config.stage}-WebAclArn`
      });
    }
  }
}


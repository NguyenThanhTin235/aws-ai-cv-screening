import { RemovalPolicy } from 'aws-cdk-lib';
import * as fs from 'fs';
import * as path from 'path';

function loadLocalEnv() {
  const envFiles = [
    path.resolve(__dirname, '../../.env.local'),
    path.resolve(__dirname, '../../.env')
  ];
  for (const file of envFiles) {
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, 'utf8');
      for (const line of content.split('\n')) {
        const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
        if (match) {
          const key = match[1];
          let val = (match[2] || '').trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    }
  }
}

loadLocalEnv();

export interface EnvironmentConfig {
  stage: string;
  projectName: string;
  region: string;
  enableWaf: boolean;
  removalPolicy: RemovalPolicy;
  corsAllowedOrigins: string[];
  maxUploadSizeBytes: number;
  presignedUrlTtlSeconds: number;
  notificationSenderEmail?: string;
  opsAlertEmail: string;
  cognitoDomainPrefix: string;
  oauthCallbackUrls: string[];
  oauthLogoutUrls: string[];
}

export function getEnvironmentConfig(): EnvironmentConfig {
  const stage = process.env.STAGE || 'dev';
  const isProd = stage === 'prod';
  const projectName = 'cv-portal';
  const accountId = process.env.CDK_DEFAULT_ACCOUNT || process.env.AWS_ACCOUNT_ID || '145443242997';
  const defaultOrigins = isProd
    ? ['https://cloudjob.site', 'https://main.d20bcjcz3jcxrj.amplifyapp.com']
    : ['http://localhost:5173', 'https://cloudjob.site', 'https://main.d20bcjcz3jcxrj.amplifyapp.com'];

  return {
    stage,
    projectName,
    region: process.env.AWS_REGION || 'us-east-1',
    enableWaf: process.env.ENABLE_WAF === 'true' || isProd,
    removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    corsAllowedOrigins: isProd
      ? ['https://cloudjob.site', 'https://main.d20bcjcz3jcxrj.amplifyapp.com']
      : ['*'],
    maxUploadSizeBytes: 5 * 1024 * 1024, // 5MB
    presignedUrlTtlSeconds: 300, // 5 minutes
    notificationSenderEmail: process.env.SES_SENDER_EMAIL || 'tinthanhn81@gmail.com',
    opsAlertEmail: process.env.OPS_ALERT_EMAIL || 'tinthanhn81@gmail.com',
    cognitoDomainPrefix: process.env.COGNITO_DOMAIN_PREFIX || `${projectName}-${stage}-auth-${accountId}`,
    oauthCallbackUrls: process.env.OAUTH_CALLBACK_URLS
      ? process.env.OAUTH_CALLBACK_URLS.split(',').map((u) => u.trim()).filter(Boolean)
      : defaultOrigins.map((origin) => `${origin}/auth/callback`),
    oauthLogoutUrls: process.env.OAUTH_LOGOUT_URLS
      ? process.env.OAUTH_LOGOUT_URLS.split(',').map((u) => u.trim()).filter(Boolean)
      : defaultOrigins.map((origin) => `${origin}/login`)
  };
}


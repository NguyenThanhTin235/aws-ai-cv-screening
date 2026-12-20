import * as crypto from 'crypto';
import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Plugin } from 'vite';

function readLocalEnv(rootDir: string): Record<string, string> {
  const envPath = path.resolve(rootDir, '../.env.local');
  const env: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return env;
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of lines) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match) env[match[1].trim()] = match[2].trim();
  }
  return env;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildOtpHtml(email: string, otp: string, region: string): string {
  const safeEmail = escapeHtml(email);
  const safeOtp = escapeHtml(otp);
  const safeRegion = escapeHtml(region);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Ma xac thuc CloudJob</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f4f6f8;padding:40px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="height:6px;background:linear-gradient(90deg,#00271d 0%,#095744 50%,#87cbb2 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 36px 20px 36px;">
              <div style="font-size:21px;font-weight:800;color:#00271d;letter-spacing:-0.02em;line-height:1.1;">
                Cloud<span style="color:#095744;">Job</span>
              </div>
              <div style="font-size:10.5px;font-weight:700;color:#6b7280;letter-spacing:0.06em;text-transform:uppercase;margin-top:2px;">
                AI CV Screening Portal
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 36px 32px 36px;">
              <h1 style="font-size:20px;font-weight:800;color:#00271d;margin:0 0 12px 0;">
                Xác thực địa chỉ Email của bạn
              </h1>
              <p style="font-size:14px;color:#475569;line-height:1.6;margin:0 0 24px 0;">
                Chào bạn, để hoàn tất kích hoạt tài khoản tại <strong>CloudJob</strong>, vui lòng nhập mã xác thực một lần (OTP) dưới đây:
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background:#f0fbf7;border:1.5px dashed #87cbb2;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td align="center" style="padding:24px 20px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;color:#095744;text-transform:uppercase;margin-bottom:8px;">
                      MÃ XÁC THỰC MỘT LẦN (OTP)
                    </div>
                    <div style="font-family:monospace;font-size:38px;font-weight:800;letter-spacing:10px;color:#003e2f;padding:4px 0;">
                      ${safeOtp}
                    </div>
                    <div style="margin-top:8px;font-size:12px;color:#047857;font-weight:600;">
                      Hiệu lực trong vòng 10 phút
                    </div>
                  </td>
                </tr>
              </table>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:24px;">
                <tr>
                  <td style="padding:14px 16px;font-size:12.5px;color:#475569;line-height:1.55;">
                    <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã này cho bất kỳ ai. Dữ liệu hồ sơ cá nhân của bạn được mã hóa qua <strong>AWS KMS</strong>.
                  </td>
                </tr>
              </table>
              <p style="font-size:13px;color:#64748b;line-height:1.5;margin:0;">
                Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 36px;text-align:center;">
              <div style="font-size:12px;font-weight:700;color:#095744;margin-bottom:6px;">
                CloudJob — Nền tảng Tuyển dụng & Sàng lọc CV
              </div>
              <div style="font-size:11px;color:#94a3b8;line-height:1.5;margin-bottom:12px;">
                Vận hành trên AWS Serverless • Amazon SES (${safeRegion}) • Amazon Bedrock Claude Haiku 4.5
              </div>
              <div style="font-size:11px;color:#94a3b8;">
                Email được gửi tới ${safeEmail}.
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

function signHmac(key: crypto.BinaryLike, msg: string): Buffer {
  return crypto.createHmac('sha256', key).update(msg).digest();
}

export function sesDevPlugin(rootDir: string): Plugin {
  return {
    name: 'ses-dev-server',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (req.url !== '/api/auth/send-ses-otp' || req.method !== 'POST') {
          next();
          return;
        }
        const origin = req.headers.origin;
        if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
          sendJson(res, 403, { success: false, message: 'Origin is not permitted' });
          return;
        }

        let bodyStr = '';
        req.on('data', (chunk: Buffer) => {
          bodyStr += chunk.toString();
        });
        req.on('end', () => {
          try {
            const body = JSON.parse(bodyStr || '{}') as { email?: string; otp?: string };
            const { email, otp } = body;
            if (!email || !otp) {
              sendJson(res, 400, { success: false, message: 'Thiếu email hoặc mã OTP' });
              return;
            }

            const env = readLocalEnv(rootDir);
            const senderEmail = env.SES_SENDER_EMAIL || 'tinthanhn81@gmail.com';
            const accessKeyId = env.AWS_ACCESS_KEY_ID;
            const secretAccessKey = env.AWS_SECRET_ACCESS_KEY;
            const region = env.AWS_DEFAULT_REGION || 'us-east-1';

            if (!accessKeyId || !secretAccessKey) {
              sendJson(res, 500, { success: false, message: 'Chưa cấu hình AWS credentials trong .env.local' });
              return;
            }

            const params = new URLSearchParams();
            params.append('Action', 'SendEmail');
            params.append('Version', '2010-12-01');
            params.append('Source', senderEmail);
            params.append('Destination.ToAddresses.member.1', email);
            params.append('Message.Subject.Data', `[CloudJob] Mã xác thực OTP kích hoạt tài khoản: ${otp}`);
            params.append('Message.Subject.Charset', 'UTF-8');
            params.append('Message.Body.Html.Data', buildOtpHtml(email, otp, region));
            params.append('Message.Body.Html.Charset', 'UTF-8');

            const postData = params.toString();
            const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
            const dateStamp = amzDate.substring(0, 8);
            const host = `email.${region}.amazonaws.com`;

            const kDate = signHmac(`AWS4${secretAccessKey}`, dateStamp);
            const kRegion = signHmac(kDate, region);
            const kService = signHmac(kRegion, 'ses');
            const signingKey = signHmac(kService, 'aws4_request');

            const payloadHash = crypto.createHash('sha256').update(postData).digest('hex');
            const canonicalHeaders =
              `content-length:${Buffer.byteLength(postData)}\n` +
              'content-type:application/x-www-form-urlencoded\n' +
              `host:${host}\n` +
              `x-amz-date:${amzDate}\n`;
            const signedHeaders = 'content-length;content-type;host;x-amz-date';
            const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
            const algorithm = 'AWS4-HMAC-SHA256';
            const credentialScope = `${dateStamp}/${region}/ses/aws4_request`;
            const stringToSign = `${algorithm}\n${amzDate}\n${credentialScope}\n${crypto.createHash('sha256').update(canonicalRequest).digest('hex')}`;
            const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');
            const authorizationHeader = `${algorithm} Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

            const awsReq = https.request(
              {
                hostname: host,
                port: 443,
                path: '/',
                method: 'POST',
                headers: {
                  'Content-Type': 'application/x-www-form-urlencoded',
                  'Content-Length': Buffer.byteLength(postData),
                  'X-Amz-Date': amzDate,
                  Authorization: authorizationHeader
                },
                timeout: 8000
              },
              (awsRes) => {
                let resData = '';
                awsRes.on('data', (chunk: Buffer) => {
                  resData += chunk.toString();
                });
                awsRes.on('end', () => {
                  if (awsRes.statusCode && awsRes.statusCode >= 200 && awsRes.statusCode < 300) {
                    const match = resData.match(/<MessageId>(.*?)<\/MessageId>/);
                    sendJson(res, 200, {
                      success: true,
                      messageId: match ? match[1] : 'sent-via-ses',
                      sender: senderEmail,
                      recipient: email
                    });
                  } else {
                    const errMatch = resData.match(/<Message>(.*?)<\/Message>/);
                    sendJson(res, awsRes.statusCode || 500, {
                      success: false,
                      message: errMatch ? errMatch[1] : resData,
                      sender: senderEmail,
                      recipient: email
                    });
                  }
                });
              }
            );

            awsReq.on('error', (err) => {
              sendJson(res, 500, { success: false, message: err.message });
            });
            awsReq.write(postData);
            awsReq.end();
          } catch (err) {
            sendJson(res, 500, { success: false, message: err instanceof Error ? err.message : String(err) });
          }
        });
      });
    }
  };
}

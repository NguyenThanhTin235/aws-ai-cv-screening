export interface EmailTemplateOutput {
  subject: string;
  html: string;
  text: string;
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLayout(title: string, badge: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background-color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
  <div style="max-width:600px;margin:0 auto;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
    <div style="background-color:#095744;padding:20px 24px;color:#FFFFFF;">
      <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.85;">${escapeHtml(badge)}</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px;">CloudJob AI CV Screening Portal</div>
    </div>
    <div style="padding:24px;line-height:1.6;font-size:14px;color:#334155;">
      ${bodyHtml}
    </div>
    <div style="padding:16px 24px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">
      Email này được gửi tự động từ hệ thống CloudJob AI Screening Portal trên AWS Serverless.
    </div>
  </div>
</body>
</html>`;
}

export function buildAiCompletedEmail(params: {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  aiScore?: number;
  matchLevel?: string;
}): EmailTemplateOutput {
  const name = params.candidateName || 'Ứng viên';
  const job = params.jobTitle || 'Vị trí tuyển dụng';
  const company = params.companyName || 'Doanh nghiệp';
  const scoreLine =
    typeof params.aiScore === 'number'
      ? `<p style="margin:12px 0;"><strong>Kết quả phân tích AI:</strong> ${params.aiScore}/100 (${escapeHtml(params.matchLevel || 'COMPLETED')})</p>`
      : '';

  const subject = `[CloudJob] Hồ sơ ứng tuyển vị trí ${job} đã hoàn tất phân tích AI`;
  const html = wrapLayout(
    subject,
    'AI SCREENING COMPLETED',
    `<p>Xin chào <strong>${escapeHtml(name)}</strong>,</p>
     <p>Hồ sơ của bạn cho vị trí <strong>${escapeHtml(job)}</strong> tại <strong>${escapeHtml(company)}</strong> đã hoàn tất quá trình kiểm tra bảo mật S3 Quarantine và phân tích năng lực tự động.</p>
     ${scoreLine}
     <p>Bạn có thể đăng nhập vào Cổng Ứng viên CloudJob để xem chi tiết nhận xét kỹ năng và theo dõi phản hồi từ Bộ phận Tuyển dụng.</p>`
  );
  const text = `Xin chao ${name},\nHo so cua ban cho vi tri ${job} tai ${company} da hoan tat phan tich AI (${params.aiScore ?? '-'}/100, ${params.matchLevel || 'COMPLETED'}). Vui long dang nhap CloudJob de xem chi tiet.`;
  return { subject, html, text };
}

export function buildInterviewInviteEmail(params: {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  statusMessage?: string;
}): EmailTemplateOutput {
  const name = params.candidateName || 'Ứng viên';
  const job = params.jobTitle || 'Vị trí tuyển dụng';
  const company = params.companyName || 'Doanh nghiệp';
  const note = params.statusMessage || 'Hồ sơ của bạn đã vượt qua vòng sơ loại và được mời tham gia phỏng vấn.';

  const subject = `[CloudJob] Thư mời phỏng vấn vị trí ${job} tại ${company}`;
  const html = wrapLayout(
    subject,
    'INTERVIEW INVITATION',
    `<p>Xin chào <strong>${escapeHtml(name)}</strong>,</p>
     <p>Chúc mừng bạn, Bộ phận Tuyển dụng của <strong>${escapeHtml(company)}</strong> đã đánh giá cao hồ sơ ứng tuyển vị trí <strong>${escapeHtml(job)}</strong>.</p>
     <div style="margin:16px 0;padding:14px 16px;background-color:#ECFDF5;border-left:4px solid #095744;border-radius:6px;color:#065F46;">
       ${escapeHtml(note)}
     </div>
     <p>Nhà tuyển dụng sẽ liên hệ trực tiếp với bạn qua email hoặc số điện thoại để thống nhất lịch phỏng vấn chi tiết.</p>`
  );
  const text = `Xin chao ${name},\nChuc mung ban da duoc moi phong van vi tri ${job} tai ${company}. Ghi chu: ${note}`;
  return { subject, html, text };
}

export function buildRejectionEmail(params: {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  statusMessage?: string;
}): EmailTemplateOutput {
  const name = params.candidateName || 'Ứng viên';
  const job = params.jobTitle || 'Vị trí tuyển dụng';
  const company = params.companyName || 'Doanh nghiệp';
  const note =
    params.statusMessage ||
    'Hồ sơ hiện chưa phù hợp hoàn toàn với các tiêu chí ưu tiên của đợt tuyển dụng này.';

  const subject = `[CloudJob] Phản hồi hồ sơ ứng tuyển vị trí ${job} tại ${company}`;
  const html = wrapLayout(
    subject,
    'APPLICATION UPDATE',
    `<p>Xin chào <strong>${escapeHtml(name)}</strong>,</p>
     <p>Cảm ơn bạn đã quan tâm và gửi hồ sơ ứng tuyển vị trí <strong>${escapeHtml(job)}</strong> tại <strong>${escapeHtml(company)}</strong>.</p>
     <p>${escapeHtml(note)}</p>
     <p>Chúng tôi trân trọng thời gian và nỗ lực của bạn, đồng thời hy vọng có cơ hội đồng hành ở các vị trí phù hợp hơn trong tương lai.</p>`
  );
  const text = `Xin chao ${name},\nCam on ban da ung tuyen vi tri ${job} tai ${company}. ${note}`;
  return { subject, html, text };
}

export function buildTalentPoolInviteEmail(params: {
  candidateName: string;
  jobTitle: string;
  companyName: string;
  customMessage?: string;
}): EmailTemplateOutput {
  const name = params.candidateName || 'Ứng viên';
  const job = params.jobTitle || 'Vị trí mới phù hợp';
  const company = params.companyName || 'Doanh nghiệp';
  const extra = params.customMessage
    ? `<p style="margin:12px 0;padding:12px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;">${escapeHtml(params.customMessage)}</p>`
    : '';

  const subject = `[CloudJob] ${company} mời bạn ứng tuyển vị trí ${job}`;
  const html = wrapLayout(
    subject,
    'TALENT POOL INVITATION',
    `<p>Xin chào <strong>${escapeHtml(name)}</strong>,</p>
     <p>Từ Kho tài năng doanh nghiệp của <strong>${escapeHtml(company)}</strong>, hệ thống AI Rediscovery ghi nhận hồ sơ năng lực của bạn rất phù hợp với vị trí đang mở: <strong>${escapeHtml(job)}</strong>.</p>
     ${extra}
     <p>Vui lòng truy cập CloudJob để xem chi tiết mô tả công việc và phản hồi nếu bạn quan tâm.</p>`
  );
  const text = `Xin chao ${name},\n${company} moi ban ung tuyen vi tri ${job} tu Kho tai nang doanh nghiep.`;
  return { subject, html, text };
}

export function buildSystemNotificationEmail(params: {
  recipientName?: string;
  title: string;
  summary: string;
  body: string;
  categoryLabel: string;
  actionUrl?: string;
  details?: Array<{ label: string; value: string }>;
}): EmailTemplateOutput {
  const recipient = params.recipientName || 'Quý khách';
  const subject = `[CloudJob] ${params.title}`;
  const detailsHtml =
    Array.isArray(params.details) && params.details.length > 0
      ? `<div style="margin:16px 0;padding:14px 16px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;">
          ${params.details
            .map(
              (d) =>
                `<div style="margin:4px 0;font-size:13px;"><strong>${escapeHtml(d.label)}:</strong> ${escapeHtml(
                  d.value
                )}</div>`
            )
            .join('')}
        </div>`
      : '';
  const actionHtml = params.actionUrl
    ? `<p style="margin-top:18px;">Truy cập hệ thống CloudJob tại đường dẫn: <strong>${escapeHtml(
        params.actionUrl
      )}</strong></p>`
    : '';

  const html = wrapLayout(
    subject,
    params.categoryLabel,
    `<p>Xin chào <strong>${escapeHtml(recipient)}</strong>,</p>
     <p style="font-weight:600;color:#0F172A;">${escapeHtml(params.summary)}</p>
     <p style="white-space:pre-line;">${escapeHtml(params.body)}</p>
     ${detailsHtml}
     ${actionHtml}`
  );
  const text = `Xin chao ${recipient},\n${params.title}\n${params.summary}\n${params.body}`;
  return { subject, html, text };
}

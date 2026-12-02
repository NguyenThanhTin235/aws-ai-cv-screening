import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../../context/NotificationContext';
import type { NotificationCategory, NotificationSeverity } from '../../types';

function formatCategoryLabel(cat: NotificationCategory): string {
  if (cat === 'APPLICATION') return 'Hồ sơ ứng tuyển';
  if (cat === 'INTERVIEW') return 'Lịch phỏng vấn';
  if (cat === 'JOB_MODERATION') return 'Kiểm duyệt tin';
  return 'Hệ thống';
}

function formatSeverityLabel(sev: NotificationSeverity): string {
  if (sev === 'SUCCESS') return 'Thành công';
  if (sev === 'WARNING') return 'Cảnh báo';
  if (sev === 'CRITICAL') return 'Quan trọng';
  return 'Thông tin';
}

function formatEmailStatusLabel(status?: string): string {
  const s = (status || '').toUpperCase();
  if (s === 'SENT') return 'Đã gửi email';
  if (s === 'QUEUED') return 'Đang chờ gửi email';
  if (s === 'SKIPPED_OPT_OUT') return 'Đã tắt nhận email';
  if (s === 'SKIPPED_SANDBOX') return 'Chưa gửi (SES Sandbox)';
  if (s === 'FAILED') return 'Gửi email thất bại';
  return 'Thông báo trong hệ thống';
}

export const NotificationDetailModal: React.FC = () => {
  const { selectedNotification, closeNotification } = useNotifications();
  const navigate = useNavigate();

  useEffect(() => {
    if (!selectedNotification) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeNotification();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNotification, closeNotification]);

  if (!selectedNotification) return null;

  const meta = selectedNotification.metadata || {};
  const actionUrl = typeof meta.actionUrl === 'string' ? meta.actionUrl : '';
  const jobTitle = typeof meta.jobTitle === 'string' ? meta.jobTitle : '';
  const companyName = typeof meta.companyName === 'string' ? meta.companyName : '';
  const moderationReason = typeof meta.moderationReason === 'string' ? meta.moderationReason : '';

  const severityStyle =
    selectedNotification.severity === 'SUCCESS'
      ? { bg: '#f0fdf4', color: '#095744', border: '#bbf7d0' }
      : selectedNotification.severity === 'WARNING'
      ? { bg: '#fffbeb', color: '#92400e', border: '#fde68a' }
      : selectedNotification.severity === 'CRITICAL'
      ? { bg: '#fef2f2', color: '#b42318', border: '#fecaca' }
      : { bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 1200
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết thông báo"
      onClick={closeNotification}
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderTop: '4px solid var(--color-primary, #095744)',
          borderRadius: '14px',
          maxWidth: '640px',
          width: '100%',
          maxHeight: '88vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 18px 40px rgba(15, 23, 42, 0.2)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px 16px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '16px'
          }}
        >
          <div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 700,
                  padding: '3px 10px',
                  borderRadius: '999px',
                  backgroundColor: '#f1f5f9',
                  color: '#334155'
                }}
              >
                {formatCategoryLabel(selectedNotification.category)}
              </span>
              <span
                style={{
                  fontSize: '11.5px',
                  fontWeight: 700,
                  padding: '3px 10px',
                  borderRadius: '999px',
                  backgroundColor: severityStyle.bg,
                  color: severityStyle.color,
                  border: `1px solid ${severityStyle.border}`
                }}
              >
                {formatSeverityLabel(selectedNotification.severity)}
              </span>
            </div>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0f172a', lineHeight: 1.35 }}>
              {selectedNotification.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeNotification}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            Đóng
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '20px 24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '10px',
              padding: '12px 14px',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              fontSize: '12.5px'
            }}
          >
            <div>
              <div style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                Thời gian gửi
              </div>
              <div style={{ color: '#0f172a', fontWeight: 600, marginTop: '3px' }}>
                {selectedNotification.createdAt
                  ? new Date(selectedNotification.createdAt).toLocaleString('vi-VN')
                  : '-'}
              </div>
            </div>
            <div>
              <div style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                Trạng thái Email
              </div>
              <div style={{ color: '#095744', fontWeight: 700, marginTop: '3px' }}>
                {formatEmailStatusLabel(selectedNotification.emailStatus)}
              </div>
            </div>
            {jobTitle && (
              <div>
                <div style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                  Vị trí liên quan
                </div>
                <div style={{ color: '#0f172a', fontWeight: 600, marginTop: '3px' }}>{jobTitle}</div>
              </div>
            )}
            {companyName && (
              <div>
                <div style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}>
                  Doanh nghiệp
                </div>
                <div style={{ color: '#0f172a', fontWeight: 600, marginTop: '3px' }}>{companyName}</div>
              </div>
            )}
          </div>

          {moderationReason && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                backgroundColor: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                fontSize: '13.5px',
                lineHeight: 1.5
              }}
            >
              <strong>Lý do tạm khóa:</strong> {moderationReason}
            </div>
          )}

          <div>
            <div
              style={{
                fontSize: '13.5px',
                fontWeight: 700,
                color: '#0f172a',
                paddingLeft: '10px',
                borderLeft: '3px solid var(--color-primary, #095744)',
                marginBottom: '8px'
              }}
            >
              Nội dung chi tiết
            </div>
            <div style={{ fontSize: '14px', color: '#334155', lineHeight: 1.7, whiteSpace: 'pre-line' }}>
              {selectedNotification.body || selectedNotification.summary}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 24px',
            backgroundColor: '#f8fafc',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px'
          }}
        >
          <button
            type="button"
            onClick={closeNotification}
            style={{
              padding: '8px 16px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#0f172a',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            Đóng
          </button>
          {actionUrl && (
            <button
              type="button"
              onClick={() => {
                closeNotification();
                navigate(actionUrl);
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                backgroundColor: 'var(--color-primary, #095744)',
                color: '#ffffff',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Đi tới trang liên quan
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

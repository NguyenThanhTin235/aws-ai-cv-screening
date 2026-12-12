import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { formatConsentPurpose, formatConsentStatus, formatDsrStatus } from '../../utils/viLabels';
import type { PrivacyConsentsResponse } from '../../types';

export const PrivacyDsrTab: React.FC = () => {
  const [data, setData] = useState<PrivacyConsentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [talentPool, setTalentPool] = useState(true);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [aiImprovement, setAiImprovement] = useState(false);

  const [confirmText, setConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');

  const loadConsents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPrivacyConsents();
      setData(res);
      setTalentPool(res.consents.talentPool);
      setEmailNotifications(res.consents.emailNotifications);
      setAiImprovement(res.consents.aiImprovement);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải cấu hình quyền riêng tư.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConsents();
  }, [loadConsents]);

  const handleToggleConsent = async (
    purpose: 'TALENT_POOL' | 'EMAIL_NOTIFICATIONS' | 'AI_IMPROVEMENT',
    nextValue: boolean
  ) => {
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.updatePrivacyConsent({
        purpose,
        status: nextValue ? 'GRANTED' : 'REVOKED'
      });
      setNotice(res.message);
      await loadConsents();
    } catch (err: any) {
      setError(err?.message || 'Không thể cập nhật quyền đồng ý.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportJson = async () => {
    setExporting(true);
    setNotice(null);
    setError(null);
    try {
      const exported = await api.exportMyData();
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cloudjob-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setNotice('Đã xuất toàn bộ dữ liệu cá nhân ra định dạng JSON thành công.');
    } catch (err: any) {
      setError(err?.message || 'Không thể xuất dữ liệu cá nhân.');
    } finally {
      setExporting(false);
    }
  };

  const handleRequestDeletion = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.requestAccountDeletion({
        confirmationText: confirmText.trim(),
        reason: deleteReason.trim() || undefined
      });
      setNotice(`${res.message} (Mã yêu cầu: ${res.requestId})`);
      setConfirmText('');
      setDeleteReason('');
      await loadConsents();
    } catch (err: any) {
      setError(err?.message || 'Không thể gửi yêu cầu xóa tài khoản.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <section className="cd-panel">
        <div className="cd-empty-box">Đang tải cài đặt quyền riêng tư và dữ liệu DSR...</div>
      </section>
    );
  }

  return (
    <section className="cd-panel">
      <div className="cd-panel-header">
        <div className="cd-panel-title-area">
          <h1 className="cd-panel-title">Quyền riêng tư và Bảo mật dữ liệu (DSR)</h1>
          <p className="cd-panel-desc">
            Quản lý sự đồng ý xử lý dữ liệu theo Nghị định 13/2023/NĐ-CP và Nghị định 356/2025
          </p>
        </div>
      </div>

      {notice && (
        <div className="cd-alert-success" role="alert" style={{ marginBottom: '16px' }}>
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '13px',
            fontWeight: 600
          }}
        >
          {error}
        </div>
      )}

      {/* Card 1: Consent Preferences */}
      <div
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '20px',
          marginBottom: '20px'
        }}
      >
        <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 12px 0', color: '#0f172a' }}>
          Cài đặt quyền đồng ý (Granular Consent)
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', cursor: 'pointer' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
                Kho tài năng doanh nghiệp (Talent Pool)
              </div>
              <div style={{ fontSize: '12.5px', color: '#475569' }}>
                Cho phép nhà tuyển dụng lưu hồ sơ để mời ứng tuyển cho các vị trí phù hợp. Khi tắt, hồ sơ sẽ tự động gỡ khỏi mọi Talent Pool.
              </div>
            </div>
            <input
              type="checkbox"
              checked={talentPool}
              disabled={saving}
              onChange={(e) => {
                setTalentPool(e.target.checked);
                handleToggleConsent('TALENT_POOL', e.target.checked);
              }}
              style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
            />
          </label>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', cursor: 'pointer' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
                Thông báo qua Email (Amazon SES)
              </div>
              <div style={{ fontSize: '12.5px', color: '#475569' }}>
                Nhận email thông báo khi AI hoàn tất chấm điểm hoặc khi nhà tuyển dụng cập nhật trạng thái hồ sơ.
              </div>
            </div>
            <input
              type="checkbox"
              checked={emailNotifications}
              disabled={saving}
              onChange={(e) => {
                setEmailNotifications(e.target.checked);
                handleToggleConsent('EMAIL_NOTIFICATIONS', e.target.checked);
              }}
              style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
            />
          </label>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', cursor: 'pointer' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: '14px', color: '#0f172a' }}>
                Cải thiện độ chính xác mô hình AI (Ẩn danh)
              </div>
              <div style={{ fontSize: '12.5px', color: '#475569' }}>
                Cho phép sử dụng dữ liệu kỹ năng đã khử thông tin định danh cá nhân (PII) để kiểm chuẩn Rubric.
              </div>
            </div>
            <input
              type="checkbox"
              checked={aiImprovement}
              disabled={saving}
              onChange={(e) => {
                setAiImprovement(e.target.checked);
                handleToggleConsent('AI_IMPROVEMENT', e.target.checked);
              }}
              style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
            />
          </label>
        </div>

        {data?.consentHistory && data.consentHistory.length > 0 && (
          <div style={{ marginTop: '16px', borderTop: '1px solid #e2e8f0', paddingTop: '12px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '8px' }}>
              Nhật ký đồng thuận bất biến (Gần nhất)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px', color: '#334155' }}>
              {data.consentHistory.slice(0, 5).map((item) => (
                <div key={item.SK}>
                  {new Date(item.grantedAt).toLocaleString('vi-VN')} - {formatConsentPurpose(item.purpose)}: {formatConsentStatus(item.status)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Card 2: Data Portability */}
      <div
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '20px',
          marginBottom: '20px'
        }}
      >
        <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 8px 0', color: '#0f172a' }}>
          Xuất dữ liệu cá nhân (Right to Data Portability)
        </h2>
        <p style={{ fontSize: '13px', color: '#475569', margin: '0 0 14px 0', lineHeight: 1.5 }}>
          Bạn có quyền tải bản sao lưu đầy đủ thông tin cá nhân, lịch sử ứng tuyển, danh sách CV và nhật ký đồng thuận ở định dạng JSON tiêu chuẩn.
        </p>
        <button
          type="button"
          className="cd-btn-secondary"
          disabled={exporting}
          onClick={handleExportJson}
          style={{ borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
        >
          {exporting ? 'Đang xuất dữ liệu...' : 'Tải xuống dữ liệu của tôi (.JSON)'}
        </button>
      </div>

      {/* Card 3: Danger Zone - DSR Deletion */}
      <div
        style={{
          backgroundColor: '#fef2f2',
          border: '1px solid #dc2626',
          borderRadius: '12px',
          padding: '20px'
        }}
      >
        <h2 style={{ fontSize: '16px', fontWeight: 700, margin: '0 0 8px 0', color: '#991b1b' }}>
          Vùng nguy hiểm: Yêu cầu xóa tài khoản và Ẩn danh hóa DSR
        </h2>
        <p style={{ fontSize: '13px', color: '#7f1d1d', margin: '0 0 14px 0', lineHeight: 1.5 }}>
          Thao tác này sẽ kích hoạt quy trình xóa vĩnh viễn toàn bộ tệp CV PDF trên Amazon S3, ẩn danh hóa hồ sơ ứng tuyển thành ANONYMIZED_USER trên DynamoDB và vô hiệu hóa tài khoản Cognito. Thao tác này không thể khôi phục.
        </p>

        {data?.dsrRequests && data.dsrRequests.length > 0 && (
          <div style={{ marginBottom: '14px', padding: '10px 12px', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #fecaca', fontSize: '12.5px' }}>
            <strong>Yêu cầu DSR đã gửi:</strong>{' '}
            {data.dsrRequests.map((r) => `${r.requestId} (${formatDsrStatus(r.status)})`).join(', ')}
          </div>
        )}

        <form onSubmit={handleRequestDeletion} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <input
            type="text"
            className="cd-input"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="Nhập chính xác: XAC NHAN XOA TAI KHOAN"
            required
          />
          <input
            type="text"
            className="cd-input"
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="Lý do yêu cầu xóa dữ liệu (tùy chọn)"
          />
          <div>
            <button
              type="submit"
              disabled={deleting}
              style={{
                backgroundColor: '#dc2626',
                color: '#ffffff',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 18px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: deleting ? 'not-allowed' : 'pointer'
              }}
            >
              {deleting ? 'Đang gửi yêu cầu...' : 'Yêu cầu xóa tài khoản vĩnh viễn'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
};

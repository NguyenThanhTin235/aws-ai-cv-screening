import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { DlqMessageItem } from '../../types';

export const DlqIncidentManager: React.FC = () => {
  const [approximateCount, setApproximateCount] = useState(0);
  const [inFlightCount, setInFlightCount] = useState(0);
  const [messages, setMessages] = useState<DlqMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedPayload, setSelectedPayload] = useState<DlqMessageItem | null>(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAdminDlqMessages();
      setApproximateCount(res.approximateCount);
      setInFlightCount(res.inFlightCount);
      setMessages(res.messages || []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách thông điệp DLQ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  const handleRedriveAll = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.redriveDlq({ mode: 'ALL' });
      setNotice(res.message);
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Không thể thực hiện Redrive DLQ.');
    } finally {
      setBusy(false);
    }
  };

  const handleRedriveSingle = async (msg: DlqMessageItem) => {
    setBusy(true);
    setNotice(null);
    try {
      const res = await api.redriveDlq({
        receiptHandle: msg.receiptHandle,
        body: msg.body
      });
      setNotice(res.message);
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Không thể thử lại thông điệp.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSingle = async (msg: DlqMessageItem) => {
    setBusy(true);
    setNotice(null);
    try {
      await api.deleteDlqMessage({ receiptHandle: msg.receiptHandle });
      setNotice(`Đã xóa thông điệp ${msg.messageId} khỏi DLQ.`);
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Không thể xóa thông điệp.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="ad-header">
        <div>
          <h1 className="ad-title">Giám sát Dead-Letter Queue (DLQ Incident Manager)</h1>
          <p className="ad-subtitle">
            Theo dõi thông điệp lỗi từ cv-portal-dev-cv-dlq và thực hiện Redrive về hàng đợi xử lý chính
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="ad-btn" onClick={loadMessages} disabled={busy}>
            Làm mới
          </button>
          <button
            type="button"
            className="ad-btn ad-btn-primary"
            disabled={busy || approximateCount === 0}
            onClick={handleRedriveAll}
          >
            Redrive tất cả
          </button>
        </div>
      </div>

      {notice && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#095744', color: '#095744' }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#dc2626', color: '#dc2626' }}>
          {error}
        </div>
      )}

      <div className="ad-stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <div className="ad-card">
          <div className="ad-stat-label">Tổng thông điệp trong DLQ</div>
          <div className="ad-stat-value" style={{ color: approximateCount > 0 ? '#dc2626' : '#095744' }}>
            {approximateCount}
          </div>
          <div className="ad-stat-sub">Ngưỡng CloudWatch Alarm: &gt;= 1</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Đang đọc kiểm tra (In-Flight)</div>
          <div className="ad-stat-value">{inFlightCount}</div>
          <div className="ad-stat-sub">VisibilityTimeout: 5s</div>
        </div>
      </div>

      {loading && <div className="ad-card">Đang đọc thông điệp từ SQS DLQ...</div>}

      {!loading && messages.length === 0 && (
        <div className="ad-card" style={{ textAlign: 'center', color: '#475569' }}>
          Hàng đợi DLQ hiện đang sạch (0 thông điệp lỗi).
        </div>
      )}

      {!loading && messages.length > 0 && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Message ID</th>
                <th>Số lần nhận</th>
                <th>Nội dung tóm tắt</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={m.messageId}>
                  <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{m.messageId}</td>
                  <td>{m.attributes?.ApproximateReceiveCount || '1'}</td>
                  <td style={{ maxWidth: '380px', fontFamily: 'monospace', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {m.body}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button type="button" className="ad-btn" onClick={() => setSelectedPayload(m)}>
                        Chi tiết lỗi
                      </button>
                      <button
                        type="button"
                        className="ad-btn ad-btn-primary"
                        disabled={busy}
                        onClick={() => handleRedriveSingle(m)}
                      >
                        Thử lại ngay
                      </button>
                      <button
                        type="button"
                        className="ad-btn ad-btn-danger-outline"
                        disabled={busy}
                        onClick={() => handleDeleteSingle(m)}
                      >
                        Xóa bỏ
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedPayload && (
        <div className="ad-modal-backdrop" role="dialog" aria-modal="true">
          <div className="ad-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '16px' }}>Payload thông điệp DLQ: {selectedPayload.messageId}</h2>
              <button type="button" className="ad-btn" onClick={() => setSelectedPayload(null)}>
                Đóng
              </button>
            </div>
            <pre className="ad-json-pre">
              {(() => {
                try {
                  return JSON.stringify(JSON.parse(selectedPayload.body), null, 2);
                } catch {
                  return selectedPayload.body;
                }
              })()}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};

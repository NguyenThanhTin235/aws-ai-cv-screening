import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { AppDialogModal } from '../common/AppDialogModal';
import { CvComparisonModal } from './CvComparisonModal';
import type { CvVersionItem } from '../../types';

interface CvVersionHistoryModalProps {
  cvId: string;
  cvTitle: string;
  onClose: () => void;
  onVersionRestored: (restored: CvVersionItem) => void;
}

const VERSION_TYPE_LABEL: Record<string, string> = {
  ORIGINAL: 'Bản gốc',
  GENERAL_IMPROVED: 'Cải thiện tổng thể',
  JOB_OPTIMIZED: 'Tối ưu theo việc làm',
  RESTORED: 'Bản khôi phục'
};

const VERSION_PILL_CLASS: Record<string, string> = {
  ORIGINAL: 'cva-pill cva-pill-original',
  GENERAL_IMPROVED: 'cva-pill cva-pill-general',
  JOB_OPTIMIZED: 'cva-pill cva-pill-job',
  RESTORED: 'cva-pill cva-pill-restored'
};

export const CvVersionHistoryModal: React.FC<CvVersionHistoryModalProps> = ({
  cvId,
  cvTitle,
  onClose,
  onVersionRestored
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [versions, setVersions] = useState<CvVersionItem[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null);

  const [compareFrom, setCompareFrom] = useState<string>('v0001');
  const [compareTo, setCompareTo] = useState<string>('');
  const [showCompare, setShowCompare] = useState(false);

  const [restoreTarget, setRestoreTarget] = useState<CvVersionItem | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadVersions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCvVersions(cvId);
      setVersions(res.versions || []);
      if (res.versions.length >= 2) {
        setCompareFrom(res.versions[res.versions.length - 1].versionId);
        setCompareTo(res.versions[0].versionId);
      } else if (res.versions.length === 1) {
        setCompareFrom(res.versions[0].versionId);
        setCompareTo(res.versions[0].versionId);
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải lịch sử phiên bản CV.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVersions();
  }, [cvId]);

  const handlePreviewPdf = async (versionId: string) => {
    try {
      const res = await api.getCvVersions(cvId, versionId);
      setPreviewVersionId(versionId);
      setPreviewUrl(res.preview?.downloadUrl || null);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải liên kết xem trước PDF.');
    }
  };

  const executeRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const created = await api.restoreCvVersion(cvId, restoreTarget.versionId);
      onVersionRestored(created);
      setRestoreTarget(null);
      await loadVersions();
    } catch (err: any) {
      setError(err?.message || 'Không thể khôi phục phiên bản này.');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="cva-overlay-center" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="cva-modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="cva-header">
          <div>
            <h2 className="cva-title">Lịch sử phiên bản CV: {cvTitle}</h2>
            <p className="cva-subtitle">
              Bản gốc và các phiên bản đã dùng ứng tuyển được bảo toàn bất biến
            </p>
          </div>
          <button type="button" className="cva-btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="cva-body">
          {loading && <div className="cva-skeleton" style={{ height: '240px' }} />}
          {error && <div className="cva-diff-before">{error}</div>}

          {!loading && versions.length >= 2 && (
            <div
              style={{
                display: 'flex',
                gap: '10px',
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: '12px 14px',
                background: 'var(--surface, #f9f9f9)',
                borderRadius: '6px',
                border: '1px solid var(--border, #eaeaea)',
                marginBottom: '16px'
              }}
            >
              <strong style={{ fontSize: '13px' }}>So sánh phiên bản:</strong>
              <select
                className="cva-input"
                style={{ width: 'auto' }}
                value={compareFrom}
                onChange={(e) => setCompareFrom(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.versionId} value={v.versionId}>
                    {v.versionId} ({VERSION_TYPE_LABEL[v.versionType] || v.versionType})
                  </option>
                ))}
              </select>
              <span style={{ fontSize: '13px' }}>với</span>
              <select
                className="cva-input"
                style={{ width: 'auto' }}
                value={compareTo}
                onChange={(e) => setCompareTo(e.target.value)}
              >
                {versions.map((v) => (
                  <option key={v.versionId} value={v.versionId}>
                    {v.versionId} ({VERSION_TYPE_LABEL[v.versionType] || v.versionType})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cva-btn-primary"
                disabled={!compareFrom || !compareTo || compareFrom === compareTo}
                onClick={() => setShowCompare(true)}
              >
                So sánh chi tiết
              </button>
            </div>
          )}

          {!loading &&
            versions.map((ver) => (
              <div key={ver.versionId} className="cva-editor-section">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: '12px',
                    flexWrap: 'wrap'
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <strong style={{ fontSize: '15px' }}>{ver.versionId}</strong>
                      <span className={VERSION_PILL_CLASS[ver.versionType] || 'cva-pill cva-pill-original'}>
                        {VERSION_TYPE_LABEL[ver.versionType] || ver.versionType}
                      </span>
                      {(ver.usedInApplicationCount || 0) > 0 && (
                        <span className="cva-pill cva-pill-general">
                          Đã dùng ứng tuyển ({ver.usedInApplicationCount})
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text)', marginBottom: '4px' }}>
                      {ver.changeSummary}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--muted)' }}>
                      Tạo lúc: {new Date(ver.createdAt).toLocaleString('vi-VN')}
                      {ver.parentVersionId ? ` | Nguồn từ: ${ver.parentVersionId}` : ''}
                      {ver.targetJobTitle ? ` | Vị trí mục tiêu: ${ver.targetJobTitle}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="cva-btn-secondary"
                      onClick={() => handlePreviewPdf(ver.versionId)}
                    >
                      Xem PDF
                    </button>
                    {ver.versionNumber < (versions[0]?.versionNumber || 1) && (
                      <button
                        type="button"
                        className="cva-btn-secondary"
                        onClick={() => setRestoreTarget(ver)}
                      >
                        Khôi phục thành bản mới
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}

          {previewVersionId && previewUrl && (
            <div style={{ marginTop: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
                <strong>Xem trước PDF phiên bản {previewVersionId}</strong>
                <button
                  type="button"
                  className="cva-btn-secondary"
                  onClick={() => {
                    setPreviewVersionId(null);
                    setPreviewUrl(null);
                  }}
                >
                  Đóng xem trước
                </button>
              </div>
              <iframe
                title={`PDF ${previewVersionId}`}
                src={previewUrl}
                style={{ width: '100%', height: '480px', border: '1px solid var(--border)', borderRadius: '6px' }}
              />
            </div>
          )}
        </div>
      </div>

      {showCompare && (
        <CvComparisonModal
          cvId={cvId}
          fromVersionId={compareFrom}
          toVersionId={compareTo}
          onClose={() => setShowCompare(false)}
        />
      )}

      <AppDialogModal
        isOpen={Boolean(restoreTarget)}
        mode="confirm"
        title="Xác nhận khôi phục phiên bản CV"
        message={`Hệ thống sẽ tạo một phiên bản mới từ nội dung của ${restoreTarget?.versionId || ''} mà không xóa các phiên bản trung gian.`}
        confirmLabel="Xác nhận khôi phục"
        cancelLabel="Hủy"
        loading={restoring}
        onConfirm={executeRestore}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
};

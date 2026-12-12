import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { formatCvVersionType } from '../../utils/viLabels';
import type { CvVersionComparison } from '../../types';

interface CvComparisonModalProps {
  cvId: string;
  fromVersionId: string;
  toVersionId: string;
  onClose: () => void;
}

export const CvComparisonModal: React.FC<CvComparisonModalProps> = ({
  cvId,
  fromVersionId,
  toVersionId,
  onClose
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<CvVersionComparison | null>(null);
  const [viewMode, setViewMode] = useState<'diff' | 'pdf'>('diff');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .compareCvVersions(cvId, fromVersionId, toVersionId)
      .then((res) => {
        if (active) setComparison(res);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'Không thể tải dữ liệu so sánh phiên bản.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cvId, fromVersionId, toVersionId]);

  return (
    <div className="cva-overlay-center" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="cva-modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="cva-header">
          <div>
            <h2 className="cva-title">
              So sánh phiên bản CV: {fromVersionId} và {toVersionId}
            </h2>
            <p className="cva-subtitle">
              Đối chiếu chi tiết nội dung trước và sau khi cải thiện hoặc tối ưu theo công việc
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className={viewMode === 'diff' ? 'cva-btn-primary' : 'cva-btn-secondary'}
              onClick={() => setViewMode('diff')}
            >
              So sánh văn bản
            </button>
            <button
              type="button"
              className={viewMode === 'pdf' ? 'cva-btn-primary' : 'cva-btn-secondary'}
              onClick={() => setViewMode('pdf')}
            >
              Xem song song bản PDF
            </button>
            <button type="button" className="cva-btn-secondary" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>

        <div className="cva-body">
          {loading && (
            <div>
              <div className="cva-skeleton" style={{ height: '48px', marginBottom: '12px' }} />
              <div className="cva-skeleton" style={{ height: '240px' }} />
            </div>
          )}

          {!loading && error && (
            <div className="cva-diff-before">{error}</div>
          )}

          {!loading && !error && comparison && viewMode === 'diff' && (
            <div>
              <div
                style={{
                  display: 'flex',
                  gap: '12px',
                  flexWrap: 'wrap',
                  marginBottom: '16px'
                }}
              >
                <span className="cva-pill cva-pill-general">
                  Thêm mới: {comparison.diff.summary.addedCount}
                </span>
                <span className="cva-pill cva-pill-restored">
                  Đã chỉnh sửa: {comparison.diff.summary.modifiedCount}
                </span>
                <span className="cva-pill cva-pill-danger">
                  Đã bỏ: {comparison.diff.summary.removedCount}
                </span>
                <span className="cva-pill cva-pill-original">
                  Giữ nguyên: {comparison.diff.summary.unchangedCount}
                </span>
              </div>

              {comparison.diff.sections.map((sec) => (
                <div key={sec.section} className="cva-editor-section">
                  <div className="cva-editor-section-header">
                    <h4 className="cva-editor-section-title">{sec.label}</h4>
                  </div>
                  {sec.changes.map((chg) => (
                    <div
                      key={chg.blockId}
                      style={{
                        marginBottom: '10px',
                        paddingBottom: '10px',
                        borderBottom: '1px solid var(--rule, #f3f3f3)'
                      }}
                    >
                      {chg.status === 'MODIFIED' && (
                        <>
                          <div className="cva-diff-before">
                            <strong>Trước ({fromVersionId}):</strong> {chg.before}
                          </div>
                          <div className="cva-diff-after">
                            <strong>Sau ({toVersionId}):</strong> {chg.after}
                          </div>
                        </>
                      )}
                      {chg.status === 'ADDED' && (
                        <div className="cva-diff-after">
                          <strong>Mới thêm ({toVersionId}):</strong> {chg.after}
                        </div>
                      )}
                      {chg.status === 'REMOVED' && (
                        <div className="cva-diff-before">
                          <strong>Đã gỡ bỏ:</strong> {chg.before}
                        </div>
                      )}
                      {chg.status === 'UNCHANGED' && (
                        <div style={{ fontSize: '13px', color: 'var(--muted, #636361)' }}>
                          {chg.after}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {!loading && !error && comparison && viewMode === 'pdf' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', height: '100%' }}>
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: '520px' }}>
                <div style={{ fontWeight: 700, marginBottom: '8px', fontSize: '13px' }}>
                  Phiên bản {fromVersionId} ({formatCvVersionType(comparison.fromVersion.versionType)})
                </div>
                {comparison.fromPdfUrl ? (
                  <iframe
                    title={`PDF ${fromVersionId}`}
                    src={comparison.fromPdfUrl}
                    style={{ flex: 1, width: '100%', border: '1px solid var(--border)', borderRadius: '6px' }}
                  />
                ) : (
                  <div className="cva-disclaimer-box">Không có tệp PDF xem trước cho phiên bản này.</div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', minHeight: '520px' }}>
                <div style={{ fontWeight: 700, marginBottom: '8px', fontSize: '13px' }}>
                  Phiên bản {toVersionId} ({formatCvVersionType(comparison.toVersion.versionType)})
                </div>
                {comparison.toPdfUrl ? (
                  <iframe
                    title={`PDF ${toVersionId}`}
                    src={comparison.toPdfUrl}
                    style={{ flex: 1, width: '100%', border: '1px solid var(--border)', borderRadius: '6px' }}
                  />
                ) : (
                  <div className="cva-disclaimer-box">Không có tệp PDF xem trước cho phiên bản này.</div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

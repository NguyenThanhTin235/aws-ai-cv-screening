import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { DsrRequestItem } from '../../types';
import { formatDsrStatus } from '../../utils/viLabels';
import { AppDialogModal } from '../../components/common/AppDialogModal';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

export const DsrComplianceManager: React.FC = () => {
  const [requests, setRequests] = useState<DsrRequestItem[]>([]);
  const pagination = useTablePagination(requests);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState<DsrRequestItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<DsrRequestItem | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await api.getAdminDsrRequests();
      setRequests(items);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách yêu cầu DSR.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleApprove = async () => {
    if (!confirmApprove) return;
    setBusyId(confirmApprove.requestId);
    setNotice(null);
    setError(null);
    try {
      const res = await api.approveDsrRequest(confirmApprove.requestId);
      setNotice(
        `Đã thực thi ẩn danh hóa dữ liệu cho ${confirmApprove.requestId}: xóa ${res.summary?.deletedS3Objects ?? 0} file S3, ẩn danh ${res.summary?.anonymizedApplications ?? 0} hồ sơ.`
      );
      setConfirmApprove(null);
      await loadRequests();
    } catch (err: any) {
      setError(err?.message || 'Phê duyệt DSR thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = (req: DsrRequestItem) => {
    setRejectTarget(req);
  };

  const handleConfirmReject = async (reason?: string) => {
    if (!rejectTarget || !reason) return;
    setBusyId(rejectTarget.requestId);
    setNotice(null);
    setError(null);
    try {
      await api.rejectDsrRequest(rejectTarget.requestId, reason);
      setNotice(`Đã từ chối yêu cầu ${rejectTarget.requestId}.`);
      setRejectTarget(null);
      await loadRequests();
    } catch (err: any) {
      setError(err?.message || 'Không thể từ chối yêu cầu DSR.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'PENDING_APPROVAL').length;
  const completedCount = requests.filter((r) => r.status === 'COMPLETED').length;
  const rejectedCount = requests.filter((r) => r.status === 'REJECTED').length;

  return (
    <div className="rbac-page">
      <AdminPageHeader title="Quản lý và phê duyệt yêu cầu xóa dữ liệu" subtitle="Thực thi quyền xóa dữ liệu và ẩn danh hóa cá nhân theo quy định hiện hành." breadcrumbs={['Quản trị', 'Quản trị và tuân thủ', 'Yêu cầu dữ liệu cá nhân']} actions={<button type="button" className="ad-btn" onClick={loadRequests}>Làm mới</button>} />

      {notice && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}>
          {notice}
        </div>
      )}
      {error && (
        <div className="ad-card" style={{ marginBottom: '16px', borderColor: '#dc2626', color: '#dc2626' }}>
          {error}
        </div>
      )}

      <div className="ad-stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div className="ad-card">
          <div className="ad-stat-label">Chờ phê duyệt</div>
          <div className="ad-stat-value" style={{ color: '#d97706' }}>{pendingCount}</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Đã ẩn danh hóa</div>
          <div className="ad-stat-value" style={{ color: 'var(--color-primary)' }}>{completedCount}</div>
        </div>
        <div className="ad-card">
          <div className="ad-stat-label">Đã từ chối</div>
          <div className="ad-stat-value">{rejectedCount}</div>
        </div>
      </div>

      {loading && <AdminSkeleton variant="table" rows={6} label="Đang tải danh sách yêu cầu DSR" />}

      {!loading && requests.length === 0 && (
        <div className="ad-card" style={{ textAlign: 'center', color: '#475569' }}>
          Chưa có yêu cầu xóa dữ liệu DSR nào từ người dùng.
        </div>
      )}

      {!loading && requests.length > 0 && (
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead>
              <tr>
                <th>Mã yêu cầu</th>
                <th>Ứng viên</th>
                <th>Lý do</th>
                <th>Ngày gửi</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedItems.map((r) => (
                <tr key={r.requestId}>
                  <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{r.requestId}</td>
                  <td>
                    <strong>{r.userName || r.userEmail}</strong>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>{r.userEmail}</div>
                  </td>
                  <td>{r.reason || '-'}</td>
                  <td>{new Date(r.requestedAt).toLocaleString('vi-VN')}</td>
                  <td>
                    <StatusBadge tone={r.status === 'COMPLETED' ? 'good' : r.status === 'PENDING_APPROVAL' ? 'warn' : r.status === 'REJECTED' ? 'bad' : 'neutral'}>
                      {formatDsrStatus(r.status)}
                    </StatusBadge>
                  </td>
                  <td>
                    {r.status === 'PENDING_APPROVAL' ? (
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="ad-btn ad-btn-danger"
                          disabled={busyId === r.requestId}
                          onClick={() => setConfirmApprove(r)}
                        >
                          Phê duyệt xóa và Ẩn danh
                        </button>
                        <button
                          type="button"
                          className="ad-btn"
                          disabled={busyId === r.requestId}
                          onClick={() => handleReject(r)}
                        >
                          Từ chối
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: '12px', color: '#64748b' }}>
                        {r.summary
                          ? `Tệp S3 đã xóa: ${r.summary.deletedS3Objects} · Hồ sơ đã ẩn danh: ${r.summary.anonymizedApplications}`
                          : r.rejectionReason || 'Đã xử lý'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination totalItems={pagination.totalItems} currentPage={pagination.page} pageSize={pagination.pageSize} onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize} itemLabel="yêu cầu" />
        </div>
      )}

      {confirmApprove && (
        <div className="ad-modal-backdrop" role="dialog" aria-modal="true">
          <div className="ad-modal">
            <h2 style={{ margin: '0 0 10px 0', fontSize: '18px', color: '#991b1b' }}>
              Xác nhận Phê duyệt Xóa và Ẩn danh hóa Dữ liệu
            </h2>
            <p style={{ fontSize: '13.5px', color: '#334155', lineHeight: 1.5 }}>
              Yêu cầu <strong>{confirmApprove.requestId}</strong> của tài khoản{' '}
              <strong>{confirmApprove.userEmail}</strong> sẽ thực thi vĩnh viễn các thao tác sau:
            </p>
            <ul style={{ fontSize: '13px', color: '#334155', lineHeight: 1.6 }}>
              <li>Xóa vĩnh viễn toàn bộ tệp CV PDF và bản văn bản đã khử dữ liệu định danh trên hệ thống lưu trữ S3.</li>
              <li>Ẩn danh hóa toàn bộ hồ sơ ứng tuyển trên cơ sở dữ liệu thành người dùng ẩn danh.</li>
              <li>Gỡ khỏi tất cả Kho tài năng và vô hiệu hóa tài khoản đăng nhập.</li>
            </ul>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '18px' }}>
              <button
                type="button"
                className="ad-btn"
                disabled={busyId !== null}
                onClick={() => setConfirmApprove(null)}
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                className="ad-btn ad-btn-danger"
                disabled={busyId !== null}
                onClick={handleApprove}
              >
                {busyId ? 'Đang thực thi...' : 'Xác nhận phê duyệt và Thực thi'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDialogModal
        isOpen={Boolean(rejectTarget)}
        mode="prompt"
        title="Từ chối yêu cầu DSR"
        message={
          rejectTarget
            ? `Nhập lý do từ chối yêu cầu ${rejectTarget.requestId} của tài khoản ${rejectTarget.userEmail}.`
            : ''
        }
        inputLabel="Lý do từ chối"
        defaultValue="Không đủ điều kiện xóa theo quy định lưu trữ."
        confirmLabel="Xác nhận từ chối"
        cancelLabel="Hủy"
        danger
        loading={busyId !== null}
        onConfirm={handleConfirmReject}
        onCancel={() => setRejectTarget(null)}
      />
    </div>
  );
};

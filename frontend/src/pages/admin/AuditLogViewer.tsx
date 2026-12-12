import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import type { AccountAuditItem } from '../../types';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { formatAuditAction, formatRoleLabel } from '../../utils/viLabels';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

export const AuditLogViewer: React.FC = () => {
  const [logs, setLogs] = useState<AccountAuditItem[]>([]);
  const [targetUserId, setTargetUserId] = useState('');
  const [actorId, setActorId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const pagination = useTablePagination(logs, 10, `${targetUserId}|${actorId}`);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setLogs(await api.getAccountAuditLogs({ targetUserId: targetUserId.trim() || undefined, actorId: actorId.trim() || undefined })); }
    catch (err: any) { setError(err?.message || 'Không thể tải nhật ký kiểm toán.'); }
    finally { setLoading(false); }
  }, [targetUserId, actorId]);
  useEffect(() => { void load(); }, [load]);
  return <section className="rbac-page">
    <AdminPageHeader title="Nhật ký kiểm toán" subtitle="Theo dõi thay đổi tài khoản, vai trò, quyền và thành viên doanh nghiệp." breadcrumbs={['Quản trị', 'Quản trị và tuân thủ', 'Nhật ký kiểm toán']} actions={<button className="ad-btn" onClick={() => void load()} disabled={loading}>Làm mới</button>} />
    <div className="ad-card"><div className="rbac-toolbar"><label>Mã tài khoản chịu tác động<input className="ad-input" value={targetUserId} onChange={(event) => setTargetUserId(event.target.value)} /></label><label>Mã người thực hiện<input className="ad-input" value={actorId} onChange={(event) => setActorId(event.target.value)} /></label></div>
      {error && <div className="rbac-error" role="alert">{error}<button className="ad-btn" onClick={() => void load()}>Thử lại</button></div>}
      {loading ? <AdminSkeleton variant="table" rows={7} label="Đang tải nhật ký kiểm toán" /> : logs.length === 0 ? <div className="mon-empty">Chưa có bản ghi phù hợp.</div> : <><div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Thời điểm</th><th>Hoạt động</th><th>Người thực hiện</th><th>Tài khoản liên quan</th><th>Lý do</th></tr></thead><tbody>{pagination.paginatedItems.map((log, index) => <tr key={log.auditId || log.timestamp + index}><td>{log.timestamp ? new Date(log.timestamp).toLocaleString('vi-VN') : '—'}</td><td><StatusBadge tone="neutral">{formatAuditAction(log.action)}</StatusBadge></td><td>{log.actorId}<div className="rbac-meta">{formatRoleLabel(log.actorRole)}</div></td><td>{log.targetUserId}</td><td>{log.reason || '—'}</td></tr>)}</tbody></table></div><TablePagination totalItems={pagination.totalItems} currentPage={pagination.page} pageSize={pagination.pageSize} onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize} itemLabel="bản ghi" /></>}
    </div>
  </section>;
};

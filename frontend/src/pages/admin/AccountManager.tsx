import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type { ManagedAccount, PlatformRole } from '../../types';
import { PLATFORM_ROLE_LABELS } from '../../utils/permissions';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminActionModal } from '../../components/admin/AdminActionModal';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { DetailDrawer } from '../../components/admin/DetailDrawer';
import { StatusBadge } from '../../components/admin/StatusBadge';
import { formatAccountStatus, formatAuditAction, formatRoleLabel } from '../../utils/viLabels';
import { TablePagination, useTablePagination } from '../../components/admin/TablePagination';

const roles: PlatformRole[] = ['super_admin', 'ops_admin', 'moderator', 'recruiter', 'candidate'];
type AccountAction = { kind: 'status' | 'role' | 'logout' | 'password'; account: ManagedAccount };
const initialAdmin = { email: '', fullName: '', platformRole: 'moderator' as PlatformRole, reason: '' };
const isAccountSuspended = (status?: string | null) => status === 'SUSPENDED';

export const AccountManager: React.FC = () => {
  const { hasPermission } = useAuth();
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const filteredAccounts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return accounts.filter((account) => {
      const effectiveStatus = isAccountSuspended(account.accountStatus) ? 'SUSPENDED' : 'ACTIVE';
      const matchesStatus = !status || effectiveStatus === status;
      const matchesQuery = !normalizedQuery || [account.userId, account.email, account.fullName]
        .some((value) => String(value || '').toLowerCase().includes(normalizedQuery));
      return matchesStatus && matchesQuery;
    });
  }, [accounts, query, status]);
  const accountPagination = useTablePagination(filteredAccounts, 10, `${query}|${status}`);
  const [selected, setSelected] = useState<ManagedAccount | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [notice, setNotice] = useState('');
  const [newAdmin, setNewAdmin] = useState(initialAdmin);
  const [createOpen, setCreateOpen] = useState(false);
  const [action, setAction] = useState<AccountAction | null>(null);
  const [reason, setReason] = useState('');
  const [nextRole, setNextRole] = useState<PlatformRole>('moderator');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setAccounts(await api.getAccounts()); }
    catch (err: any) { setError(err?.message || 'Không thể tải danh sách tài khoản.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openAction = (kind: AccountAction['kind'], account: ManagedAccount) => {
    setReason('');
    setNextRole(account.platformRole);
    setAction({ kind, account });
  };

  const commitAction = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!action || reason.trim().length < 4) return;
    const { account } = action;
    setBusy(true); setError(''); setNotice('');
    try {
      if (action.kind === 'status') {
        await api.updateAccountStatus(account.userId, isAccountSuspended(account.accountStatus) ? 'ACTIVE' : 'SUSPENDED', reason.trim());
        setNotice('Đã cập nhật trạng thái tài khoản.');
      } else if (action.kind === 'role') {
        await api.updateAccountRole(account.userId, nextRole, reason.trim());
        setNotice('Đã cập nhật vai trò tài khoản.');
      } else if (action.kind === 'logout') {
        await api.forceLogoutAccount(account.userId, reason.trim());
        setNotice('Đã đăng xuất tài khoản trên mọi thiết bị.');
      } else {
        await api.requestAccountPasswordReset(account.userId, reason.trim());
        setNotice('Đã gửi yêu cầu đặt lại mật khẩu qua Cognito.');
      }
      setAction(null);
      setReason('');
      await load();
    } catch (err: any) { setError(err?.message || 'Thao tác không thành công.'); }
    finally { setBusy(false); }
  };

  const openDetail = async (account: ManagedAccount) => {
    setSelected(account); setDetail(null);
    try { setDetail(await api.getAccount(account.userId)); }
    catch (err: any) { setError(err?.message || 'Không thể tải thông tin tài khoản.'); }
  };

  const submitAdmin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await api.createAdminAccount(newAdmin);
      setNewAdmin(initialAdmin);
      setCreateOpen(false);
      setNotice('Đã tạo tài khoản quản trị. Hệ thống không gửi email trong luồng này; tài khoản cần được cấp thông tin đăng nhập qua quy trình vận hành an toàn.');
      await load();
    } catch (err: any) { setError(err?.message || 'Không thể tạo tài khoản quản trị.'); }
    finally { setBusy(false); }
  };

  const actionTitle = action?.kind === 'status' ? (isAccountSuspended(action.account.accountStatus) ? 'Mở khóa tài khoản' : 'Khóa tài khoản')
    : action?.kind === 'role' ? 'Thay đổi vai trò' : action?.kind === 'logout' ? 'Đăng xuất tài khoản' : 'Yêu cầu đặt lại mật khẩu';
  const actionDescription = action ? `${action.account.fullName || action.account.email} · ${action.account.email}` : '';
  const actionLabel = action?.kind === 'status' ? (isAccountSuspended(action.account.accountStatus) ? 'Mở khóa tài khoản' : 'Khóa tài khoản')
    : action?.kind === 'role' ? 'Lưu vai trò' : action?.kind === 'logout' ? 'Đăng xuất tài khoản' : 'Gửi yêu cầu';

  return <section className="rbac-page">
    <AdminPageHeader title="Quản lý tài khoản" subtitle="Tra cứu hồ sơ, trạng thái và vai trò nền tảng." breadcrumbs={['Quản trị', 'Quản trị và tuân thủ', 'Tài khoản quản trị']} actions={<>
      <button type="button" className="ad-btn" onClick={() => void load()} disabled={loading}>Làm mới</button>
      {hasPermission('accounts:create_admin') && <button type="button" className="ad-btn ad-btn-primary" onClick={() => { setError(''); setCreateOpen(true); }}>Tạo tài khoản quản trị</button>}
    </>} />
    {notice && <p className="rbac-notice" role="status">{notice}</p>}
    {error && <div className="rbac-error" role="alert"><span>{error}</span><button className="ad-btn" onClick={() => void load()}>Thử lại</button></div>}

    <div className="ad-card">
      <div className="rbac-toolbar"><label>Tìm kiếm<input className="ad-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Email, họ tên hoặc mã tài khoản" /></label><label>Trạng thái<select className="ad-input" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Tất cả</option><option value="ACTIVE">Đang hoạt động</option><option value="SUSPENDED">Đã khóa</option></select></label><span>{loading ? 'Đang tải...' : `${filteredAccounts.length} tài khoản`}</span></div>
      {loading ? <AdminSkeleton variant="table" rows={6} label="Đang tải danh sách tài khoản" /> : filteredAccounts.length === 0 ? <div className="mon-empty">Chưa có tài khoản phù hợp với bộ lọc.</div> : <><div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Tài khoản</th><th>Vai trò nền tảng</th><th>Trạng thái</th><th>Ngày tạo</th><th className="rbac-actions-col">Thao tác</th></tr></thead><tbody>{accountPagination.paginatedItems.map((account) => <tr key={account.userId}>
        <td><button className="rbac-text-button" onClick={() => void openDetail(account)}>{account.fullName || account.email}</button><div className="rbac-meta">{account.email}</div><code>{account.userId}</code></td>
        <td>{PLATFORM_ROLE_LABELS[account.platformRole] || formatRoleLabel(account.platformRole || account.role)}</td>
        <td><StatusBadge tone={isAccountSuspended(account.accountStatus) ? 'bad' : 'good'}>{formatAccountStatus(account.accountStatus)}</StatusBadge></td>
        <td>{account.createdAt ? new Date(account.createdAt).toLocaleDateString('vi-VN') : '—'}</td>
        <td className="rbac-actions-col"><div className="rbac-actions">
          {hasPermission('accounts:update_status') && <button className="ad-btn" onClick={() => openAction('status', account)}>{isAccountSuspended(account.accountStatus) ? 'Mở khóa' : 'Khóa'}</button>}
          {hasPermission('accounts:assign_role') && <button className="ad-btn" onClick={() => openAction('role', account)}>Đổi vai trò</button>}
          {hasPermission('accounts:force_logout') && <button className="ad-btn" onClick={() => openAction('logout', account)}>Đăng xuất</button>}
          {hasPermission('accounts:reset_password') && <button className="ad-btn" onClick={() => openAction('password', account)}>Đặt lại mật khẩu</button>}
        </div></td>
      </tr>)}</tbody></table></div><TablePagination totalItems={accountPagination.totalItems} currentPage={accountPagination.page} pageSize={accountPagination.pageSize} onPageChange={accountPagination.setPage} onPageSizeChange={accountPagination.setPageSize} itemLabel="tài khoản" /></>}
    </div>

    <AdminActionModal open={createOpen} title="Tạo tài khoản quản trị" description="Cấp vai trò tối thiểu cần thiết và ghi rõ lý do tạo tài khoản." confirmLabel="Tạo tài khoản" busy={busy} disabled={newAdmin.reason.trim().length < 4} onCancel={() => setCreateOpen(false)} onConfirm={submitAdmin}>
      <label>Email<input type="email" required value={newAdmin.email} onChange={(event) => setNewAdmin({ ...newAdmin, email: event.target.value })} /></label>
      <label>Họ và tên<input required value={newAdmin.fullName} onChange={(event) => setNewAdmin({ ...newAdmin, fullName: event.target.value })} /></label>
      <label>Vai trò<select value={newAdmin.platformRole} onChange={(event) => setNewAdmin({ ...newAdmin, platformRole: event.target.value as PlatformRole })}>{roles.filter((role) => ['super_admin', 'ops_admin', 'moderator'].includes(role)).map((role) => <option key={role} value={role}>{PLATFORM_ROLE_LABELS[role]}</option>)}</select></label>
      <label>Lý do<textarea required minLength={4} value={newAdmin.reason} onChange={(event) => setNewAdmin({ ...newAdmin, reason: event.target.value })} /></label>
    </AdminActionModal>

    <AdminActionModal open={Boolean(action)} title={actionTitle || ''} description={actionDescription} confirmLabel={actionLabel || 'Xác nhận'} busy={busy} disabled={reason.trim().length < 4 || (action?.kind === 'role' && nextRole === action.account.platformRole)} onCancel={() => { setAction(null); setReason(''); }} onConfirm={commitAction}>
      {action?.kind === 'role' && <label>Vai trò mới<select value={nextRole} onChange={(event) => setNextRole(event.target.value as PlatformRole)}>{roles.map((role) => <option key={role} value={role}>{PLATFORM_ROLE_LABELS[role] || role}</option>)}</select></label>}
      <label>Lý do<textarea required minLength={4} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Nhập lý do để lưu vào nhật ký kiểm toán" /></label>
    </AdminActionModal>

    <DetailDrawer open={Boolean(selected)} title="Thông tin tài khoản" description={selected?.email} onClose={() => { setSelected(null); setDetail(null); }}>
      {!detail ? <AdminSkeleton variant="table" rows={3} label="Đang tải thông tin tài khoản" /> : <>
        <dl className="mon-detail-list"><div><dt>Họ và tên</dt><dd>{detail.fullName || '—'}</dd></div><div><dt>Email</dt><dd>{detail.email || '—'}</dd></div><div><dt>Vai trò</dt><dd>{PLATFORM_ROLE_LABELS[detail.platformRole as PlatformRole] || formatRoleLabel(detail.platformRole)}</dd></div><div><dt>Trạng thái</dt><dd><StatusBadge tone={isAccountSuspended(detail.accountStatus || selected?.accountStatus) ? 'bad' : 'good'}>{formatAccountStatus(detail.accountStatus || selected?.accountStatus)}</StatusBadge></dd></div><div><dt>Đơn vị</dt><dd>{detail.companyId || '—'}</dd></div></dl>
        <h3 className="ad-detail-section-title">Nhật ký gần đây</h3>
        {detail.auditLogs?.length ? <ul className="ad-detail-audit-list">{detail.auditLogs.map((log: any, index: number) => <li key={log.auditId || log.SK || index}>{formatAuditAction(log.action)} · {log.reason || 'Không có lý do'}</li>)}</ul> : <div className="mon-empty">Chưa có nhật ký tài khoản.</div>}
      </>}
    </DetailDrawer>
  </section>;
};

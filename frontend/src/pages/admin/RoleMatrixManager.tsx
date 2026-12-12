import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../services/api';
import type { Permission, RoleMatrixData } from '../../types';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { AdminSkeleton } from '../../components/admin/AdminSkeleton';
import { StatusBadge } from '../../components/admin/StatusBadge';

const DISPLAY_ROLES = [
  { key: 'candidate', roleCode: 'candidate', label: 'Ứng viên' },
  { key: 'recruiter', roleCode: 'company_owner', label: 'Người tuyển dụng' },
  { key: 'admin', roleCode: 'super_admin', label: 'Quản trị viên' }
] as const;
const sortPermissions = (items: Permission[]) => [...items].sort();
const equalPermissions = (left: Permission[], right: Permission[]) => JSON.stringify(sortPermissions(left)) === JSON.stringify(sortPermissions(right));
type ScopeFilter = '' | 'PLATFORM' | 'COMPANY';

export const RoleMatrixManager: React.FC = () => {
  const [matrix, setMatrix] = useState<RoleMatrixData | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Permission[]>>({});
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setMatrix(await api.getRoleMatrix()); }
    catch (err: any) { setError(err?.message || 'Không thể tải ma trận vai trò.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const baselineByRole = useMemo(() => Object.fromEntries(DISPLAY_ROLES.map(({ roleCode }) => [
    roleCode,
    matrix?.overrides[roleCode] || matrix?.defaults[roleCode] || []
  ])) as Record<string, Permission[]>, [matrix]);
  useEffect(() => { setDrafts(baselineByRole); setReason(''); }, [baselineByRole]);

  const dirtyRoles = useMemo(() => DISPLAY_ROLES
    .map(({ roleCode }) => roleCode)
    .filter((code) => !equalPermissions(drafts[code] || [], baselineByRole[code] || [])), [drafts, baselineByRole]);
  const changedCount = useMemo(() => dirtyRoles.reduce((total, code) => {
    const baseline = baselineByRole[code] || [];
    const current = drafts[code] || [];
    const baselineSet = new Set(baseline);
    const currentSet = new Set(current);
    return total + baseline.filter((item) => !currentSet.has(item)).length + current.filter((item) => !baselineSet.has(item)).length;
  }, 0), [dirtyRoles, drafts, baselineByRole]);
  const filteredCatalog = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return (matrix?.catalog || []).filter((item) => {
      const matchesScope = !scopeFilter || item.scope === scopeFilter;
      const matchesSearch = !normalizedSearch || [item.label, item.code, item.category]
        .some((value) => value.toLowerCase().includes(normalizedSearch));
      return matchesScope && matchesSearch;
    });
  }, [matrix, search, scopeFilter]);
  const categories = useMemo(() => Array.from(new Set(filteredCatalog.map((item) => item.category))), [filteredCatalog]);

  const toggle = (roleCode: string, permission: Permission) => setDrafts((current) => {
    const rolePermissions = current[roleCode] || baselineByRole[roleCode] || [];
    return {
      ...current,
      [roleCode]: rolePermissions.includes(permission)
        ? rolePermissions.filter((item) => item !== permission)
        : [...rolePermissions, permission]
    };
  });

  const resetDrafts = () => {
    setDrafts(baselineByRole);
    setReason('');
  };

  const save = async () => {
    if (!dirtyRoles.length || !reason.trim()) return;
    setSaving(true); setError(''); setNotice('');
    const rolesToSave = [...dirtyRoles];
    const saveReason = reason.trim();
    try {
      for (const code of rolesToSave) {
        await api.updateRolePermissions(code, drafts[code] || [], saveReason);
      }
      const savedRoleNames = rolesToSave.map((code) => DISPLAY_ROLES.find((role) => role.roleCode === code)?.label || code);
      setNotice(`Đã lưu ma trận quyền cho ${savedRoleNames.join(', ')}.`);
      setReason('');
      await load();
    } catch (err: any) { setError(err?.message || 'Không thể lưu ma trận quyền.'); }
    finally { setSaving(false); }
  };

  return <section className="rbac-page">
    <AdminPageHeader title="Ma trận vai trò" subtitle="Quyền hiệu lực được áp dụng ở backend; mọi thay đổi được ghi vào nhật ký kiểm toán." breadcrumbs={['Quản trị', 'Quản trị và tuân thủ', 'Ma trận vai trò']} actions={<button className="ad-btn" type="button" onClick={() => void load()} disabled={loading}>Làm mới</button>} />
    {notice && <p className="rbac-notice" role="status">{notice}</p>}
    {error && <div className="rbac-error" role="alert"><span>{error}</span><button className="ad-btn" type="button" onClick={() => void load()}>Thử lại</button></div>}
    <div className="ad-card">
      {loading ? <AdminSkeleton variant="table" rows={7} label="Đang tải ma trận quyền" /> : !matrix ? <div className="mon-empty">Không có dữ liệu ma trận vai trò.</div> : <>
        <div className="rbac-toolbar">
          <label>Tìm quyền<input className="ad-input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tên quyền, mã hoặc nhóm" /></label>
          <label>Phạm vi<select className="ad-input" value={scopeFilter} onChange={(event) => setScopeFilter(event.target.value as ScopeFilter)}><option value="">Tất cả</option><option value="PLATFORM">Nền tảng</option><option value="COMPANY">Doanh nghiệp</option></select></label>
          <span><StatusBadge tone={dirtyRoles.length ? 'warn' : 'neutral'}>{dirtyRoles.length ? `${changedCount} thay đổi chưa lưu` : 'Đã đồng bộ'}</StatusBadge></span>
        </div>
        <div className="ad-table-wrap rbac-matrix-wrap">
          <table className="ad-table rbac-matrix-table">
            <thead><tr>
              <th scope="col">Quyền hạn</th>
              {DISPLAY_ROLES.map((role) => {
                const roleCode = role.roleCode;
                const rolePermissions = drafts[roleCode] || [];
                return <th scope="col" key={role.key} className={`rbac-matrix-role-col ${dirtyRoles.includes(roleCode) ? 'is-dirty' : ''}`}>
                  {role.label}
                  <span className="rbac-matrix-role-meta">{`${rolePermissions.length} quyền · ${matrix.overrides[roleCode] ? 'Tùy chỉnh' : 'Mặc định'}`}</span>
                </th>;
              })}
            </tr></thead>
            <tbody>{categories.map((category) => <React.Fragment key={category}>
              <tr className="rbac-matrix-category"><th scope="rowgroup" colSpan={DISPLAY_ROLES.length + 1}>{category}</th></tr>
              {filteredCatalog.filter((item) => item.category === category).map((item) => <tr key={item.code}>
                <td className="rbac-matrix-perm-col"><strong>{item.label}</strong><small>{item.code} · {item.scope === 'PLATFORM' ? 'Nền tảng' : 'Doanh nghiệp'}</small></td>
                {DISPLAY_ROLES.map((role) => {
                  const checked = (drafts[role.roleCode] || []).includes(item.code);
                  const wasChecked = (baselineByRole[role.roleCode] || []).includes(item.code);
                  return <td key={role.key} className={`rbac-matrix-cell ${checked !== wasChecked ? 'is-changed' : ''}`}>
                    <input type="checkbox" checked={checked} onChange={() => toggle(role.roleCode, item.code)} aria-label={`${item.label} - ${role.label}`} />
                  </td>;
                })}
              </tr>)}
            </React.Fragment>)}</tbody>
          </table>
        </div>
      </>}
      {dirtyRoles.length > 0 && <div className="ad-sticky-save-bar">
        <div><strong>{changedCount} quyền thay đổi ({dirtyRoles.length} vai trò)</strong><span className="rbac-meta">Nhập lý do để lưu vào nhật ký kiểm toán.</span></div>
        <label className="ad-sticky-reason">Lý do thay đổi<input className="ad-input" value={reason} onChange={(event) => setReason(event.target.value)} required /></label>
        <button type="button" className="ad-btn" onClick={resetDrafts} disabled={saving}>Hoàn tác</button>
        <button type="button" className="ad-btn ad-btn-primary" disabled={saving || !reason.trim()} onClick={() => void save()}>{saving ? 'Đang lưu' : 'Lưu ma trận quyền'}</button>
      </div>}
    </div>
  </section>;
};

import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type { CompanyInvitation, CompanyMember, CompanyRole } from '../../types';
import { COMPANY_ROLE_LABELS } from '../../utils/permissions';

const roles: CompanyRole[] = ['hiring_manager', 'recruiter_member', 'interviewer'];

export const CompanyTeamManager: React.FC = () => {
  const { user, hasPermission, refreshPermissions } = useAuth();
  const companyId = user?.companyId || '';
  const [members, setMembers] = useState<CompanyMember[]>([]);
  const [invitations, setInvitations] = useState<CompanyInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [invite, setInvite] = useState({ email: '', companyRole: 'recruiter_member' as CompanyRole, reason: '' });
  const [inviteId, setInviteId] = useState('');
  const [acceptInviteId, setAcceptInviteId] = useState('');
  const [accepting, setAccepting] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) { setLoading(false); return; }
    setLoading(true); setError('');
    try {
      const [memberData, invitationData] = await Promise.all([api.getCompanyMembers(companyId), api.getCompanyInvitations(companyId)]);
      setMembers(memberData); setInvitations(invitationData);
    } catch (err: any) { setError(err?.message || 'Không thể tải đội ngũ doanh nghiệp.'); }
    finally { setLoading(false); }
  }, [companyId]);
  useEffect(() => { void load(); }, [load]);
  const reason = (verb: string) => window.prompt(`Nhập lý do ${verb}:`)?.trim() || '';

  const submitInvite = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); setNotice('');
    try {
      const created = await api.inviteCompanyMember(companyId, invite);
      setInviteId(created.inviteId);
      setInvite({ email: '', companyRole: 'recruiter_member', reason: '' });
      setNotice('Đã tạo lời mời có hiệu lực 7 ngày. Hệ thống chưa gửi email; hãy chia sẻ mã lời mời qua kênh nội bộ an toàn.');
      await load();
    } catch (err: any) { setError(err?.message || 'Không thể tạo lời mời.'); }
  };

  const copyInviteId = async () => {
    try { await navigator.clipboard.writeText(inviteId); setNotice('Đã sao chép mã lời mời.'); }
    catch { setNotice(`Mã lời mời: ${inviteId}`); }
  };

  if (!companyId) return <section className="rbac-page"><header className="rbac-heading"><div><h1>Đội ngũ doanh nghiệp</h1><p>Tài khoản hiện chưa liên kết với doanh nghiệp.</p></div></header>
    {notice && <p className="rbac-notice" role="status">{notice}</p>}{error && <div className="rbac-error" role="alert">{error}</div>}
    <form className="ad-card rbac-create" onSubmit={async (event) => { event.preventDefault(); setAccepting(true); setError(''); setNotice(''); try { await api.acceptCompanyInvitation(acceptInviteId.trim()); await refreshPermissions(); setNotice('Đã chấp nhận lời mời. Đang tải thông tin doanh nghiệp.'); setAcceptInviteId(''); } catch (err: any) { setError(err?.message || 'Không thể chấp nhận lời mời.'); } finally { setAccepting(false); } }}>
      <h2>Chấp nhận lời mời doanh nghiệp</h2><p>Nhập mã lời mời do chủ sở hữu doanh nghiệp chia sẻ. Mã có hiệu lực trong 7 ngày.</p>
      <label>Mã lời mời<input className="ad-input" required value={acceptInviteId} onChange={(event) => setAcceptInviteId(event.target.value)} /></label>
      <button className="ad-btn ad-btn-primary" type="submit" disabled={accepting}>{accepting ? 'Đang xử lý...' : 'Chấp nhận lời mời'}</button>
    </form></section>;
  return <section className="rbac-page">
    <header className="rbac-heading"><div><h1>Đội ngũ doanh nghiệp</h1><p>Thành viên và lời mời thuộc doanh nghiệp {user?.companyName || companyId}.</p></div><button className="ad-btn" onClick={() => void load()} disabled={loading}>Làm mới</button></header>
    {notice && <p className="rbac-notice" role="status">{notice}</p>}{error && <div className="rbac-error" role="alert">{error}<button className="ad-btn" onClick={() => void load()}>Thử lại</button></div>}
    {hasPermission('company_members:manage') && <form className="ad-card rbac-create" onSubmit={submitInvite}><h2>Mời thành viên</h2><div className="rbac-form-grid"><label>Email<input className="ad-input" type="email" required value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} /></label><label>Vai trò<select className="ad-input" value={invite.companyRole} onChange={(event) => setInvite({ ...invite, companyRole: event.target.value as CompanyRole })}>{roles.map((role) => <option key={role} value={role}>{COMPANY_ROLE_LABELS[role]}</option>)}</select></label><label>Lý do<input className="ad-input" required minLength={4} value={invite.reason} onChange={(event) => setInvite({ ...invite, reason: event.target.value })} /></label></div><button className="ad-btn ad-btn-primary" type="submit">Tạo lời mời</button>{inviteId && <button className="ad-btn" type="button" onClick={() => void copyInviteId()}>Sao chép mã lời mời</button>}</form>}
    <div className="ad-card"><h2>Thành viên ({members.length})</h2>{loading ? <p>Đang tải danh sách thành viên...</p> : members.length === 0 ? <p>Chưa có thành viên trong doanh nghiệp.</p> : <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Thành viên</th><th>Vai trò</th><th>Tham gia</th><th>Thao tác</th></tr></thead><tbody>{members.map((member) => <tr key={member.userId}><td>{member.fullName || member.email}<div className="rbac-meta">{member.email}</div></td><td>{COMPANY_ROLE_LABELS[member.companyRole] || member.companyRole}</td><td>{member.joinedAt ? new Date(member.joinedAt).toLocaleDateString('vi-VN') : '—'}</td><td className="rbac-actions">{hasPermission('company_members:manage') && member.companyRole !== 'company_owner' && <><button className="ad-btn" onClick={() => { const nextRole = window.prompt('Nhập vai trò: hiring_manager, recruiter_member hoặc interviewer', member.companyRole); const why = nextRole ? reason('thay đổi vai trò thành viên') : ''; if (nextRole && why) void api.updateCompanyMemberRole(companyId, member.userId, nextRole, why).then(() => { setNotice('Đã cập nhật vai trò thành viên.'); void load(); }).catch((err: any) => setError(err?.message || 'Không thể cập nhật vai trò.')); }}>Đổi vai trò</button><button className="ad-btn" onClick={() => { const why = reason('xóa thành viên'); if (why) void api.removeCompanyMember(companyId, member.userId, why).then(() => { setNotice('Đã xóa thành viên khỏi doanh nghiệp.'); void load(); }).catch((err: any) => setError(err?.message || 'Không thể xóa thành viên.')); }}>Xóa</button></>}</td></tr>)}</tbody></table></div>}</div>
    <div className="ad-card"><h2>Lời mời đang chờ ({invitations.length})</h2>{loading ? <p>Đang tải lời mời...</p> : invitations.length === 0 ? <p>Không có lời mời đang chờ.</p> : <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Email</th><th>Vai trò</th><th>Hết hạn</th><th>Mã lời mời</th></tr></thead><tbody>{invitations.map((item) => <tr key={item.inviteId}><td>{item.email}</td><td>{COMPANY_ROLE_LABELS[item.companyRole] || item.companyRole}</td><td>{new Date(item.expiresAt).toLocaleDateString('vi-VN')}</td><td><code>{item.inviteId}</code></td></tr>)}</tbody></table></div>}</div>
  </section>;
};

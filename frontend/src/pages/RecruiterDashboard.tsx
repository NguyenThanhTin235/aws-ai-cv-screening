import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../styles/rbac.css';
import { api } from '../services/api';
import {
  formatJobStatus,
  formatModerationStatus,
  formatJobLevel,
  formatWorkplaceType
} from '../utils/viLabels';
import '../styles/recruiter-review.css';

const NotificationCenterPanel = React.lazy(() =>
  import('../components/common/NotificationCenterPanel').then((m) => ({ default: m.NotificationCenterPanel }))
);
const CompanyTeamManager = React.lazy(() =>
  import('./recruiter/CompanyTeamManager').then((m) => ({ default: m.CompanyTeamManager }))
);
const CandidateLeaderboard = React.lazy(() =>
  import('./recruiter/CandidateLeaderboard').then((m) => ({ default: m.CandidateLeaderboard }))
);
const SideBySideReview = React.lazy(() =>
  import('./recruiter/SideBySideReview').then((m) => ({ default: m.SideBySideReview }))
);
const TalentPoolAnalytics = React.lazy(() =>
  import('./recruiter/TalentPoolAnalytics').then((m) => ({ default: m.TalentPoolAnalytics }))
);

interface CompanyJobSummary {
  id: string;
  jobId?: string;
  title: string;
  companyName?: string;
  location?: { city?: string } | string;
  salary?: { salaryText?: string } | string;
  experience?: { experienceText?: string } | string;
  level?: string;
  workplaceType?: string;
  skills?: string[];
  description?: string;
  requirements?: string[];
  benefits?: string[];
  rubricWeights?: {
    skills: number;
    experience: number;
    education: number;
    culture: number;
  };
  status?: string;
  moderationStatus?: string;
  moderationReason?: string;
  createdAt?: string;
}

interface JobFormState {
  editingId: string | null;
  title: string;
  level: string;
  workplaceType: string;
  location: string;
  salary: string;
  experience: string;
  skillsText: string;
  description: string;
  requirementsText: string;
  benefitsText: string;
  rubricSkills: number;
  rubricExperience: number;
  rubricEducation: number;
  rubricCulture: number;
}

const DEFAULT_FORM: JobFormState = {
  editingId: null,
  title: '',
  level: 'SENIOR',
  workplaceType: 'HYBRID',
  location: 'TP. Hồ Chí Minh',
  salary: '25 - 45 triệu / tháng',
  experience: '3+ năm kinh nghiệm',
  skillsText: 'AWS, TypeScript, Node.js, DynamoDB',
  description: '',
  requirementsText: '',
  benefitsText: '',
  rubricSkills: 40,
  rubricExperience: 30,
  rubricEducation: 15,
  rubricCulture: 15
};

const RecruiterOverview: React.FC = () => {
  const { user, ensureCompanyAssociation } = useAuth();
  const [companyNameForSetup, setCompanyNameForSetup] = useState(user?.companyName || '');
  const [searchParams, setSearchParams] = useSearchParams();
  const [jobs, setJobs] = useState<CompanyJobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteJob, setConfirmDeleteJob] = useState<CompanyJobSummary | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [savingJob, setSavingJob] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<JobFormState>(DEFAULT_FORM);

  useEffect(() => {
    if (!companyNameForSetup && user?.companyName) {
      setCompanyNameForSetup(user.companyName);
    }
  }, [companyNameForSetup, user?.companyName]);

  useEffect(() => {
    if (searchParams.get('create') === '1') {
      setForm(DEFAULT_FORM);
      setFormError(null);
      setIsModalOpen(true);
      searchParams.delete('create');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const loadJobs = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      // Strictly fetch ONLY jobs created by the logged-in recruiter
      const list = await api.getMyJobs();
      setJobs(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách tin tuyển dụng của bạn.');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openEditModal = (job: CompanyJobSummary) => {
    const jid = job.jobId || job.id;
    const city = typeof job.location === 'string' ? job.location : job.location?.city || '';
    const sal = typeof job.salary === 'string' ? job.salary : job.salary?.salaryText || '';
    const exp = typeof job.experience === 'string' ? job.experience : job.experience?.experienceText || '';
    const rw = job.rubricWeights || { skills: 40, experience: 30, education: 15, culture: 15 };

    setForm({
      editingId: jid,
      title: job.title || '',
      level: job.level || 'SENIOR',
      workplaceType: job.workplaceType || 'HYBRID',
      location: city,
      salary: sal,
      experience: exp,
      skillsText: Array.isArray(job.skills) ? job.skills.join(', ') : '',
      description: job.description || '',
      requirementsText: Array.isArray(job.requirements) ? job.requirements.join('\n') : '',
      benefitsText: Array.isArray(job.benefits) ? job.benefits.join('\n') : '',
      rubricSkills: rw.skills ?? 40,
      rubricExperience: rw.experience ?? 30,
      rubricEducation: rw.education ?? 15,
      rubricCulture: rw.culture ?? 15
    });
    setFormError(null);
    setIsModalOpen(true);
  };

  const rubricTotal =
    form.rubricSkills + form.rubricExperience + form.rubricEducation + form.rubricCulture;

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rubricTotal !== 100) {
      setFormError(`Tổng trọng số Rubric phải bằng 100 điểm (hiện tại: ${rubricTotal}).`);
      return;
    }

    setSavingJob(true);
    setFormError(null);
    setNotice(null);

    try {
      const companyProfile = user?.companyId
        ? user
        : await ensureCompanyAssociation(companyNameForSetup || user?.companyName || '');
      if (!companyProfile.companyId) {
        throw new Error('Tài khoản nhà tuyển dụng chưa được liên kết với doanh nghiệp.');
      }

      const payload = {
        title: form.title.trim(),
        companyId: companyProfile.companyId,
        companyName: companyProfile.companyName || 'Doanh nghiệp đối tác',
        level: form.level,
        workplaceType: form.workplaceType,
        location: form.location.trim(),
        salary: form.salary.trim(),
        experience: form.experience.trim(),
        skills: form.skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        description: form.description.trim(),
        requirements: form.requirementsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        benefits: form.benefitsText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        rubricWeights: {
          skills: form.rubricSkills,
          experience: form.rubricExperience,
          education: form.rubricEducation,
          culture: form.rubricCulture
        }
      };

      if (form.editingId) {
        await api.updateJob(form.editingId, payload);
        setNotice(`Đã cập nhật tin tuyển dụng: ${payload.title}. Tin đã chuyển sang trạng thái Chờ duyệt để quản trị viên xét duyệt lại.`);
      } else {
        await api.createJob(payload);
        setNotice(`Đã đăng tin tuyển dụng mới: ${payload.title}. Tin đang chờ quản trị viên phê duyệt.`);
      }
      setIsModalOpen(false);
      await loadJobs(true);
    } catch (err: any) {
      setFormError(err?.message || 'Không thể lưu tin tuyển dụng.');
    } finally {
      setSavingJob(false);
    }
  };

  const handleToggleStatus = async (job: CompanyJobSummary) => {
    const jid = job.jobId || job.id;
    const nextStatus = job.status === 'CLOSED' ? 'OPEN' : 'CLOSED';
    setTogglingId(jid);
    setNotice(null);
    setError(null);
    try {
      await api.updateJobStatus(jid, nextStatus);
      setNotice(`Đã chuyển trạng thái tin "${job.title}" sang ${formatJobStatus(nextStatus)}.`);
      await loadJobs(true);
    } catch (err: any) {
      setError(err?.message || 'Không thể cập nhật trạng thái tin tuyển dụng.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteJob = async () => {
    if (!confirmDeleteJob) return;
    const jid = confirmDeleteJob.jobId || confirmDeleteJob.id;
    setDeletingId(jid);
    setNotice(null);
    setError(null);
    try {
      await api.deleteJob(jid);
      setNotice(`Đã xóa tin tuyển dụng "${confirmDeleteJob.title}".`);
      setConfirmDeleteJob(null);
      await loadJobs(true);
    } catch (err: any) {
      setError(err?.message || 'Không thể xóa tin tuyển dụng.');
      setConfirmDeleteJob(null);
    } finally {
      setDeletingId(null);
    }
  };

  const openCount = useMemo(() => jobs.filter((j) => (j.status || 'OPEN') === 'OPEN').length, [jobs]);
  const closedCount = useMemo(() => jobs.filter((j) => j.status === 'CLOSED').length, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return jobs.filter((j) => {
      const st = j.status || 'OPEN';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (!q) return true;
      const city = typeof j.location === 'string' ? j.location : j.location?.city || '';
      return j.title?.toLowerCase().includes(q) || city.toLowerCase().includes(q);
    });
  }, [jobs, statusFilter, searchTerm]);

  return (
    <div style={{ padding: 0 }}>
      <div className="rc-kpi-grid">
        <div className="rc-kpi-card">
          <div className="rc-kpi-label">Tổng tin của tôi</div>
          <div className="rc-kpi-value">{jobs.length}</div>
        </div>
        <div className="rc-kpi-card">
          <div className="rc-kpi-label">Đang mở tuyển</div>
          <div className="rc-kpi-value" style={{ color: 'var(--color-primary)' }}>{openCount}</div>
        </div>
        <div className="rc-kpi-card">
          <div className="rc-kpi-label">Đã đóng</div>
          <div className="rc-kpi-value" style={{ color: '#64748b' }}>{closedCount}</div>
        </div>
      </div>

      <div className="rc-toolbar">
        <div className="rc-filter-tabs" role="tablist" aria-label="Lọc trạng thái tin tuyển dụng">
          <button
            type="button"
            className={`rc-filter-tab ${statusFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setStatusFilter('ALL')}
          >
            Tất cả ({jobs.length})
          </button>
          <button
            type="button"
            className={`rc-filter-tab ${statusFilter === 'OPEN' ? 'active' : ''}`}
            onClick={() => setStatusFilter('OPEN')}
          >
            Đang mở ({openCount})
          </button>
          <button
            type="button"
            className={`rc-filter-tab ${statusFilter === 'CLOSED' ? 'active' : ''}`}
            onClick={() => setStatusFilter('CLOSED')}
          >
            Đã đóng ({closedCount})
          </button>
        </div>

        <div style={{ minWidth: 0, flex: '1 1 240px' }}>
          <input
            type="search"
            className="rc-input"
            placeholder="Tìm theo vị trí hoặc địa điểm..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {notice && (
        <div className="rc-card" style={{ marginBottom: '16px', borderColor: 'var(--positive)', color: 'var(--positive)' }}>
          {notice}
        </div>
      )}

      {loading && <div className="rc-state-box">Đang tải danh sách tin tuyển dụng...</div>}

      {!loading && error && (
        <div className="rc-state-box error">
          <p>{error}</p>
          <button type="button" className="rc-btn" onClick={() => loadJobs(false)}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && filteredJobs.length === 0 && (
        <div className="rc-state-box">
          {jobs.length === 0
            ? 'Bạn chưa đăng tin tuyển dụng nào. Hãy bấm "Đăng tin tuyển dụng mới" để bắt đầu.'
            : 'Không có tin tuyển dụng nào khớp với bộ lọc hiện tại.'}
        </div>
      )}

      {!loading && !error && filteredJobs.length > 0 && (
        <div className="rc2-job-grid">
          {filteredJobs.map((job) => {
            const jid = job.jobId || job.id;
            const city =
              typeof job.location === 'string'
                ? job.location
                : job.location?.city || 'Toàn quốc';
            const sal =
              typeof job.salary === 'string'
                ? job.salary
                : job.salary?.salaryText || 'Thỏa thuận';
            const rw = job.rubricWeights || { skills: 40, experience: 30, education: 15, culture: 15 };
            const skills = Array.isArray(job.skills) ? job.skills.slice(0, 4) : [];

            return (
              <article key={jid} className="rc2-job-card">
                <div className="rc2-job-card-top">
                  <div>
                    <h2 className="rc2-job-title">{job.title}</h2>
                    <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '3px' }}>
                      {job.companyName || user?.companyName || 'Doanh nghiệp tuyển dụng'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    <span className={`rc-pill ${job.status === 'OPEN' ? 'rc-pill-positive' : ''}`}>
                      {formatJobStatus(job.status)}
                    </span>
                    <span
                      className={`rc-pill ${
                        (job.moderationStatus || 'APPROVED') === 'APPROVED'
                          ? 'rc-pill-positive'
                          : job.moderationStatus === 'SUSPENDED'
                          ? 'rc-pill-danger'
                          : ''
                      }`}
                      style={
                        job.moderationStatus === 'PENDING'
                          ? { backgroundColor: '#fffbeb', color: '#92400e', border: '1px solid #fde68a' }
                          : undefined
                      }
                    >
                      {formatModerationStatus(job.moderationStatus || 'APPROVED')}
                    </span>
                  </div>
                </div>

                {job.moderationStatus === 'PENDING' && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      color: '#92400e',
                      fontSize: '12.5px',
                      fontWeight: 500
                    }}
                  >
                    Tin tuyển dụng đang chờ quản trị viên phê duyệt trước khi hiển thị công khai.
                  </div>
                )}

                {job.moderationStatus === 'SUSPENDED' && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#991b1b',
                      fontSize: '12.5px',
                      lineHeight: 1.5
                    }}
                  >
                    <strong>Tin đang bị quản trị viên tạm khóa.</strong>{' '}
                    Lý do: {job.moderationReason || 'Cần rà soát lại nội dung tin tuyển dụng.'} Vui lòng nhấn Chỉnh sửa để cập nhật và gửi duyệt lại.
                  </div>
                )}

                <div className="rc2-job-meta">
                  <span className="rc2-meta-chip">{city}</span>
                  <span className="rc2-meta-chip">{formatJobLevel(job.level)}</span>
                  <span className="rc2-meta-chip">{formatWorkplaceType(job.workplaceType)}</span>
                  <span className="rc2-meta-chip">{sal}</span>
                </div>

                {skills.length > 0 && (
                  <div className="rc2-skill-row">
                    {skills.map((skill) => (
                      <span key={skill} className="rc2-skill-chip">
                        {skill}
                      </span>
                    ))}
                  </div>
                )}

                <div className="rc2-rubric-box">
                  <span>Ma trận Rubric AI</span>
                  <strong>
                    Kỹ năng {rw.skills}% · Kinh nghiệm {rw.experience}% · Học vấn {rw.education}% · Mềm {rw.culture}%
                  </strong>
                </div>

                <div className="rc2-card-actions">
                  <Link
                    to={`/recruiter/jobs/${jid}/leaderboard`}
                    className="rc-btn rc-btn-primary"
                  >
                    Danh sách ứng viên
                  </Link>
                  <button
                    type="button"
                    className="rc-btn"
                    onClick={() => openEditModal(job)}
                  >
                    {job.moderationStatus === 'SUSPENDED' ? 'Chỉnh sửa & Gửi duyệt lại' : 'Chỉnh sửa'}
                  </button>
                  <button
                    type="button"
                    className="rc-btn"
                    disabled={togglingId === jid || job.moderationStatus === 'SUSPENDED'}
                    title={job.moderationStatus === 'SUSPENDED' ? 'Tin đang bị quản trị viên tạm khóa' : undefined}
                    onClick={() => handleToggleStatus(job)}
                  >
                    {togglingId === jid
                      ? 'Đang lưu...'
                      : job.moderationStatus === 'SUSPENDED'
                      ? 'Đang bị khóa'
                      : job.status === 'CLOSED'
                      ? 'Mở lại'
                      : 'Đóng tin'}
                  </button>
                  <button
                    type="button"
                    className="rc-btn rc-btn-danger"
                    disabled={deletingId === jid}
                    onClick={() => setConfirmDeleteJob(job)}
                  >
                    {deletingId === jid ? 'Đang xóa...' : 'Xóa tin'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000
          }}
        >
          <div
            className="rc-card"
            style={{ maxWidth: '680px', width: '100%', maxHeight: '88vh', overflowY: 'auto' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
                {form.editingId ? 'Cập nhật Tin tuyển dụng & Rubric' : 'Đăng tin tuyển dụng mới'}
              </h2>
              <button type="button" className="rc-btn" onClick={() => setIsModalOpen(false)}>
                Đóng
              </button>
            </div>

            {formError && (
              <div className="rc-state-box error" style={{ marginBottom: '12px' }}>
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveJob}>
              {!user?.companyId && (
                <div className="rc-form-group">
                  <label htmlFor="company-name-setup">Tên doanh nghiệp</label>
                  <input
                    id="company-name-setup"
                    type="text"
                    required
                    className="rc-input"
                    value={companyNameForSetup}
                    onChange={(e) => {
                      setCompanyNameForSetup(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="Nhập tên doanh nghiệp của anh"
                  />
                  <small>Tài khoản chưa liên kết doanh nghiệp. Thông tin này sẽ được dùng để tạo hồ sơ doanh nghiệp và tiếp tục đăng tin.</small>
                </div>
              )}
              <div className="rc-form-group">
                <label>Tiêu đề vị trí tuyển dụng</label>
                <input
                  type="text"
                  required
                  className="rc-input"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ví dụ: Senior AWS Cloud Backend Engineer"
                />
              </div>

              <div className="rc-form-grid-2">
                <div className="rc-form-group">
                  <label>Cấp bậc</label>
                  <select
                    className="rc-select"
                    value={form.level}
                    onChange={(e) => setForm({ ...form, level: e.target.value })}
                  >
                    <option value="INTERN">Intern</option>
                    <option value="FRESHER">Fresher</option>
                    <option value="JUNIOR">Junior</option>
                    <option value="MIDDLE">Middle</option>
                    <option value="SENIOR">Senior</option>
                    <option value="LEAD">Lead / Architect</option>
                  </select>
                </div>

                <div className="rc-form-group">
                  <label>Hình thức làm việc</label>
                  <select
                    className="rc-select"
                    value={form.workplaceType}
                    onChange={(e) => setForm({ ...form, workplaceType: e.target.value })}
                  >
                    <option value="ONSITE">On-site</option>
                    <option value="HYBRID">Hybrid</option>
                    <option value="REMOTE">Remote</option>
                  </select>
                </div>
              </div>

              <div className="rc-form-grid-2">
                <div className="rc-form-group">
                  <label>Địa điểm</label>
                  <input
                    type="text"
                    className="rc-input"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                  />
                </div>
                <div className="rc-form-group">
                  <label>Mức lương</label>
                  <input
                    type="text"
                    className="rc-input"
                    value={form.salary}
                    onChange={(e) => setForm({ ...form, salary: e.target.value })}
                  />
                </div>
              </div>

              <div className="rc-form-group">
                <label>Kỹ năng yêu cầu (phân tách bằng dấu phẩy)</label>
                <input
                  type="text"
                  className="rc-input"
                  value={form.skillsText}
                  onChange={(e) => setForm({ ...form, skillsText: e.target.value })}
                />
              </div>

              <div className="rc-form-group">
                <label>Mô tả công việc</label>
                <textarea
                  rows={3}
                  required
                  className="rc-textarea"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div className="rc-form-group">
                <label>Yêu cầu ứng viên (mỗi ý một dòng)</label>
                <textarea
                  rows={3}
                  className="rc-textarea"
                  value={form.requirementsText}
                  onChange={(e) => setForm({ ...form, requirementsText: e.target.value })}
                />
              </div>

              <div className="rc-form-group">
                <label>Quyền lợi (mỗi ý một dòng)</label>
                <textarea
                  rows={2}
                  className="rc-textarea"
                  value={form.benefitsText}
                  onChange={(e) => setForm({ ...form, benefitsText: e.target.value })}
                />
              </div>

              <div style={{ padding: '12px', background: 'var(--bg-muted, #f8fafc)', borderRadius: '8px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px', fontWeight: 700, fontSize: '0.9rem' }}>
                  <span>Trọng số Rubric chấm điểm AI</span>
                  <span style={{ color: rubricTotal === 100 ? 'var(--positive)' : 'var(--negative)' }}>
                    Tổng: {rubricTotal}/100
                  </span>
                </div>
                <div className="rc-form-grid-2">
                  <div>
                    <label style={{ fontSize: '0.82rem' }}>Kỹ năng: {form.rubricSkills}đ</label>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={form.rubricSkills}
                      onChange={(e) => setForm({ ...form, rubricSkills: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.82rem' }}>Kinh nghiệm: {form.rubricExperience}đ</label>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={form.rubricExperience}
                      onChange={(e) => setForm({ ...form, rubricExperience: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.82rem' }}>Học vấn: {form.rubricEducation}đ</label>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={form.rubricEducation}
                      onChange={(e) => setForm({ ...form, rubricEducation: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.82rem' }}>Trình bày & Mềm: {form.rubricCulture}đ</label>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      value={form.rubricCulture}
                      onChange={(e) => setForm({ ...form, rubricCulture: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="rc-btn" onClick={() => setIsModalOpen(false)}>
                  Hủy
                </button>
                <button
                  type="submit"
                  className="rc-btn rc-btn-primary"
                  disabled={savingJob || rubricTotal !== 100}
                >
                  {savingJob ? 'Đang lưu...' : form.editingId ? 'Lưu cập nhật' : 'Đăng tin ngay'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {confirmDeleteJob && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 1000
          }}
        >
          <div className="rc-card" style={{ maxWidth: '440px', width: '100%' }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '1.1rem' }}>Xác nhận xóa tin tuyển dụng</h2>
            <p style={{ margin: '0 0 18px', fontSize: '0.9rem', color: 'var(--muted)', lineHeight: 1.5 }}>
              Bạn có chắc chắn muốn xóa tin tuyển dụng "{confirmDeleteJob.title}"? Hành động này không thể hoàn tác.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="rc-btn"
                onClick={() => setConfirmDeleteJob(null)}
                disabled={!!deletingId}
              >
                Hủy
              </button>
              <button
                type="button"
                className="rc-btn rc-btn-danger"
                onClick={handleDeleteJob}
                disabled={!!deletingId}
              >
                {deletingId ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const RecruiterDashboard: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isJobsSection =
    location.pathname === '/recruiter' ||
    location.pathname === '/recruiter/' ||
    location.pathname.startsWith('/recruiter/jobs') ||
    location.pathname.startsWith('/recruiter/applications');

  const isTalentPoolSection = location.pathname.startsWith('/recruiter/talent-pool');
  const isSkillGapSection = location.pathname.startsWith('/recruiter/skill-gap');

  return (
    <div className="rc2-workspace">
      <div className="rc2-container">
        <nav
          className="rc2-tab-bar"
          aria-label="Điều hướng nhà tuyển dụng"
          style={{ alignItems: 'center' }}
        >
          <NavLink
            to="/recruiter"
            end
            className={`rc2-tab-link ${isJobsSection ? 'active' : ''}`}
          >
            Tin tuyển dụng của tôi
          </NavLink>
          <NavLink
            to="/recruiter/talent-pool"
            className={`rc2-tab-link ${isTalentPoolSection ? 'active' : ''}`}
          >
            Kho tài năng
          </NavLink>
          <NavLink
            to="/recruiter/skill-gap"
            className={`rc2-tab-link ${isSkillGapSection ? 'active' : ''}`}
          >
            Phân tích Skill Gap
          </NavLink>
          <button
            type="button"
            onClick={() => navigate('/recruiter?create=1')}
            style={{
              marginLeft: 'auto',
              padding: '9px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: 'var(--color-on-primary)',
              fontSize: '0.875rem',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Đăng tin tuyển dụng mới
          </button>
        </nav>

        <main>
          <Suspense fallback={<div style={{ padding: '24px', color: 'var(--color-outline)' }}>Đang tải dữ liệu...</div>}>
          <Routes>
            <Route index element={<RecruiterOverview />} />
            <Route path="jobs/:jobId/leaderboard" element={<CandidateLeaderboard />} />
            <Route path="applications/:applicationId/review" element={<SideBySideReview />} />
            <Route path="talent-pool" element={<TalentPoolAnalytics mode="talent-pool" />} />
            <Route path="skill-gap" element={<TalentPoolAnalytics mode="skill-gap" />} />
            <Route path="team" element={hasPermission('company_members:read') || !user?.companyId ? <CompanyTeamManager /> : <p className="rbac-page">Bạn không có quyền xem đội ngũ doanh nghiệp.</p>} />
            <Route path="notifications" element={<NotificationCenterPanel title="Thông báo tuyển dụng" />} />
          </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
};

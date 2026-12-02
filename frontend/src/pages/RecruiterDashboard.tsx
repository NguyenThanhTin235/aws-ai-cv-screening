import React, { useCallback, useEffect, useState } from 'react';
import { Link, Route, Routes } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { CandidateLeaderboard } from './recruiter/CandidateLeaderboard';
import { SideBySideReview } from './recruiter/SideBySideReview';
import { TalentPoolAnalytics } from './recruiter/TalentPoolAnalytics';
import '../styles/recruiter-review.css';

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
  const { user } = useAuth();
  const [jobs, setJobs] = useState<CompanyJobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [savingJob, setSavingJob] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<JobFormState>(DEFAULT_FORM);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const companyId = user?.companyId;
      const raw = companyId ? await api.getCompanyJobs(companyId) : await api.getJobs();
      const list = Array.isArray(raw) ? raw : raw.items || [];
      setJobs(list);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải danh sách tin tuyển dụng.');
    } finally {
      setLoading(false);
    }
  }, [user?.companyId]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openCreateModal = () => {
    setForm(DEFAULT_FORM);
    setFormError(null);
    setIsModalOpen(true);
  };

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

    const payload = {
      title: form.title.trim(),
      companyId: user?.companyId,
      companyName: user?.companyName || 'Doanh nghiệp đối tác',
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

    try {
      if (form.editingId) {
        await api.updateJob(form.editingId, payload);
        setNotice(`Đã cập nhật tin tuyển dụng: ${payload.title}`);
      } else {
        await api.createJob(payload);
        setNotice(`Đã đăng tin tuyển dụng mới: ${payload.title}`);
      }
      setIsModalOpen(false);
      await loadJobs();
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
      setNotice(`Đã chuyển trạng thái tin "${job.title}" sang ${nextStatus}.`);
      await loadJobs();
    } catch (err: any) {
      setError(err?.message || 'Không thể cập nhật trạng thái tin tuyển dụng.');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="rc-page">
      <div className="rc-header">
        <div>
          <h1 className="rc-title">Cổng Nhà tuyển dụng & Sàng lọc AI</h1>
          <p className="rc-subtitle">
            {user?.companyName || 'Doanh nghiệp'} · Quản lý tin tuyển dụng, Rubric 100đ, bảng xếp hạng AI và kho tài năng
          </p>
        </div>
        <div className="rc-actions">
          <button type="button" className="rc-btn rc-btn-primary" onClick={openCreateModal}>
            Đăng tin tuyển dụng mới
          </button>
          <Link to="/recruiter/talent-pool" className="rc-btn">
            Kho tài năng & Skill Gap
          </Link>
          <Link to="/" className="rc-btn">
            Xem cổng việc làm
          </Link>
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
          <button type="button" className="rc-btn" onClick={loadJobs}>
            Thử lại
          </button>
        </div>
      )}

      {!loading && !error && jobs.length === 0 && (
        <div className="rc-state-box">
          Chưa có tin tuyển dụng nào cho doanh nghiệp của bạn. Hãy bấm "Đăng tin tuyển dụng mới" để bắt đầu.
        </div>
      )}

      {!loading && !error && jobs.length > 0 && (
        <div className="rc-table-wrap">
          <table className="rc-table">
            <thead>
              <tr>
                <th>Vị trí tuyển dụng</th>
                <th>Địa điểm</th>
                <th>Rubric</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => {
                const jid = job.jobId || job.id;
                const city =
                  typeof job.location === 'string'
                    ? job.location
                    : job.location?.city || 'Toàn quốc';
                const rw = job.rubricWeights;
                return (
                  <tr key={jid}>
                    <td>
                      <strong>{job.title}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                        {job.companyName || user?.companyName || ''}
                      </div>
                    </td>
                    <td>{city}</td>
                    <td style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                      {rw ? `${rw.skills}/${rw.experience}/${rw.education}/${rw.culture}` : '40/30/15/15'}
                    </td>
                    <td>
                      <span className={`rc-pill ${job.status === 'OPEN' ? 'rc-pill-positive' : ''}`}>
                        {job.status || 'OPEN'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <Link
                          to={`/recruiter/jobs/${jid}/leaderboard`}
                          className="rc-btn rc-btn-primary"
                        >
                          Mở bảng xếp hạng AI
                        </Link>
                        <button
                          type="button"
                          className="rc-btn"
                          onClick={() => openEditModal(job)}
                        >
                          Chỉnh sửa
                        </button>
                        <button
                          type="button"
                          className="rc-btn"
                          disabled={togglingId === jid}
                          onClick={() => handleToggleStatus(job)}
                        >
                          {togglingId === jid
                            ? 'Đang lưu...'
                            : job.status === 'CLOSED'
                            ? 'Mở lại'
                            : 'Đóng tin'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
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
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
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
    </div>
  );
};

export const RecruiterDashboard: React.FC = () => {
  return (
    <Routes>
      <Route index element={<RecruiterOverview />} />
      <Route path="jobs/:jobId/leaderboard" element={<CandidateLeaderboard />} />
      <Route path="applications/:applicationId/review" element={<SideBySideReview />} />
      <Route path="talent-pool" element={<TalentPoolAnalytics />} />
    </Routes>
  );
};

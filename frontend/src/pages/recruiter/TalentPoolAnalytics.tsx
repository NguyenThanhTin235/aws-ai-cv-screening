import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type {
  RediscoveryCandidate,
  SkillGapSummary,
  TalentPoolItem
} from '../../types';
import '../../styles/recruiter-review.css';

interface JobSummary {
  id: string;
  jobId?: string;
  title: string;
}

export const TalentPoolAnalytics: React.FC = () => {
  const { user } = useAuth();

  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [skillGaps, setSkillGaps] = useState<SkillGapSummary | null>(null);
  const [gapLoading, setGapLoading] = useState(false);
  const [gapError, setGapError] = useState<string | null>(null);

  const [pool, setPool] = useState<TalentPoolItem[]>([]);
  const [poolLoading, setPoolLoading] = useState(true);
  const [poolError, setPoolError] = useState<string | null>(null);

  const [rediscovery, setRediscovery] = useState<RediscoveryCandidate[]>([]);
  const [rediscovering, setRediscovering] = useState(false);
  const [rediscoverError, setRediscoverError] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setPoolLoading(true);
    setPoolError(null);
    try {
      const [poolItems, companyJobs] = await Promise.all([
        api.getTalentPool(user?.companyId),
        user?.companyId ? api.getCompanyJobs(user.companyId) : Promise.resolve([])
      ]);
      setPool(poolItems);
      setJobs(companyJobs);
      if (companyJobs.length > 0 && !selectedJobId) {
        setSelectedJobId(companyJobs[0].jobId || companyJobs[0].id);
      }
    } catch (err: any) {
      setPoolError(err?.message || 'Không thể tải Kho tài năng.');
    } finally {
      setPoolLoading(false);
    }
  }, [user?.companyId, selectedJobId]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadSkillGaps = useCallback(async (jobId: string) => {
    if (!jobId) return;
    setGapLoading(true);
    setGapError(null);
    try {
      const data = await api.getSkillGapAnalytics(jobId);
      setSkillGaps(data);
    } catch (err: any) {
      setGapError(err?.message || 'Không thể tải phân tích Skill Gap.');
    } finally {
      setGapLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedJobId) {
      loadSkillGaps(selectedJobId);
    }
  }, [selectedJobId, loadSkillGaps]);

  const handleRemove = async (candidateId: string) => {
    try {
      await api.removeFromTalentPool(candidateId, user?.companyId);
      setPool((prev) => prev.filter((p) => p.candidateId !== candidateId));
    } catch (err: any) {
      setPoolError(err?.message || 'Không thể xóa ứng viên khỏi Kho tài năng.');
    }
  };

  const handleRediscovery = async () => {
    if (!selectedJobId) return;
    setRediscovering(true);
    setRediscoverError(null);
    try {
      const res = await api.getTalentRediscovery(selectedJobId);
      setRediscovery(res.recommendations || []);
    } catch (err: any) {
      setRediscoverError(err?.message || 'Không thể quét gợi ý ứng viên từ Kho tài năng.');
    } finally {
      setRediscovering(false);
    }
  };

  const handleInviteCandidate = async (candidateId: string, candidateName: string) => {
    setInvitingId(candidateId);
    setInviteNotice(null);
    setPoolError(null);
    try {
      const res = await api.inviteFromTalentPool(candidateId, {
        companyId: user?.companyId,
        jobId: selectedJobId || undefined
      });
      setInviteNotice(
        res.emailSent
          ? `Đã gửi thư mời ứng tuyển qua Amazon SES tới ${candidateName}.`
          : `Đã ghi nhận lời mời cho ${candidateName} (SES Sandbox chưa verify email người nhận).`
      );
    } catch (err: any) {
      setPoolError(err?.message || 'Không thể gửi lời mời từ Kho tài năng.');
    } finally {
      setInvitingId(null);
    }
  };

  return (
    <div className="rc-page">
      <div className="rc-header">
        <div>
          <h1 className="rc-title">Kho tài năng & Phân tích Skill Gap</h1>
          <p className="rc-subtitle">
            Theo dõi khoảng trống kỹ năng theo vị trí tuyển dụng và khai thác lại ứng viên tiềm năng
          </p>
        </div>
        <div className="rc-actions">
          <Link to="/recruiter" className="rc-btn">
            Về danh sách tin
          </Link>
        </div>
      </div>

      <div className="rc-two-col">
        {/* Left: Skill Gap Analytics */}
        <section className="rc-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Phân tích Skill Gap theo JD</h2>
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="rc-select"
              style={{ maxWidth: '260px' }}
            >
              {jobs.length === 0 && <option value="">Chưa có tin tuyển dụng</option>}
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
          </div>

          {gapLoading && <div className="rc-state-box">Đang tổng hợp dữ liệu Skill Gap...</div>}
          {!gapLoading && gapError && (
            <div className="rc-state-box error">
              <p>{gapError}</p>
              <button type="button" className="rc-btn" onClick={() => loadSkillGaps(selectedJobId)}>
                Thử lại
              </button>
            </div>
          )}
          {!gapLoading && !gapError && skillGaps && skillGaps.totalCompleted === 0 && (
            <div className="rc-state-box">
              Chưa có hồ sơ nào hoàn tất chấm điểm AI cho vị trí này.
            </div>
          )}
          {!gapLoading && !gapError && skillGaps && skillGaps.totalCompleted > 0 && (
            <div>
              <p style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>
                Tổng số hồ sơ đã chấm: {skillGaps.totalCompleted}
              </p>

              <h3 style={{ fontSize: '0.95rem', margin: '12px 0 8px' }}>Điểm trung bình 4 tiêu chí</h3>
              {(
                [
                  ['Kỹ năng chuyên môn (40đ)', skillGaps.averageCriteria.technicalSkills, 40],
                  ['Kinh nghiệm (30đ)', skillGaps.averageCriteria.workExperience, 30],
                  ['Học vấn & Chứng chỉ (15đ)', skillGaps.averageCriteria.educationCertifications, 15],
                  ['Kỹ năng mềm (15đ)', skillGaps.averageCriteria.softSkillsPresentation, 15]
                ] as const
              ).map(([label, val, max]) => (
                <div key={label} style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: '4px' }}>
                    <span>{label}</span>
                    <strong>
                      {val}/{max}
                    </strong>
                  </div>
                  <div className="rc-bar-track">
                    <div className="rc-bar-fill" style={{ width: `${Math.round((val / max) * 100)}%` }} />
                  </div>
                </div>
              ))}

              <h3 style={{ fontSize: '0.95rem', margin: '16px 0 8px' }}>Kỹ năng thiếu hụt phổ biến</h3>
              {skillGaps.topGaps.map((g, idx) => (
                <div key={idx} style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '4px' }}>
                    <span>{g.gap}</span>
                    <strong>
                      {g.count} ({g.percentage}%)
                    </strong>
                  </div>
                  <div className="rc-bar-track">
                    <div className="rc-bar-fill" style={{ width: `${g.percentage}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: Talent Pool & AI Rediscovery */}
        <section className="rc-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Kho tài năng ({pool.length})</h2>
            <button
              type="button"
              className="rc-btn rc-btn-primary"
              disabled={!selectedJobId || pool.length === 0 || rediscovering}
              onClick={handleRediscovery}
            >
              {rediscovering ? 'Đang quét AI...' : 'Gợi ý ứng viên cho JD'}
            </button>
          </div>

          {inviteNotice && (
            <div className="rc-state-box" style={{ marginBottom: '12px', borderColor: 'var(--positive)', color: 'var(--positive)' }}>
              {inviteNotice}
            </div>
          )}

          {rediscoverError && (
            <div className="rc-state-box error" style={{ marginBottom: '12px' }}>
              {rediscoverError}
            </div>
          )}

          {rediscovery.length > 0 && (
            <div style={{ marginBottom: '16px', padding: '12px', background: 'var(--pill-positive-bg)', borderRadius: '8px' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: '0.95rem' }}>Top ứng viên AI gợi ý</h3>
              {rediscovery.map((rec) => (
                <div key={rec.candidateId} className="rc-audit-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                  <div>
                    <strong>{rec.candidateName}</strong> · Khớp {rec.rediscoveryMatchScore}/100
                    <div style={{ fontSize: '0.85rem', marginTop: '4px' }}>{rec.matchReason}</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '2px' }}>
                      Đề xuất: {rec.recommendedAction}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rc-btn rc-btn-primary"
                    disabled={invitingId === rec.candidateId}
                    onClick={() => handleInviteCandidate(rec.candidateId, rec.candidateName)}
                  >
                    {invitingId === rec.candidateId ? 'Đang gửi...' : 'Mời ứng tuyển'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {poolLoading && <div className="rc-state-box">Đang tải Kho tài năng...</div>}
          {!poolLoading && poolError && (
            <div className="rc-state-box error">
              <p>{poolError}</p>
              <button type="button" className="rc-btn" onClick={loadInitial}>
                Thử lại
              </button>
            </div>
          )}
          {!poolLoading && !poolError && pool.length === 0 && (
            <div className="rc-state-box">
              Chưa có ứng viên nào được lưu vào Kho tài năng.
            </div>
          )}
          {!poolLoading && !poolError && pool.length > 0 && (
            <div>
              {pool.map((item) => (
                <div key={item.candidateId} className="rc-audit-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                  <div>
                    <strong>{item.candidateName}</strong> ({item.aiScore}/100 · {item.matchLevel})
                    <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                      Vị trí cũ: {item.pastRole || 'N/A'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="rc-btn rc-btn-primary"
                      disabled={invitingId === item.candidateId}
                      onClick={() => handleInviteCandidate(item.candidateId, item.candidateName)}
                    >
                      {invitingId === item.candidateId ? 'Đang gửi...' : 'Mời ứng tuyển'}
                    </button>
                    <button
                      type="button"
                      className="rc-btn rc-btn-danger"
                      onClick={() => handleRemove(item.candidateId)}
                    >
                      Xóa
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import type {
  RediscoveryCandidate,
  SkillGapSummary,
  TalentPoolItem
} from '../../types';
import { formatMatchLevel } from '../../utils/viLabels';
import '../../styles/recruiter-review.css';

interface JobSummary {
  id: string;
  jobId?: string;
  title: string;
}

interface TalentPoolAnalyticsProps {
  mode?: 'talent-pool' | 'skill-gap';
}

export const TalentPoolAnalytics: React.FC<TalentPoolAnalyticsProps> = ({ mode = 'talent-pool' }) => {
  const { user } = useAuth();
  const isSkillGapView = mode === 'skill-gap';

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
      const [poolItems, myJobs] = await Promise.all([
        isSkillGapView ? Promise.resolve([] as TalentPoolItem[]) : api.getTalentPool(user?.companyId),
        api.getMyJobs()
      ]);
      setPool(poolItems);
      setJobs(myJobs);
      if (myJobs.length > 0) {
        const defaultJobId = myJobs[0].jobId || myJobs[0].id;
        setSelectedJobId((prev) => prev || defaultJobId);
      }
    } catch (err: any) {
      setPoolError(err?.message || 'Không thể tải Kho tài năng.');
    } finally {
      setPoolLoading(false);
    }
  }, [user?.companyId, isSkillGapView]);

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

  const averageTotalScore = skillGaps
    ? Math.round(
        (skillGaps.averageCriteria.technicalSkills || 0) +
          (skillGaps.averageCriteria.workExperience || 0) +
          (skillGaps.averageCriteria.educationCertifications || 0) +
          (skillGaps.averageCriteria.softSkillsPresentation || 0)
      )
    : 0;

  return (
    <div style={{ padding: 0 }}>
      {isSkillGapView ? (
        /* Skill Gap Analytics */
        <div>
          <div className="rc2-panel-toolbar">
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b' }}>
                Tin tuyển dụng đang phân tích
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {jobs.find((j) => j.id === selectedJobId)?.title || 'Chưa chọn tin tuyển dụng'}
              </div>
            </div>
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="rc-select"
              style={{ maxWidth: '320px' }}
              aria-label="Chọn tin tuyển dụng"
            >
              {jobs.length === 0 && <option value="">Chưa có tin tuyển dụng</option>}
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
          </div>

          {gapLoading && <div className="rc-state-box">Đang tổng hợp dữ liệu phân tích kỹ năng...</div>}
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
            <>
              <div className="rc-kpi-grid">
                <div className="rc-kpi-card">
                  <div className="rc-kpi-label">Tổng hồ sơ đã chấm</div>
                  <div className="rc-kpi-value">{skillGaps.totalCompleted}</div>
                </div>
                <div className="rc-kpi-card">
                  <div className="rc-kpi-label">Điểm trung bình</div>
                  <div className="rc-kpi-value" style={{ color: 'var(--color-primary)' }}>
                    {averageTotalScore}/100
                  </div>
                </div>
                <div className="rc-kpi-card">
                  <div className="rc-kpi-label">Nhóm kỹ năng cần bù đắp</div>
                  <div className="rc-kpi-value" style={{ color: '#b45309' }}>
                    {skillGaps.topGaps.length}
                  </div>
                </div>
              </div>

              <div className="rc2-analytics-grid">
                <section className="rc2-analytics-card">
                  <h2 className="rc2-analytics-title">Điểm trung bình 4 tiêu chí Rubric</h2>
                  {(
                    [
                      ['Kỹ năng chuyên môn', skillGaps.averageCriteria.technicalSkills, 40],
                      ['Kinh nghiệm làm việc', skillGaps.averageCriteria.workExperience, 30],
                      ['Học vấn & Chứng chỉ', skillGaps.averageCriteria.educationCertifications, 15],
                      ['Kỹ năng mềm & Trình bày', skillGaps.averageCriteria.softSkillsPresentation, 15]
                    ] as const
                  ).map(([label, val, max]) => {
                    const pct = Math.round((val / max) * 100);
                    return (
                      <div key={label} className="rc2-metric-row">
                        <div className="rc2-metric-head">
                          <span style={{ fontWeight: 600 }}>{label}</span>
                          <strong>
                            {val}/{max} ({pct}%)
                          </strong>
                        </div>
                        <div className="rc-bar-track">
                          <div className="rc-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </section>

                <section className="rc2-analytics-card">
                  <h2 className="rc2-analytics-title">Kỹ năng thiếu hụt phổ biến</h2>
                  {skillGaps.topGaps.length === 0 ? (
                    <p style={{ fontSize: '0.88rem', color: 'var(--muted)', margin: 0 }}>
                      Không ghi nhận thiếu hụt kỹ năng đáng kể.
                    </p>
                  ) : (
                    skillGaps.topGaps.map((g, idx) => (
                      <div key={idx} className="rc2-gap-item">
                        <div className="rc2-metric-head">
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>
                            #{idx + 1} · {g.gap}
                          </span>
                          <span className="rc-pill rc-pill-warning">
                            {g.count} hồ sơ ({g.percentage}%)
                          </span>
                        </div>
                        <div className="rc-bar-track">
                          <div
                            className="rc-bar-fill"
                            style={{ width: `${g.percentage}%`, background: '#d97706' }}
                          />
                        </div>
                      </div>
                    ))
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Talent Pool & AI Rediscovery */
        <div>
          <div className="rc2-panel-toolbar">
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#64748b' }}>
                Kho lưu trữ ứng viên tiềm năng
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#0f172a', marginTop: '2px' }}>
                {pool.length} ứng viên đã lưu
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                className="rc-select"
                style={{ maxWidth: '280px' }}
                aria-label="Chọn tin tuyển dụng để gợi ý"
              >
                {jobs.length === 0 && <option value="">Chưa có tin tuyển dụng</option>}
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="rc-btn rc-btn-primary"
                disabled={!selectedJobId || pool.length === 0 || rediscovering}
                onClick={handleRediscovery}
              >
                {rediscovering ? 'Đang quét AI...' : 'Gợi ý ứng viên cho JD'}
              </button>
            </div>
          </div>

          {inviteNotice && (
            <div className="rc-state-box" style={{ marginBottom: '14px', borderColor: 'var(--positive)', color: 'var(--positive)' }}>
              {inviteNotice}
            </div>
          )}

          {rediscoverError && (
            <div className="rc-state-box error" style={{ marginBottom: '14px' }}>
              {rediscoverError}
            </div>
          )}

          {rediscovery.length > 0 && (
            <section className="rc2-rediscovery-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '0.98rem', color: 'var(--color-primary)' }}>
                  Ứng viên phù hợp nhất do AI đề xuất ({rediscovery.length})
                </h3>
                <button
                  type="button"
                  className="rc-btn"
                  onClick={() => setRediscovery([])}
                >
                  Đóng gợi ý
                </button>
              </div>
              {rediscovery.map((rec) => (
                <div key={rec.candidateId} className="rc2-rediscovery-item">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong>{rec.candidateName}</strong>
                      <span className="rc2-pool-score">Khớp {rec.rediscoveryMatchScore}/100</span>
                    </div>
                    <div style={{ fontSize: '0.85rem', color: '#334155', marginTop: '4px' }}>
                      {rec.matchReason}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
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
            </section>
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
            <div className="rc2-pool-grid">
              {pool.map((item) => (
                <article key={item.candidateId} className="rc2-pool-card">
                  <div className="rc2-pool-head">
                    <div className="rc2-pool-identity">
                      <div className="rc2-pool-avatar">
                        {(item.candidateName || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#0f172a' }}>
                          {item.candidateName}
                        </div>
                        <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '2px' }}>
                          {item.pastRole || 'Chưa cập nhật vị trí'}
                        </div>
                      </div>
                    </div>
                    <span className="rc2-pool-score">
                      {item.aiScore}/100 · {formatMatchLevel(item.matchLevel)}
                    </span>
                  </div>

                  <div className="rc2-card-actions" style={{ marginTop: 'auto' }}>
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
                      Xóa khỏi kho
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

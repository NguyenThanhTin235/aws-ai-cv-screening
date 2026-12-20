import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useRealtime } from '../../context/RealtimeContext';
import type {
  AIEvaluation,
  ApplicationReview,
  AuditTrailItem,
  EvalVersion
} from '../../types';
import {
  formatMatchLevel,
  formatReviewDecision,
  formatAuditAction,
  formatRoleLabel
} from '../../utils/viLabels';
import '../../styles/recruiter-review.css';

export const SideBySideReview: React.FC = () => {
  const { applicationId } = useParams<{ applicationId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const backJobId = searchParams.get('jobId');
  const initialStatus = searchParams.get('status') || '';
  const candidateIdParam = searchParams.get('candidateId') || '';
  const { user } = useAuth();
  const { subscribe } = useRealtime();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const [aiStatus, setAiStatus] = useState<string>('PENDING');
  const [aiScore, setAiScore] = useState<number>(0);
  const [matchLevel, setMatchLevel] = useState<string>('PENDING');
  const [sideTab, setSideTab] = useState<'results' | 'review'>('results');
  const [evaluation, setEvaluation] = useState<AIEvaluation | null>(null);
  const [versions, setVersions] = useState<EvalVersion[]>([]);

  const [reviews, setReviews] = useState<ApplicationReview[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditTrailItem[]>([]);

  // HR Review form
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [isEditingReview, setIsEditingReview] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  // Manual Review override (NEEDS_MANUAL_REVIEW)
  const [techScore, setTechScore] = useState(30);
  const [expScore, setExpScore] = useState(22);
  const [eduScore, setEduScore] = useState(11);
  const [softScore, setSoftScore] = useState(11);

  // Talent pool & HR Status decision
  const [savingPool, setSavingPool] = useState(false);
  const [isSavedInPool, setIsSavedInPool] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [appStatus, setAppStatus] = useState(initialStatus);

  const loadAll = useCallback(async (silent = false) => {
    if (!applicationId) return;
    if (!silent) {
      setLoading(true);
    }
    setError(null);

    try {
      const cvUrlPromise = !silent
        ? api
            .getCvAccessUrl(applicationId)
            .then((cv) => ({ url: cv.downloadUrl as string | null, err: null as string | null }))
            .catch((cvErr: any) => ({
              url: null as string | null,
              err: cvErr?.message || 'Không thể tải liên kết xem CV PDF.'
            }))
        : Promise.resolve(null);

      const [report, reviewData, poolItems, cvResult] = await Promise.all([
        api.getAiReport(applicationId),
        api.getReviews(applicationId),
        api.getTalentPool().catch(() => null),
        cvUrlPromise
      ]);

      setAiStatus(report.aiStatus);
      setAiScore(report.aiScore);
      setMatchLevel(report.matchLevel);
      setEvaluation(report.aiEvaluation);
      setVersions(report.versions || []);
      const loadedReviews = reviewData.reviews || [];
      setReviews(loadedReviews);
      setAuditTrail(reviewData.auditTrail || []);

      const ownReview =
        loadedReviews.find((r) => r.reviewerId === user?.id) || loadedReviews[0] || null;
      if (ownReview) {
        setRating(ownReview.rating || 5);
        setComment(ownReview.comment || '');
      }

      if (Array.isArray(poolItems)) {
        const alreadySaved = poolItems.some(
          (p) =>
            p.sourceApplicationId === applicationId ||
            (candidateIdParam !== '' && p.candidateId === candidateIdParam)
        );
        if (alreadySaved) {
          setIsSavedInPool(true);
        }
      }

      if (cvResult) {
        if (cvResult.url) {
          setPdfUrl(cvResult.url);
          setPdfError(null);
        } else if (cvResult.err) {
          setPdfError(cvResult.err);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu đánh giá ứng viên.');
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [applicationId]);

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  useEffect(() => {
    return subscribe((ev) => {
      if (ev.type !== 'APPLICATION_AI_STATUS' || ev.applicationId !== applicationId || !ev.aiStatus) return;
      setAiStatus(ev.aiStatus);
      if (typeof ev.aiScore === 'number') setAiScore(ev.aiScore);
      if (ev.matchLevel) setMatchLevel(ev.matchLevel);
      if (ev.aiStatus === 'COMPLETED' || ev.aiStatus === 'NEEDS_MANUAL_REVIEW') {
        loadAll(true);
      }
    });
  }, [subscribe, applicationId, loadAll]);

  const handleReviewSubmit = async (e: React.FormEvent, includeManualScores: boolean) => {
    e.preventDefault();
    if (!applicationId) return;
    setSubmittingReview(true);
    setActionMsg(null);
    setActionErr(null);

    try {
      const derivedDecision = rating >= 4 ? 'SHORTLIST' : rating === 3 ? 'HOLD' : 'REJECT';
      await api.submitReview(applicationId, {
        rating,
        comment,
        decision: derivedDecision,
        ...(includeManualScores
          ? {
              manualScores: {
                technicalSkills: techScore,
                workExperience: expScore,
                educationCertifications: eduScore,
                softSkillsPresentation: softScore
              }
            }
          : {})
      });
      setActionMsg(
        includeManualScores
          ? 'Đã lưu điểm chấm thủ công và cập nhật bảng xếp hạng.'
          : 'Đã lưu đánh giá HR và ghi nhật ký thao tác.'
      );
      setIsEditingReview(false);
      if (includeManualScores) {
        const report = await api.getAiReport(applicationId);
        setAiStatus(report.aiStatus);
        setAiScore(report.aiScore ?? 0);
        setMatchLevel(report.matchLevel || 'PENDING');
        setEvaluation(report.aiEvaluation || null);
      }
      const rev = await api.getReviews(applicationId);
      setReviews(rev.reviews || []);
      setAuditTrail(rev.auditTrail || []);
    } catch (err: any) {
      setActionErr(err?.message || 'Không thể lưu đánh giá.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleAddToPool = async () => {
    if (!applicationId) return;
    setSavingPool(true);
    setActionMsg(null);
    setActionErr(null);

    try {
      await api.addToTalentPool(applicationId);
      setIsSavedInPool(true);
      setActionMsg('Đã lưu ứng viên vào Kho tài năng doanh nghiệp.');
    } catch (err: any) {
      setActionErr(err?.message || 'Không thể lưu vào Kho tài năng.');
    } finally {
      setSavingPool(false);
    }
  };

  const handleStatusDecision = async (targetStatus: 'INVITED' | 'REJECTED') => {
    if (!applicationId) return;
    setUpdatingStatus(true);
    setActionMsg(null);
    setActionErr(null);

    const statusMessage =
      targetStatus === 'INVITED'
        ? 'Hồ sơ đã vượt qua vòng sơ loại. Nhà tuyển dụng mời bạn tham gia phỏng vấn. Vui lòng chú ý kiểm tra email trong vòng 2–3 ngày tới để nắm thông tin chi tiết về buổi phỏng vấn.'
        : 'Cảm ơn bạn đã ứng tuyển. Hồ sơ hiện chưa phù hợp với tiêu chí ưu tiên của vị trí này.';

    try {
      const res = await api.updateApplicationStatus(applicationId, {
        status: targetStatus,
        statusMessage
      });
      setAppStatus(targetStatus);
      const emailNote = res.emailSent
        ? 'và đã gửi email thông báo qua Amazon SES.'
        : '(đã cập nhật trạng thái; email SES bỏ qua ở chế độ Sandbox nếu địa chỉ chưa xác thực).';
      setActionMsg(
        `Đã chuyển trạng thái hồ sơ sang ${targetStatus === 'INVITED' ? 'Mời phỏng vấn' : 'Từ chối'} ${emailNote}`
      );
      await loadAll(true);
    } catch (err: any) {
      setActionErr(err?.message || 'Không thể cập nhật trạng thái tuyển dụng.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return (
      <div className="rc-page">
        <div className="rc-state-box">Đang tải hồ sơ, CV PDF và báo cáo AI...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rc-page">
        <div className="rc-state-box error">
          <p>{error}</p>
          <button type="button" className="rc-btn" onClick={() => loadAll(false)}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  const isManualNeeded = aiStatus === 'NEEDS_MANUAL_REVIEW';
  const existingReview =
    reviews.find((r) => r.reviewerId === user?.id) || reviews[0] || null;

  return (
    <div style={{ padding: 0 }}>
      <div className="rc-header" style={{ justifyContent: 'flex-end' }}>
        <div className="rc-actions">
          {backJobId ? (
            <Link to={`/recruiter/jobs/${backJobId}/leaderboard`} className="rc-btn">
              Về danh sách
            </Link>
          ) : (
            <button type="button" className="rc-btn" onClick={() => navigate(-1)}>
              Về danh sách
            </button>
          )}
          <button
            type="button"
            className="rc-btn rc-btn-primary"
            disabled={savingPool || isSavedInPool || aiStatus !== 'COMPLETED'}
            onClick={handleAddToPool}
          >
            {savingPool ? 'Đang lưu...' : isSavedInPool ? 'Đã lưu vào Kho tài năng' : 'Lưu vào Kho tài năng'}
          </button>
          <button
            type="button"
            className="rc-btn rc-btn-primary"
            disabled={updatingStatus || appStatus === 'INVITED'}
            onClick={() => handleStatusDecision('INVITED')}
          >
            {updatingStatus ? 'Đang xử lý...' : appStatus === 'INVITED' ? 'Đã mời phỏng vấn' : 'Mời phỏng vấn'}
          </button>
          <button
            type="button"
            className="rc-btn rc-btn-danger"
            disabled={updatingStatus || appStatus === 'REJECTED'}
            onClick={() => handleStatusDecision('REJECTED')}
          >
            {appStatus === 'REJECTED' ? 'Đã từ chối' : 'Từ chối hồ sơ'}
          </button>
        </div>
      </div>

      {actionMsg && (
        <div className="rc-card" style={{ marginBottom: '16px', borderColor: 'var(--positive)' }}>
          {actionMsg}
        </div>
      )}
      {actionErr && (
        <div className="rc-card" style={{ marginBottom: '16px', borderColor: 'var(--negative)', color: 'var(--negative)' }}>
          {actionErr}
        </div>
      )}

      <div className="rc-review-grid">
        {/* Columns 1-2: Original CV PDF Viewer */}
        <section className="rc-card rc-review-viewer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Tài liệu CV gốc (PDF)</h2>
            {pdfUrl && (
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="rc-btn">
                Mở tab mới
              </a>
            )}
          </div>
          {pdfError && <div className="rc-state-box error">{pdfError}</div>}
          {!pdfError && !pdfUrl && <div className="rc-state-box">Không có tệp PDF đính kèm.</div>}
          {!pdfError && pdfUrl && (
            <iframe title="CV Preview" src={pdfUrl} className="rc-pdf-frame" />
          )}
        </section>

        {/* Column 3: Tabbed AI Evaluation + HR Review & Audit Trail */}
        <div className="rc-review-side">
          <div className="rc-side-panel">
            <div className="rc-side-score-bar">
              <div>
                <div style={{ fontSize: '0.75rem', color: '#9ec4b7', fontWeight: 600 }}>
                  Điểm đánh giá AI
                </div>
                <div style={{ fontSize: '1.5rem', fontWeight: 800, lineHeight: 1.15 }}>
                  {aiScore}/100
                </div>
              </div>
              <span
                className="rc-pill"
                style={{ background: 'rgba(255,255,255,0.16)', color: '#ffffff' }}
              >
                {formatMatchLevel(matchLevel)}
              </span>
            </div>

            <div className="rc-side-tabs" role="tablist" aria-label="Kết quả và đánh giá">
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'results'}
                className={`rc-side-tab ${sideTab === 'results' ? 'active' : ''}`}
                onClick={() => setSideTab('results')}
              >
                Kết quả phân tích
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sideTab === 'review'}
                className={`rc-side-tab ${sideTab === 'review' ? 'active' : ''}`}
                onClick={() => setSideTab('review')}
              >
                Đánh giá HR ({reviews.length})
              </button>
            </div>

            <div className="rc-side-body">
              {sideTab === 'results' ? (
                <section>
                  <h2 style={{ margin: '0 0 12px', fontSize: '1.02rem' }}>
                    Chi tiết Rubric AI
                  </h2>

          {!evaluation && (
            <div className="rc-state-box">
              {isManualNeeded
                ? 'Hồ sơ cần chấm thủ công (độ tự tin OCR thấp hoặc đầu ra AI không hợp lệ). Vui lòng chấm điểm ở cột bên phải.'
                : 'Hệ thống AI đang xử lý hoặc chưa có kết quả đánh giá.'}
            </div>
          )}

          {evaluation && (
            <div>
              <p style={{ marginTop: 0 }}>{evaluation.executiveSummary}</p>

              {(
                [
                  ['Kỹ năng chuyên môn', evaluation.criteriaScores?.technicalSkills],
                  ['Kinh nghiệm làm việc', evaluation.criteriaScores?.workExperience],
                  ['Học vấn & Chứng chỉ', evaluation.criteriaScores?.educationCertifications],
                  [
                    'Kỹ năng mềm & Trình bày',
                    evaluation.criteriaScores?.softSkillsPresentation ||
                      (evaluation.criteriaScores as unknown as Record<string, any>)?.culturePresentation
                  ]
                ] as const
              ).map(([title, item]) => {
                const score = item?.score ?? 0;
                const maxScore = item?.maxScore || 1;
                const pct = Math.round((score / maxScore) * 100);
                return (
                  <div key={title} style={{ marginBottom: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', marginBottom: '4px' }}>
                      <strong>{title}</strong>
                      <span>
                        {score}/{item?.maxScore ?? 0}
                      </span>
                    </div>
                    <div className="rc-bar-track">
                      <div className="rc-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: 'var(--muted)' }}>
                      {item?.analysis || ''}
                    </p>
                  </div>
                );
              })}

              <h3 style={{ fontSize: '0.95rem', margin: '16px 0 6px' }}>Điểm mạnh nổi bật</h3>
              <ul className="rc-list">
                {evaluation.keyStrengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>

              <h3 style={{ fontSize: '0.95rem', margin: '16px 0 6px' }}>Khoảng trống kỹ năng cần cải thiện</h3>
              <ul className="rc-list">
                {evaluation.areasForImprovement.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>

              {evaluation.suggestedInterviewQuestions && evaluation.suggestedInterviewQuestions.length > 0 && (
                <>
                  <h3 style={{ fontSize: '0.95rem', margin: '16px 0 6px' }}>Câu hỏi phỏng vấn gợi ý</h3>
                  <ul className="rc-list">
                    {evaluation.suggestedInterviewQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </>
              )}

              {versions.length > 0 && (
                <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--rule)' }}>
                  <h3 style={{ fontSize: '0.9rem', margin: '0 0 6px' }}>Lịch sử phiên bản chấm điểm</h3>
                  {versions.map((v) => (
                    <div key={v.SK} style={{ fontSize: '0.82rem', color: 'var(--muted)', marginBottom: '4px' }}>
                      v{v.version}: {v.totalScore}/100 ({v.scoredBy} · {v.modelUsed})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
                </section>
              ) : (
                <section>
                  {isManualNeeded && (
                    <h2 style={{ margin: '0 0 12px', fontSize: '1.02rem' }}>
                      Chấm điểm thủ công (A2I Fallback)
                    </h2>
                  )}

                  {existingReview && !isEditingReview && !isManualNeeded ? (
                    <div className="rc-rating-box" style={{ marginBottom: 0 }}>
                      <div className="rc-rating-head">
                        <span className="rc-rating-label">Đánh giá hiện tại của bạn</span>
                        <span className="rc-rating-pill">
                          {existingReview.rating}/5 ·{' '}
                          {existingReview.rating === 5
                            ? 'Rất phù hợp'
                            : existingReview.rating === 4
                            ? 'Phù hợp'
                            : existingReview.rating === 3
                            ? 'Cân nhắc'
                            : existingReview.rating === 2
                            ? 'Ít phù hợp'
                            : 'Chưa phù hợp'}
                        </span>
                      </div>

                      <div className="rc-star-row" style={{ marginBottom: '10px' }}>
                        {[1, 2, 3, 4, 5].map((star) => {
                          const active = (existingReview.rating || 0) >= star;
                          return (
                            <svg
                              key={star}
                              width="24"
                              height="24"
                              viewBox="0 0 24 24"
                              fill={active ? '#f59e0b' : '#e2e8f0'}
                              stroke={active ? '#d97706' : '#cbd5e1'}
                              strokeWidth="1.5"
                              aria-hidden="true"
                            >
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                          );
                        })}
                      </div>

                      <div style={{ fontSize: '0.86rem', color: '#334155', lineHeight: 1.5, marginBottom: '12px' }}>
                        {existingReview.comment || 'Chưa có ghi chú nhận xét.'}
                      </div>

                      <button
                        type="button"
                        className="rc-btn"
                        style={{ width: '100%' }}
                        onClick={() => {
                          setRating(existingReview.rating || 5);
                          setComment(existingReview.comment || '');
                          setIsEditingReview(true);
                        }}
                      >
                        Chỉnh sửa đánh giá
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={(e) => handleReviewSubmit(e, isManualNeeded)}>
            {isManualNeeded && (
              <div style={{ marginBottom: '12px', padding: '10px', background: 'var(--pill-warning-bg)', borderRadius: '8px' }}>
                <div className="rc-form-group">
                  <label>Kỹ năng chuyên môn (0–40)</label>
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={techScore}
                    onChange={(e) => setTechScore(Number(e.target.value))}
                    className="rc-input"
                  />
                </div>
                <div className="rc-form-group">
                  <label>Kinh nghiệm làm việc (0–30)</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={expScore}
                    onChange={(e) => setExpScore(Number(e.target.value))}
                    className="rc-input"
                  />
                </div>
                <div className="rc-form-group">
                  <label>Học vấn & Chứng chỉ (0–15)</label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={eduScore}
                    onChange={(e) => setEduScore(Number(e.target.value))}
                    className="rc-input"
                  />
                </div>
                <div className="rc-form-group" style={{ marginBottom: 0 }}>
                  <label>Kỹ năng mềm & Trình bày (0–15)</label>
                  <input
                    type="number"
                    min={0}
                    max={15}
                    value={softScore}
                    onChange={(e) => setSoftScore(Number(e.target.value))}
                    className="rc-input"
                  />
                </div>
              </div>
            )}

            <div className="rc-rating-box">
              <div className="rc-rating-head">
                <span className="rc-rating-label">Đánh giá mức độ phù hợp</span>
                <span className="rc-rating-pill">
                  {rating}/5 ·{' '}
                  {rating === 5
                    ? 'Rất phù hợp'
                    : rating === 4
                    ? 'Phù hợp'
                    : rating === 3
                    ? 'Cân nhắc'
                    : rating === 2
                    ? 'Ít phù hợp'
                    : 'Chưa phù hợp'}
                </span>
              </div>
              <div
                className="rc-star-row"
                onMouseLeave={() => setHoverRating(null)}
              >
                {[1, 2, 3, 4, 5].map((star) => {
                  const active = (hoverRating ?? rating) >= star;
                  return (
                    <button
                      key={star}
                      type="button"
                      className="rc-star-btn"
                      aria-label={`${star} sao`}
                      onMouseEnter={() => setHoverRating(star)}
                      onClick={() => setRating(star)}
                    >
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 24 24"
                        fill={active ? '#f59e0b' : '#e2e8f0'}
                        stroke={active ? '#d97706' : '#cbd5e1'}
                        strokeWidth="1.5"
                        aria-hidden="true"
                      >
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rc-form-group">
              <label>Ghi chú phỏng vấn / Nhận xét</label>
              <textarea
                rows={4}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Nhập nhận xét chuyên môn hoặc lưu ý cho vòng phỏng vấn..."
                className="rc-textarea"
              />
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              {existingReview && isEditingReview && !isManualNeeded && (
                <button
                  type="button"
                  className="rc-btn"
                  onClick={() => {
                    setRating(existingReview.rating || 5);
                    setComment(existingReview.comment || '');
                    setIsEditingReview(false);
                  }}
                >
                  Hủy
                </button>
              )}
              <button
                type="submit"
                className="rc-btn rc-btn-primary"
                style={{ flex: 1 }}
                disabled={submittingReview}
              >
                {submittingReview
                  ? 'Đang lưu...'
                  : isManualNeeded
                  ? `Lưu điểm thủ công (${techScore + expScore + eduScore + softScore}/100)`
                  : existingReview
                  ? 'Cập nhật đánh giá'
                  : 'Lưu đánh giá HR'}
              </button>
            </div>
          </form>
                  )}

          <div className="rc-section-block">
            <h3 className="rc-section-title">
              <span>Đánh giá từ đội ngũ HR</span>
              <span className="rc-pill">{reviews.length}</span>
            </h3>
            {reviews.length === 0 ? (
              <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                Chưa có đánh giá nào.
              </p>
            ) : (
              reviews.map((r) => (
                <div key={r.SK} className="rc-review-item-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <strong>{r.reviewerName}</strong>
                    <span className="rc-rating-pill">{r.rating}/5</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '3px' }}>
                    {formatReviewDecision(r.decision)}
                  </div>
                  {r.comment && (
                    <div style={{ color: '#334155', marginTop: '6px', lineHeight: 1.45 }}>
                      {r.comment}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="rc-section-block">
            <h3 className="rc-section-title">
              <span>Nhật ký thao tác</span>
              <span className="rc-pill">{auditTrail.length}</span>
            </h3>
            {auditTrail.length === 0 ? (
              <p style={{ fontSize: '0.84rem', color: 'var(--muted)', margin: 0 }}>
                Chưa có sự kiện nào.
              </p>
            ) : (
              <div className="rc-timeline">
                {auditTrail.map((a) => (
                  <div key={a.SK} className="rc-timeline-item">
                    <span className="rc-timeline-dot" aria-hidden="true" />
                    <div style={{ fontWeight: 600, color: '#0f172a' }}>
                      {formatAuditAction(a.action)}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '2px' }}>
                      {formatRoleLabel(a.actorRole)} · {new Date(a.timestamp).toLocaleString('vi-VN')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../../services/api';
import { useRealtime } from '../../context/RealtimeContext';
import type {
  AIEvaluation,
  ApplicationReview,
  AuditTrailItem,
  EvalVersion
} from '../../types';
import '../../styles/recruiter-review.css';

export const SideBySideReview: React.FC = () => {
  const { applicationId } = useParams<{ applicationId: string }>();
  const { subscribe } = useRealtime();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const [aiStatus, setAiStatus] = useState<string>('PENDING');
  const [aiScore, setAiScore] = useState<number>(0);
  const [matchLevel, setMatchLevel] = useState<string>('PENDING');
  const [scoredBy, setScoredBy] = useState<'AI' | 'HUMAN'>('AI');
  const [evaluation, setEvaluation] = useState<AIEvaluation | null>(null);
  const [versions, setVersions] = useState<EvalVersion[]>([]);

  const [reviews, setReviews] = useState<ApplicationReview[]>([]);
  const [auditTrail, setAuditTrail] = useState<AuditTrailItem[]>([]);

  // HR Review form
  const [rating, setRating] = useState(5);
  const [decision, setDecision] = useState('SHORTLIST');
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  // Manual Review override (NEEDS_MANUAL_REVIEW)
  const [techScore, setTechScore] = useState(30);
  const [expScore, setExpScore] = useState(22);
  const [eduScore, setEduScore] = useState(11);
  const [softScore, setSoftScore] = useState(11);

  // Rescore state
  const [rescoring, setRescoring] = useState(false);
  const [remainingRescores, setRemainingRescores] = useState<number | null>(null);

  // Talent pool & HR Status decision
  const [savingPool, setSavingPool] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const loadAll = useCallback(async () => {
    if (!applicationId) return;
    setLoading(true);
    setError(null);

    try {
      const [report, reviewData] = await Promise.all([
        api.getAiReport(applicationId),
        api.getReviews(applicationId)
      ]);
      setAiStatus(report.aiStatus);
      setAiScore(report.aiScore);
      setMatchLevel(report.matchLevel);
      setScoredBy(report.scoredBy || 'AI');
      setEvaluation(report.aiEvaluation);
      setVersions(report.versions || []);
      setReviews(reviewData.reviews || []);
      setAuditTrail(reviewData.auditTrail || []);

      try {
        const cv = await api.getCvAccessUrl(applicationId);
        setPdfUrl(cv.downloadUrl);
        setPdfError(null);
      } catch (cvErr: any) {
        setPdfError(cvErr?.message || 'Không thể tải liên kết xem CV PDF.');
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu đánh giá ứng viên.');
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    return subscribe((ev) => {
      if (ev.applicationId !== applicationId) return;
      setAiStatus(ev.aiStatus);
      if (typeof ev.aiScore === 'number') setAiScore(ev.aiScore);
      if (ev.matchLevel) setMatchLevel(ev.matchLevel);
      if (ev.aiStatus === 'COMPLETED' || ev.aiStatus === 'NEEDS_MANUAL_REVIEW') {
        loadAll();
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
      await api.submitReview(applicationId, {
        rating,
        comment,
        decision,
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
          : 'Đã lưu đánh giá HR và ghi nhật ký Audit Trail.'
      );
      setComment('');
      await loadAll();
    } catch (err: any) {
      setActionErr(err?.message || 'Không thể lưu đánh giá.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleRescore = async () => {
    if (!applicationId) return;
    setRescoring(true);
    setActionMsg(null);
    setActionErr(null);

    try {
      const res = await api.rescore(applicationId);
      setAiStatus(res.aiStatus);
      setRemainingRescores(res.remainingRescoresThisHour);
      setActionMsg(
        `${res.message}. Còn ${res.remainingRescoresThisHour} lượt chấm lại trong giờ này.`
      );
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 429) {
        setRemainingRescores(0);
        setActionErr('Đã vượt giới hạn 3 lần chấm điểm lại mỗi giờ cho hồ sơ này.');
      } else {
        setActionErr(err?.message || 'Không thể kích hoạt chấm điểm lại.');
      }
    } finally {
      setRescoring(false);
    }
  };

  const handleAddToPool = async () => {
    if (!applicationId) return;
    setSavingPool(true);
    setActionMsg(null);
    setActionErr(null);

    try {
      await api.addToTalentPool(applicationId);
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
        ? 'Hồ sơ đã vượt qua vòng sơ loại. Nhà tuyển dụng mời bạn tham gia phỏng vấn.'
        : 'Cảm ơn bạn đã ứng tuyển. Hồ sơ hiện chưa phù hợp với tiêu chí ưu tiên của vị trí này.';

    try {
      const res = await api.updateApplicationStatus(applicationId, {
        status: targetStatus,
        statusMessage
      });
      const emailNote = res.emailSent
        ? 'và đã gửi email thông báo qua Amazon SES.'
        : '(đã cập nhật trạng thái; email SES bỏ qua ở chế độ Sandbox nếu địa chỉ chưa xác thực).';
      setActionMsg(
        `Đã chuyển trạng thái hồ sơ sang ${targetStatus === 'INVITED' ? 'Mời phỏng vấn' : 'Từ chối'} ${emailNote}`
      );
      await loadAll();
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
          <button type="button" className="rc-btn" onClick={loadAll}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }

  const isManualNeeded = aiStatus === 'NEEDS_MANUAL_REVIEW';
  const isProcessing = aiStatus === 'PENDING' || aiStatus === 'EXTRACTING' || aiStatus === 'SCORING';

  return (
    <div className="rc-page">
      <div className="rc-header">
        <div>
          <h1 className="rc-title">Đánh giá chi tiết hồ sơ ứng viên</h1>
          <p className="rc-subtitle">
            Mã đơn: {applicationId} · Trạng thái AI: {aiStatus} · Nguồn điểm: {scoredBy}
          </p>
        </div>
        <div className="rc-actions">
          <Link to="/recruiter" className="rc-btn">
            Về danh sách
          </Link>
          <button
            type="button"
            className="rc-btn"
            disabled={rescoring || isProcessing || remainingRescores === 0}
            onClick={handleRescore}
          >
            {rescoring
              ? 'Đang gửi yêu cầu...'
              : remainingRescores !== null
              ? `Chấm lại AI (còn ${remainingRescores})`
              : 'Chấm lại AI'}
          </button>
          <button
            type="button"
            className="rc-btn rc-btn-primary"
            disabled={savingPool || aiStatus !== 'COMPLETED'}
            onClick={handleAddToPool}
          >
            {savingPool ? 'Đang lưu...' : 'Lưu vào Kho tài năng'}
          </button>
          <button
            type="button"
            className="rc-btn rc-btn-primary"
            disabled={updatingStatus}
            onClick={() => handleStatusDecision('INVITED')}
          >
            {updatingStatus ? 'Đang xử lý...' : 'Mời phỏng vấn'}
          </button>
          <button
            type="button"
            className="rc-btn rc-btn-danger"
            disabled={updatingStatus}
            onClick={() => handleStatusDecision('REJECTED')}
          >
            Từ chối hồ sơ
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
        {/* Column 1: Original CV PDF */}
        <section className="rc-card">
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

        {/* Column 2: Structured AI Evaluation & Rubric Breakdown */}
        <section className="rc-card">
          <h2 style={{ margin: '0 0 12px', fontSize: '1.05rem' }}>
            Kết quả phân tích Rubric ({aiScore}/100 · {matchLevel})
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
                  ['Kỹ năng chuyên môn', evaluation.criteriaScores.technicalSkills],
                  ['Kinh nghiệm làm việc', evaluation.criteriaScores.workExperience],
                  ['Học vấn & Chứng chỉ', evaluation.criteriaScores.educationCertifications],
                  ['Kỹ năng mềm & Trình bày', evaluation.criteriaScores.softSkillsPresentation]
                ] as const
              ).map(([title, item]) => {
                const pct = Math.round((item.score / item.maxScore) * 100);
                return (
                  <div key={title} style={{ marginBottom: '14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', marginBottom: '4px' }}>
                      <strong>{title}</strong>
                      <span>
                        {item.score}/{item.maxScore}
                      </span>
                    </div>
                    <div className="rc-bar-track">
                      <div className="rc-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: '0.85rem', color: 'var(--muted)' }}>
                      {item.analysis}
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

        {/* Column 3: Human-in-the-Loop Review & Audit Trail */}
        <section className="rc-card">
          <h2 style={{ margin: '0 0 12px', fontSize: '1.05rem' }}>
            {isManualNeeded ? 'Chấm điểm thủ công (A2I Fallback)' : 'Đánh giá HR & Audit Trail'}
          </h2>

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

            <div className="rc-form-group">
              <label>Đánh giá sao (1–5)</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="rc-select"
              >
                <option value={5}>5 sao - Rất phù hợp</option>
                <option value={4}>4 sao - Phù hợp</option>
                <option value={3}>3 sao - Cân nhắc</option>
                <option value={2}>2 sao - Ít phù hợp</option>
                <option value={1}>1 sao - Không phù hợp</option>
              </select>
            </div>

            <div className="rc-form-group">
              <label>Đề xuất tiếp theo</label>
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
                className="rc-select"
              >
                <option value="SHORTLIST">Đưa vào danh sách ngắn</option>
                <option value="INVITE_INTERVIEW">Mời phỏng vấn</option>
                <option value="HOLD">Giữ hồ sơ chờ</option>
                <option value="REJECT">Từ chối</option>
              </select>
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

            <button
              type="submit"
              className="rc-btn rc-btn-primary"
              style={{ width: '100%' }}
              disabled={submittingReview}
            >
              {submittingReview
                ? 'Đang lưu...'
                : isManualNeeded
                ? `Lưu điểm thủ công (${techScore + expScore + eduScore + softScore}/100)`
                : 'Lưu đánh giá HR'}
            </button>
          </form>

          <div style={{ marginTop: '20px' }}>
            <h3 style={{ fontSize: '0.95rem', margin: '0 0 8px' }}>
              Đánh giá từ đội ngũ HR ({reviews.length})
            </h3>
            {reviews.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Chưa có đánh giá nào.</p>
            ) : (
              reviews.map((r) => (
                <div key={r.SK} className="rc-audit-item">
                  <strong>{r.reviewerName}</strong> · {r.rating}/5 · {r.decision}
                  {r.comment && <div style={{ color: 'var(--muted)', marginTop: '4px' }}>{r.comment}</div>}
                </div>
              ))
            )}
          </div>

          <div style={{ marginTop: '20px' }}>
            <h3 style={{ fontSize: '0.95rem', margin: '0 0 8px' }}>
              Nhật ký Audit Trail ({auditTrail.length})
            </h3>
            {auditTrail.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>Chưa có sự kiện nào.</p>
            ) : (
              auditTrail.map((a) => (
                <div key={a.SK} className="rc-audit-item">
                  <div>
                    <strong>{a.action}</strong> ({a.actorRole})
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{a.timestamp}</div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

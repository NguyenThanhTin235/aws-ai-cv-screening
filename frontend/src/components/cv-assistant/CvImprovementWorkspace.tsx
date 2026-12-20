import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { AppDialogModal } from '../common/AppDialogModal';
import { RecommendationCard } from './RecommendationCard';
import { StructuredCvEditor } from './StructuredCvEditor';
import type {
  CvVersionItem,
  GeneralCvAnalysisResult,
  JobSpecificOptimizationResult,
  RecommendationDecisionState,
  RecommendationItem,
  StructuredCvDocument
} from '../../types';

interface CvImprovementWorkspaceProps {
  mode: 'GENERAL' | 'JOB';
  cvId: string;
  baseVersionId: string;
  latestVersionNumber: number;
  cvTitle: string;
  jobId?: string;
  jobTitle?: string;
  onClose: () => void;
  onVersionSaved: (newVersion: CvVersionItem) => void;
  onApplyWithVersion?: (version: CvVersionItem) => void;
}

function applyRecommendationClientSide(
  source: StructuredCvDocument,
  rec: RecommendationItem,
  text: string
): StructuredCvDocument {
  const next: StructuredCvDocument = JSON.parse(JSON.stringify(source));
  const clean = text.trim();
  if (!clean) return next;

  if (rec.section === 'SUMMARY') {
    next.summary = { blockId: next.summary?.blockId || 'sum_01', content: clean };
    return next;
  }
  if (rec.section === 'WORK_EXPERIENCE') {
    for (const exp of next.workExperience) {
      const b = exp.bullets.find((item) => item.blockId === rec.targetBlockId);
      if (b) {
        b.text = clean;
        return next;
      }
    }
    if (next.workExperience.length > 0 && rec.changeType === 'CLARIFY_MISSING_FACT') {
      const first = next.workExperience[0];
      first.bullets.push({
        blockId: `${first.itemId}_b${String(first.bullets.length + 1).padStart(2, '0')}`,
        text: clean
      });
    }
    return next;
  }
  if (rec.section === 'PROJECTS') {
    for (const proj of next.projects) {
      const b = proj.bullets.find((item) => item.blockId === rec.targetBlockId);
      if (b) {
        b.text = clean;
        return next;
      }
    }
    if (next.projects.length > 0 && rec.changeType === 'CLARIFY_MISSING_FACT') {
      const first = next.projects[0];
      first.bullets.push({
        blockId: `${first.itemId}_b${String(first.bullets.length + 1).padStart(2, '0')}`,
        text: clean
      });
    }
    return next;
  }
  if (rec.section === 'SKILLS') {
    const items = clean
      .split(/[,;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const group = next.skills.find((g) => g.groupId === rec.targetBlockId);
    if (group) {
      group.items = Array.from(new Set(items));
    } else if (next.skills.length > 0) {
      next.skills[0].items = Array.from(new Set([...next.skills[0].items, ...items]));
    }
    return next;
  }
  if (rec.section === 'ACHIEVEMENTS') {
    const ach = next.achievements.find((a) => a.blockId === rec.targetBlockId);
    if (ach) ach.text = clean;
    else next.achievements.push({ blockId: `ach_${next.achievements.length + 1}`, text: clean });
  }
  return next;
}

export const CvImprovementWorkspace: React.FC<CvImprovementWorkspaceProps> = ({
  mode,
  cvId,
  baseVersionId,
  latestVersionNumber,
  cvTitle,
  jobId,
  jobTitle,
  onClose,
  onVersionSaved,
  onApplyWithVersion
}) => {
  const contextKey = mode === 'JOB' && jobId ? `job_${jobId}` : 'general';
  const localDraftKey = `cv_draft_${cvId}_${contextKey}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<'suggestions' | 'editor'>('suggestions');
  const [leftTab, setLeftTab] = useState<'recommendations' | 'report'>('recommendations');

  const [sessionId, setSessionId] = useState<string>('');
  const [generalAnalysis, setGeneralAnalysis] = useState<GeneralCvAnalysisResult | null>(null);
  const [jobOptimization, setJobOptimization] = useState<JobSpecificOptimizationResult | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [decisionMap, setDecisionMap] = useState<Record<string, RecommendationDecisionState>>({});

  const [editorDoc, setEditorDoc] = useState<StructuredCvDocument | null>(null);
  const isDirtyRef = useRef(false);
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState<string | null>(null);
  const [rewritingRecId, setRewritingRecId] = useState<string | null>(null);

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const changeSummaryInput =
    mode === 'JOB' && jobTitle
      ? `Tối ưu CV cho vị trí ${jobTitle}`
      : 'Cải thiện chất lượng và diễn đạt CV tổng thể';
  const [savingVersion, setSavingVersion] = useState(false);
  const [savedVersion, setSavedVersion] = useState<CvVersionItem | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      setError(null);
      try {
        if (mode === 'GENERAL') {
          const res = await api.analyzeGeneralCv(cvId, { versionId: baseVersionId });
          if (!active) return;
          setSessionId(res.analysisId);
          setGeneralAnalysis(res.analysis);
          setRecommendations(res.analysis.recommendations || []);
          setDecisionMap(res.decisionMap || {});
          if (res.structuredDocument) {
            setEditorDoc(res.structuredDocument);
          } else {
            const parsed = await api.parseVaultCv(cvId, baseVersionId);
            if (active) setEditorDoc(parsed.structuredDocument);
          }
        } else if (jobId) {
          const res = await api.optimizeCvForJob(jobId, { cvId, versionId: baseVersionId });
          if (!active) return;
          setSessionId(res.optId);
          setJobOptimization(res.optimization);
          setRecommendations(res.optimization.recommendations || []);
          setDecisionMap(res.decisionMap || {});
          setEditorDoc(res.structuredDocument);
        }

        // Restore local draft if available
        try {
          const savedLocal = localStorage.getItem(localDraftKey);
          if (savedLocal && active) {
            const parsedDraft = JSON.parse(savedLocal);
            if (parsedDraft?.document && parsedDraft?.baseVersionId === baseVersionId) {
              setEditorDoc(parsedDraft.document);
              setLastDraftSavedAt(parsedDraft.updatedAt || null);
            }
          }
        } catch {
          // ignore localStorage errors
        }
        isDirtyRef.current = false;
      } catch (err: any) {
        if (active) setError(err?.message || 'Không thể khởi tạo phiên phân tích CV bằng AI.');
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [mode, cvId, baseVersionId, jobId, localDraftKey]);

  // Debounced auto-save draft only after user edits/accepts to prevent mount-time write
  useEffect(() => {
    if (!editorDoc || !isDirtyRef.current) return;
    const timer = setTimeout(() => {
      isDirtyRef.current = false;
      const now = new Date().toISOString();
      try {
        localStorage.setItem(
          localDraftKey,
          JSON.stringify({ baseVersionId, document: editorDoc, updatedAt: now })
        );
        setLastDraftSavedAt(now);
      } catch {
        // ignore quota errors
      }
      api
        .saveCvDraft(cvId, {
          contextKey,
          baseVersionId,
          structuredDocument: editorDoc
        })
        .catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
  }, [editorDoc, cvId, contextKey, baseVersionId, localDraftKey]);

  const handleAccept = async (rec: RecommendationItem, text: string, confirmed: boolean) => {
    setActionFeedback(null);
    try {
      const res = await api.actOnRecommendation(cvId, rec.recommendationId, {
        sessionType: mode === 'JOB' ? 'JOB_OPTIMIZATION' : 'GENERAL_ANALYSIS',
        versionId: baseVersionId,
        jobId,
        optId: sessionId,
        action: 'ACCEPT',
        editedContent: text,
        candidateFactConfirmed: confirmed
      });
      setDecisionMap((prev) => ({ ...prev, [rec.recommendationId]: res.decision }));
      if (editorDoc) {
        isDirtyRef.current = true;
        setEditorDoc(applyRecommendationClientSide(editorDoc, rec, text));
      }
    } catch (err: any) {
      setActionFeedback(err?.message || 'Không thể áp dụng đề xuất này.');
    }
  };

  const handleReject = async (rec: RecommendationItem) => {
    setActionFeedback(null);
    try {
      const res = await api.actOnRecommendation(cvId, rec.recommendationId, {
        sessionType: mode === 'JOB' ? 'JOB_OPTIMIZATION' : 'GENERAL_ANALYSIS',
        versionId: baseVersionId,
        jobId,
        optId: sessionId,
        action: 'REJECT'
      });
      setDecisionMap((prev) => ({ ...prev, [rec.recommendationId]: res.decision }));
    } catch (err: any) {
      setActionFeedback(err?.message || 'Không thể từ chối đề xuất.');
    }
  };

  const handleManualEdit = async (rec: RecommendationItem, editedText: string, confirmed: boolean) => {
    setActionFeedback(null);
    try {
      const res = await api.actOnRecommendation(cvId, rec.recommendationId, {
        sessionType: mode === 'JOB' ? 'JOB_OPTIMIZATION' : 'GENERAL_ANALYSIS',
        versionId: baseVersionId,
        jobId,
        optId: sessionId,
        action: 'MANUAL_EDIT',
        editedContent: editedText,
        candidateFactConfirmed: confirmed
      });
      setDecisionMap((prev) => ({ ...prev, [rec.recommendationId]: res.decision }));
      if (editorDoc) {
        isDirtyRef.current = true;
        setEditorDoc(applyRecommendationClientSide(editorDoc, rec, editedText));
      }
    } catch (err: any) {
      setActionFeedback(err?.message || 'Không thể lưu chỉnh sửa thủ công.');
    }
  };

  const handleRequestRewrite = async (rec: RecommendationItem, instruction?: string) => {
    setRewritingRecId(rec.recommendationId);
    setActionFeedback(null);
    try {
      const res = await api.actOnRecommendation(cvId, rec.recommendationId, {
        sessionType: mode === 'JOB' ? 'JOB_OPTIMIZATION' : 'GENERAL_ANALYSIS',
        versionId: baseVersionId,
        jobId,
        optId: sessionId,
        action: 'REQUEST_REWRITE',
        rewriteInstruction: instruction
      });
      if (res.recommendation) {
        setRecommendations((prev) =>
          prev.map((r) => (r.recommendationId === rec.recommendationId ? res.recommendation! : r))
        );
      }
      setDecisionMap((prev) => ({ ...prev, [rec.recommendationId]: res.decision }));
    } catch (err: any) {
      setActionFeedback(err?.message || 'Không thể yêu cầu viết lại đề xuất.');
    } finally {
      setRewritingRecId(null);
    }
  };

  const handleApplyBatchSafe = async () => {
    if (!editorDoc) return;
    const eligible = recommendations.filter((rec) => {
      const dec = decisionMap[rec.recommendationId];
      if (dec?.status === 'REJECTED' || dec?.status === 'ACCEPTED' || dec?.status === 'EDITED') return false;
      // Strictly skip any unconfirmed CLARIFY_MISSING_FACT items per BR-OPT-02
      return !(rec.requiresCandidateConfirmation || rec.changeType === 'CLARIFY_MISSING_FACT');
    });

    if (eligible.length === 0) {
      setActionFeedback('Không có đề xuất tự động nào đủ điều kiện áp dụng hàng loạt.');
      return;
    }

    let workingDoc = editorDoc;
    let appliedCount = 0;
    const updatedDecisions: Record<string, RecommendationDecisionState> = {};
    const BATCH_SIZE = 4;

    for (let i = 0; i < eligible.length; i += BATCH_SIZE) {
      const chunk = eligible.slice(i, i + BATCH_SIZE);
      const settled = await Promise.allSettled(
        chunk.map((rec) =>
          api
            .actOnRecommendation(cvId, rec.recommendationId, {
              sessionType: mode === 'JOB' ? 'JOB_OPTIMIZATION' : 'GENERAL_ANALYSIS',
              versionId: baseVersionId,
              jobId,
              optId: sessionId,
              action: 'ACCEPT',
              editedContent: rec.proposedContent,
              candidateFactConfirmed: false
            })
            .then((res) => ({ rec, res }))
        )
      );
      for (const item of settled) {
        if (item.status === 'fulfilled') {
          const { rec, res } = item.value;
          updatedDecisions[rec.recommendationId] = res.decision;
          workingDoc = applyRecommendationClientSide(workingDoc, rec, rec.proposedContent);
          appliedCount += 1;
        }
      }
    }

    if (appliedCount > 0) {
      isDirtyRef.current = true;
      setDecisionMap((prev) => ({ ...prev, ...updatedDecisions }));
      setEditorDoc(workingDoc);
    }
    setActionFeedback(
      appliedCount > 0
        ? `Đã áp dụng ${appliedCount} đề xuất hợp lệ vào trình soạn thảo.`
        : 'Không có đề xuất tự động nào đủ điều kiện áp dụng hàng loạt.'
    );
  };

  const executeSaveVersion = async () => {
    if (!editorDoc) return;
    setConfirmSaveOpen(false);
    setSavingVersion(true);
    setActionFeedback(null);
    try {
      const created = await api.saveCvVersion(cvId, {
        baseVersionId,
        versionType: mode === 'JOB' ? 'JOB_OPTIMIZED' : 'GENERAL_IMPROVED',
        targetJobId: mode === 'JOB' ? jobId : undefined,
        targetJobTitle: mode === 'JOB' ? jobTitle : undefined,
        sourceSessionId: sessionId,
        expectedLatestVersion: latestVersionNumber,
        changeSummary: changeSummaryInput.trim() || 'Cập nhật phiên bản CV mới',
        structuredDocument: editorDoc
      });
      localStorage.removeItem(localDraftKey);
      setSavedVersion(created);
      onVersionSaved(created);
      setActionFeedback(
        `Đã lưu thành công phiên bản ${created.versionId}. Phiên bản gốc vẫn được giữ nguyên vẹn.`
      );
    } catch (err: any) {
      setActionFeedback(err?.message || 'Không thể lưu phiên bản CV mới.');
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <div className="cva-overlay-center" role="dialog" aria-modal="true">
      <div className="cva-modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="cva-header">
          <div>
            <h2 className="cva-title">
              {mode === 'JOB'
                ? `Tối ưu CV theo vị trí: ${jobTitle || jobId}`
                : `Cải thiện CV tổng thể: ${cvTitle}`}
            </h2>
            <p className="cva-subtitle">
              Đang chỉnh sửa từ phiên bản {baseVersionId}. Mọi thay đổi chỉ được lưu khi bạn xác nhận.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            {savedVersion && mode === 'JOB' && onApplyWithVersion && (
              <button
                type="button"
                className="cva-btn-primary"
                onClick={() => onApplyWithVersion(savedVersion)}
              >
                Sử dụng CV này để ứng tuyển
              </button>
            )}
            <button
              type="button"
              className="cva-btn-primary"
              disabled={loading || savingVersion || !editorDoc}
              onClick={() => setConfirmSaveOpen(true)}
            >
              {savingVersion ? 'Đang lưu phiên bản...' : 'Lưu thành phiên bản mới'}
            </button>
            <button type="button" className="cva-btn-secondary" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>

        {actionFeedback && (
          <div
            style={{
              padding: '10px 24px',
              background: '#f0fdf4',
              borderBottom: '1px solid #bbf7d0',
              color: '#065f46',
              fontSize: '13px',
              fontWeight: 600
            }}
          >
            {actionFeedback}
          </div>
        )}

        <div className="cva-mobile-tabs">
          <button
            type="button"
            className={`cva-tab-btn ${mobilePane === 'suggestions' ? 'active' : ''}`}
            onClick={() => setMobilePane('suggestions')}
          >
            Đề xuất AI ({recommendations.length})
          </button>
          <button
            type="button"
            className={`cva-tab-btn ${mobilePane === 'editor' ? 'active' : ''}`}
            onClick={() => setMobilePane('editor')}
          >
            Nội dung CV &amp; Xem trước
          </button>
        </div>

        {loading ? (
          <div className="cva-body">
            <div className="cva-skeleton" style={{ height: '72px', marginBottom: '16px' }} />
            <div className="cva-skeleton" style={{ height: '320px' }} />
          </div>
        ) : error ? (
          <div className="cva-body">
            <div className="cva-diff-before">{error}</div>
          </div>
        ) : (
          <div className="cva-split">
            {/* Left Pane: AI Report & Recommendations */}
            <div className={`cva-pane-left ${mobilePane !== 'suggestions' ? 'hidden-mobile' : ''}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className={leftTab === 'recommendations' ? 'cva-btn-primary' : 'cva-btn-secondary'}
                    onClick={() => setLeftTab('recommendations')}
                  >
                    Đề xuất ({recommendations.length})
                  </button>
                  {mode === 'GENERAL' && generalAnalysis && (
                    <button
                      type="button"
                      className={leftTab === 'report' ? 'cva-btn-primary' : 'cva-btn-secondary'}
                      onClick={() => setLeftTab('report')}
                    >
                      Báo cáo chất lượng ({generalAnalysis.overallQualityScore}/100)
                    </button>
                  )}
                </div>

                {leftTab === 'recommendations' && recommendations.length > 0 && (
                  <button
                    type="button"
                    className="cva-btn-secondary"
                    onClick={handleApplyBatchSafe}
                  >
                    Áp dụng các đề xuất hợp lệ
                  </button>
                )}
              </div>

              {mode === 'JOB' && jobOptimization && (
                <div className="cva-disclaimer-box">
                  <strong>Chiến lược tối ưu:</strong> {jobOptimization.optimizationSummary}
                </div>
              )}

              {leftTab === 'report' && generalAnalysis && (
                <div>
                  <div className="cva-score-hero">
                    <div style={{ fontSize: '12px', color: '#9ec4b7', fontWeight: 600 }}>
                      Điểm chất lượng trình bày CV
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800 }}>
                      {generalAnalysis.overallQualityScore}/100 ({generalAnalysis.qualityLevel})
                    </div>
                    <div style={{ fontSize: '13px', marginTop: '6px', lineHeight: 1.5 }}>
                      {generalAnalysis.executiveSummary}
                    </div>
                  </div>

                  <div className="cva-editor-section">
                    <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                      Điểm mạnh nổi bật
                    </h4>
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px' }}>
                      {generalAnalysis.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="cva-editor-section">
                    <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                      Điểm yếu &amp; Lỗi phát hiện
                    </h4>
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px' }}>
                      {generalAnalysis.weaknesses.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {leftTab === 'recommendations' &&
                recommendations.map((rec) => (
                  <RecommendationCard
                    key={rec.recommendationId}
                    recommendation={rec}
                    decision={decisionMap[rec.recommendationId]}
                    rewriting={rewritingRecId === rec.recommendationId}
                    onAccept={handleAccept}
                    onReject={handleReject}
                    onManualEdit={handleManualEdit}
                    onRequestRewrite={handleRequestRewrite}
                  />
                ))}
            </div>

            {/* Right Pane: Structured CV Editor */}
            <div className={`cva-pane-right ${mobilePane !== 'editor' ? 'hidden-mobile' : ''}`}>
              {editorDoc && (
                <StructuredCvEditor
                  document={editorDoc}
                  onChange={(nextDoc) => {
                    isDirtyRef.current = true;
                    setEditorDoc(nextDoc);
                  }}
                  lastDraftSavedAt={lastDraftSavedAt}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <AppDialogModal
        isOpen={confirmSaveOpen}
        mode="confirm"
        title="Xác nhận lưu phiên bản CV mới"
        message={`Hệ thống sẽ tạo phiên bản mới từ ${baseVersionId} và giữ nguyên CV gốc. Ghi chú thay đổi: "${changeSummaryInput}".`}
        confirmLabel="Xác nhận lưu"
        cancelLabel="Hủy"
        loading={savingVersion}
        onConfirm={executeSaveVersion}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </div>
  );
};

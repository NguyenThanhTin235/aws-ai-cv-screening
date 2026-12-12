import React, { useState } from 'react';
import { formatCvSection } from '../../utils/viLabels';
import type { RecommendationDecisionState, RecommendationItem } from '../../types';

interface RecommendationCardProps {
  recommendation: RecommendationItem;
  decision?: RecommendationDecisionState;
  onAccept: (rec: RecommendationItem, text: string, confirmed: boolean) => void;
  onReject: (rec: RecommendationItem) => void;
  onManualEdit: (rec: RecommendationItem, editedText: string, confirmed: boolean) => void;
  onRequestRewrite: (rec: RecommendationItem, instruction?: string) => Promise<void>;
  rewriting?: boolean;
}

const PRIORITY_LABEL: Record<string, string> = {
  CRITICAL: 'Ưu tiên rất cao',
  HIGH: 'Ưu tiên cao',
  MEDIUM: 'Ưu tiên trung bình',
  LOW: 'Ưu tiên thấp'
};

const CHANGE_TYPE_LABEL: Record<string, string> = {
  REWRITE: 'Cải thiện diễn đạt',
  REORDER: 'Sắp xếp thứ tự',
  HIGHLIGHT: 'Làm nổi bật',
  CLARIFY_MISSING_FACT: 'Cần xác nhận thông tin thực tế'
};

export const RecommendationCard: React.FC<RecommendationCardProps> = ({
  recommendation,
  decision,
  onAccept,
  onReject,
  onManualEdit,
  onRequestRewrite,
  rewriting = false
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draftText, setDraftText] = useState(
    decision?.editedText ?? recommendation.proposedContent
  );
  const [factConfirmed, setFactConfirmed] = useState(
    Boolean(decision?.candidateFactConfirmed)
  );
  const [rewriteNote, setRewriteNote] = useState('');
  const [showRewriteInput, setShowRewriteInput] = useState(false);

  const status = decision?.status || 'PENDING';
  const rewriteCount = decision?.rewriteCount || 0;
  const remainingRewrites = Math.max(0, 5 - rewriteCount);
  const needsConfirm = recommendation.requiresCandidateConfirmation;

  const cardClass =
    status === 'ACCEPTED' || status === 'EDITED'
      ? 'cva-rec-card accepted'
      : status === 'REJECTED'
      ? 'cva-rec-card rejected'
      : 'cva-rec-card';

  const statusLabel =
    status === 'ACCEPTED'
      ? 'Đã chấp nhận'
      : status === 'EDITED'
      ? 'Đã sửa và áp dụng'
      : status === 'REJECTED'
      ? 'Đã từ chối'
      : 'Chờ duyệt';

  return (
    <article className={cardClass}>
      <div className="cva-rec-meta">
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="cva-pill cva-pill-original">{formatCvSection(recommendation.section)}</span>
          <span
            className={`cva-pill ${
              recommendation.priority === 'CRITICAL' || recommendation.priority === 'HIGH'
                ? 'cva-pill-danger'
                : 'cva-pill-restored'
            }`}
          >
            {PRIORITY_LABEL[recommendation.priority] || recommendation.priority}
          </span>
          <span className="cva-pill cva-pill-job">
            {CHANGE_TYPE_LABEL[recommendation.changeType] || recommendation.changeType}
          </span>
        </div>
        <span
          className={`cva-pill ${
            status === 'ACCEPTED' || status === 'EDITED'
              ? 'cva-pill-general'
              : status === 'REJECTED'
              ? 'cva-pill-danger'
              : 'cva-pill-original'
          }`}
        >
          {statusLabel}
        </span>
      </div>

      {recommendation.matchedJobRequirement && (
        <div
          style={{
            fontSize: '12px',
            fontWeight: 600,
            color: 'var(--color-primary, #095744)',
            marginBottom: '8px'
          }}
        >
          Yêu cầu tuyển dụng tương ứng: {recommendation.matchedJobRequirement}
        </div>
      )}

      {recommendation.currentContent && (
        <div className="cva-diff-before">
          <strong>Nội dung hiện tại:</strong> {recommendation.currentContent}
        </div>
      )}

      {isEditing ? (
        <div style={{ marginBottom: '10px' }}>
          <label
            style={{
              display: 'block',
              fontSize: '12px',
              fontWeight: 700,
              marginBottom: '4px'
            }}
          >
            Chỉnh sửa nội dung áp dụng:
          </label>
          <textarea
            rows={3}
            className="cva-textarea"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
          />
          <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
            <button
              type="button"
              className="cva-btn-primary"
              disabled={needsConfirm && !factConfirmed}
              onClick={() => {
                onManualEdit(recommendation, draftText, factConfirmed);
                setIsEditing(false);
              }}
            >
              Lưu nội dung chỉnh sửa
            </button>
            <button
              type="button"
              className="cva-btn-secondary"
              onClick={() => {
                setDraftText(decision?.editedText ?? recommendation.proposedContent);
                setIsEditing(false);
              }}
            >
              Hủy chỉnh sửa
            </button>
          </div>
        </div>
      ) : (
        <div className="cva-diff-after">
          <strong>Đề xuất cải thiện:</strong> {decision?.editedText || recommendation.proposedContent}
        </div>
      )}

      <div className="cva-rationale">
        <strong>Lý do:</strong> {recommendation.rationale}
      </div>

      {(needsConfirm || recommendation.groundingWarning) && (
        <div className="cva-confirm-box">
          {recommendation.groundingWarning && (
            <div style={{ marginBottom: '6px', fontWeight: 600 }}>
              {recommendation.groundingWarning}
            </div>
          )}
          {recommendation.confirmationPrompt && (
            <div style={{ marginBottom: '8px' }}>{recommendation.confirmationPrompt}</div>
          )}
          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              cursor: 'pointer',
              fontWeight: 600
            }}
          >
            <input
              type="checkbox"
              checked={factConfirmed}
              onChange={(e) => setFactConfirmed(e.target.checked)}
              style={{ marginTop: '2px' }}
            />
            <span>
              Tôi xác nhận thông tin và số liệu trên là chính xác với kinh nghiệm thực tế của tôi.
            </span>
          </label>
        </div>
      )}

      {showRewriteInput && (
        <div style={{ marginBottom: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="cva-input"
            style={{ flex: 1, minWidth: '200px' }}
            placeholder="Nhập yêu cầu viết lại (ví dụ: ngắn gọn hơn, nhấn mạnh AWS)..."
            value={rewriteNote}
            onChange={(e) => setRewriteNote(e.target.value)}
          />
          <button
            type="button"
            className="cva-btn-primary"
            disabled={rewriting || remainingRewrites <= 0}
            onClick={async () => {
              await onRequestRewrite(recommendation, rewriteNote);
              setShowRewriteInput(false);
              setRewriteNote('');
            }}
          >
            {rewriting ? 'Đang viết lại...' : 'Gửi yêu cầu viết lại'}
          </button>
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          className="cva-btn-primary"
          disabled={needsConfirm && !factConfirmed}
          onClick={() =>
            onAccept(recommendation, decision?.editedText || recommendation.proposedContent, factConfirmed)
          }
        >
          Chấp nhận
        </button>
        <button
          type="button"
          className="cva-btn-secondary"
          onClick={() => onReject(recommendation)}
        >
          Từ chối
        </button>
        <button
          type="button"
          className="cva-btn-secondary"
          onClick={() => {
            setDraftText(decision?.editedText || recommendation.proposedContent);
            setIsEditing((v) => !v);
          }}
        >
          Sửa thủ công
        </button>
        <button
          type="button"
          className="cva-btn-secondary"
          disabled={rewriting || remainingRewrites <= 0}
          onClick={() => setShowRewriteInput((v) => !v)}
        >
          {remainingRewrites > 0
            ? `Yêu cầu viết lại (${remainingRewrites}/5)`
            : 'Đã hết lượt viết lại'}
        </button>
      </div>
    </article>
  );
};

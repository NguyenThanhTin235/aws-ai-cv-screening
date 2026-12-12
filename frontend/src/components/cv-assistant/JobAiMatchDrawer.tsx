import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { validateCvFile } from '../../utils/validators';
import { formatCvVersionType, formatMatchLevel } from '../../utils/viLabels';
import type {
  CandidateJobMatchResult,
  CvVaultItem,
  CvVersionItem
} from '../../types';

interface JobAiMatchDrawerProps {
  jobId: string;
  jobTitle: string;
  isOpen: boolean;
  onClose: () => void;
  onStartOptimize: (cv: CvVaultItem, versionId: string) => void;
  onProceedApply: (cv: CvVaultItem, versionId: string) => void;
}

export const JobAiMatchDrawer: React.FC<JobAiMatchDrawerProps> = ({
  jobId,
  jobTitle,
  isOpen,
  onClose,
  onStartOptimize,
  onProceedApply
}) => {
  const [loadingVault, setLoadingVault] = useState(true);
  const [vaultCvs, setVaultCvs] = useState<CvVaultItem[]>([]);
  const [selectedCvId, setSelectedCvId] = useState<string>('');
  const [versions, setVersions] = useState<CvVersionItem[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>('v0001');

  const [uploadingNew, setUploadingNew] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [matching, setMatching] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<CandidateJobMatchResult | null>(null);
  const [isStale, setIsStale] = useState(false);

  const loadVaultAndExistingMatch = async () => {
    setLoadingVault(true);
    setMatchError(null);
    try {
      const [cvs, existing] = await Promise.all([
        api.getMyCvs().catch(() => []),
        api.getJobCvMatch(jobId).catch(() => null)
      ]);
      const typedCvs: CvVaultItem[] = Array.isArray(cvs)
        ? cvs.map((c: any) => ({
            cvId: c.cvId || c.id,
            fileName: c.fileName || 'CV.pdf',
            fileSize: c.fileSize || 0,
            isDefault: Boolean(c.isDefault),
            parseStatus: c.parseStatus || 'READY',
            latestVersionId: c.latestVersionId || 'v0001',
            latestVersionNumber: c.latestVersionNumber || 1,
            uploadedAt: c.uploadedAt || new Date().toISOString()
          }))
        : [];
      setVaultCvs(typedCvs);

      if (existing?.match?.matchResult) {
        setSelectedCvId(existing.match.cvId);
        setSelectedVersionId(existing.match.versionId);
        setMatchResult(existing.match.matchResult);
        setIsStale(Boolean(existing.isStale));
      } else if (typedCvs.length > 0) {
        const def = typedCvs.find((c) => c.isDefault) || typedCvs[0];
        setSelectedCvId(def.cvId);
        setSelectedVersionId(def.latestVersionId || 'v0001');
      }
    } finally {
      setLoadingVault(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadVaultAndExistingMatch();
    }
  }, [isOpen, jobId]);

  useEffect(() => {
    if (!isOpen || !selectedCvId) return;
    api
      .getCvVersions(selectedCvId)
      .then((res) => {
        setVersions(res.versions || []);
        if (
          res.versions?.length > 0 &&
          !res.versions.some((v) => v.versionId === selectedVersionId)
        ) {
          setSelectedVersionId(res.versions[0].versionId);
        }
      })
      .catch(() => setVersions([]));
  }, [isOpen, selectedCvId]);

  if (!isOpen) return null;

  const selectedCv = vaultCvs.find((c) => c.cvId === selectedCvId) || vaultCvs[0];

  const handleRunMatch = async (forceRefresh = false) => {
    if (!selectedCvId) return;
    setMatching(true);
    setMatchError(null);
    try {
      const res = await api.matchCvWithJob(jobId, {
        cvId: selectedCvId,
        versionId: selectedVersionId,
        forceRefresh
      });
      setMatchResult(res.matchResult);
      setIsStale(Boolean(res.isStale));
    } catch (err: any) {
      setMatchError(err?.message || 'Không thể phân tích mức độ phù hợp CV với vị trí này.');
    } finally {
      setMatching(false);
    }
  };

  const handleQuickUploadCv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    const err = validateCvFile(file);
    if (err) {
      setUploadError(err);
      return;
    }
    setUploadError(null);
    setUploadingNew(true);
    setUploadProgress(10);
    try {
      const presigned = await api.requestVaultCvUploadUrl({
        fileName: file.name,
        fileType: 'PDF',
        fileSize: file.size
      });
      await api.uploadFileToS3WithProgress(presigned.uploadUrl, file, (pct) =>
        setUploadProgress(pct)
      );
      const saved = await api.saveCvToVault({
        fileName: file.name,
        fileSize: file.size,
        s3Key: presigned.s3Key,
        documentId: presigned.documentId,
        isDefault: vaultCvs.length === 0
      });
      await api.parseVaultCv(saved.cvId, 'v0001');
      await loadVaultAndExistingMatch();
      setSelectedCvId(saved.cvId);
      setSelectedVersionId('v0001');
    } catch (upErr: any) {
      setUploadError(upErr?.message || 'Không thể tải CV lên hệ thống.');
    } finally {
      setUploadingNew(false);
    }
  };

  return (
    <div className="cva-overlay-center" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="cva-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="cva-header">
          <div>
            <h2 className="cva-title">Khớp CV bằng AI</h2>
            <p className="cva-subtitle">Vị trí đánh giá: {jobTitle}</p>
          </div>
          <button type="button" className="cva-btn-secondary" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="cva-body">
          {loadingVault && (
            <div>
              <div className="cva-skeleton" style={{ height: '64px', marginBottom: '14px' }} />
              <div className="cva-skeleton" style={{ height: '200px' }} />
            </div>
          )}

          {!loadingVault && vaultCvs.length === 0 && (
            <div className="cva-editor-section">
              <h3 style={{ margin: '0 0 8px', fontSize: '15px' }}>
                Bạn chưa có CV nào trong Kho CV cá nhân
              </h3>
              <p style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '12px' }}>
                Hãy tải lên tệp CV định dạng PDF (tối đa 5MB) để AI phân tích mức độ phù hợp với vị trí này.
              </p>
              <label className="cva-btn-primary" style={{ display: 'inline-block', cursor: 'pointer' }}>
                <span>{uploadingNew ? 'Đang tải lên và bóc tách...' : 'Chọn tệp CV PDF từ máy tính'}</span>
                <input
                  type="file"
                  accept=".pdf"
                  style={{ display: 'none' }}
                  disabled={uploadingNew}
                  onChange={handleQuickUploadCv}
                />
              </label>
              {uploadingNew && (
                <div className="cva-progress-track">
                  <div className="cva-progress-fill" style={{ width: `${uploadProgress}%` }} />
                </div>
              )}
              {uploadError && <div className="cva-diff-before" style={{ marginTop: '10px' }}>{uploadError}</div>}
            </div>
          )}

          {!loadingVault && vaultCvs.length > 0 && (
            <div className="cva-editor-section">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                    Chọn CV trong Kho cá nhân
                  </label>
                  <select
                    className="cva-input"
                    value={selectedCvId}
                    onChange={(e) => {
                      setSelectedCvId(e.target.value);
                      setMatchResult(null);
                    }}
                  >
                    {vaultCvs.map((cv) => (
                      <option key={cv.cvId} value={cv.cvId}>
                        {cv.fileName} {cv.isDefault ? '(Mặc định)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                    Chọn phiên bản CV
                  </label>
                  <select
                    className="cva-input"
                    value={selectedVersionId}
                    onChange={(e) => {
                      setSelectedVersionId(e.target.value);
                      setMatchResult(null);
                    }}
                  >
                    {versions.length > 0 ? (
                      versions.map((v) => (
                        <option key={v.versionId} value={v.versionId}>
                          {v.versionId} - {formatCvVersionType(v.versionType)}
                        </option>
                      ))
                    ) : (
                      <option value="v0001">v0001 (Bản gốc)</option>
                    )}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="cva-btn-primary"
                  disabled={matching}
                  onClick={() => handleRunMatch(Boolean(matchResult))}
                >
                  {matching
                    ? 'Đang phân tích mức độ phù hợp...'
                    : matchResult
                    ? 'Phân tích lại'
                    : 'Đánh giá mức độ phù hợp'}
                </button>
              </div>
            </div>
          )}

          {matchError && <div className="cva-diff-before">{matchError}</div>}

          {matching && (
            <div className="cva-editor-section">
              <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                AI đang đối chiếu kỹ năng, kinh nghiệm và yêu cầu tuyển dụng...
              </div>
              <div className="cva-skeleton" style={{ height: '14px', width: '80%', marginBottom: '8px' }} />
              <div className="cva-skeleton" style={{ height: '14px', width: '60%' }} />
            </div>
          )}

          {!matching && matchResult && (
            <div>
              {isStale && (
                <div className="cva-confirm-box">
                  Tin tuyển dụng này đã được cập nhật sau lần phân tích trước. Bạn nên bấm Phân tích lại để có kết quả chính xác nhất.
                </div>
              )}

              <div className="cva-score-hero">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                  <div>
                    <div style={{ fontSize: '12px', color: '#9ec4b7', fontWeight: 600 }}>
                      Điểm mức độ phù hợp (Tham khảo)
                    </div>
                    <div style={{ fontSize: '30px', fontWeight: 800 }}>
                      {matchResult.matchingScore}/100
                    </div>
                  </div>
                  <span className="cva-pill cva-pill-general">{formatMatchLevel(matchResult.matchBand)}</span>
                </div>
                <div style={{ fontSize: '13px', marginTop: '8px', lineHeight: 1.5 }}>
                  {matchResult.overallExplanation}
                </div>
              </div>

              <div className="cva-disclaimer-box">{matchResult.disclaimer}</div>

              {/* 4-pillar score breakdown */}
              <div className="cva-editor-section">
                <h4 className="cva-editor-section-title" style={{ marginBottom: '10px' }}>
                  Chi tiết điểm theo nhóm tiêu chí
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '13px' }}>
                  <div>
                    Kỹ năng kỹ thuật: <strong>{matchResult.scoreBreakdown.technicalSkills.score}/{matchResult.scoreBreakdown.technicalSkills.maxScore}</strong>
                  </div>
                  <div>
                    Kinh nghiệm &amp; Dự án: <strong>{matchResult.scoreBreakdown.workExperienceAndProjects.score}/{matchResult.scoreBreakdown.workExperienceAndProjects.maxScore}</strong>
                  </div>
                  <div>
                    Học vấn &amp; Chứng chỉ: <strong>{matchResult.scoreBreakdown.educationAndCertifications.score}/{matchResult.scoreBreakdown.educationAndCertifications.maxScore}</strong>
                  </div>
                  <div>
                    Kỹ năng mềm &amp; Trình bày: <strong>{matchResult.scoreBreakdown.softSkillsAndPresentation.score}/{matchResult.scoreBreakdown.softSkillsAndPresentation.maxScore}</strong>
                  </div>
                </div>
              </div>

              {/* Matched & Missing Skills */}
              <div className="cva-editor-section">
                <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                  Kỹ năng đã đáp ứng ({matchResult.matchedSkills.length})
                </h4>
                <ul style={{ margin: '0 0 12px', paddingLeft: '18px', fontSize: '13px' }}>
                  {matchResult.matchedSkills.map((m, idx) => (
                    <li key={idx} style={{ marginBottom: '4px' }}>
                      <strong>{m.skill}</strong> ({m.requirementType === 'REQUIRED' ? 'Bắt buộc' : 'Ưu tiên'}): {m.evidenceNote}
                    </li>
                  ))}
                </ul>

                <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                  Kỹ năng còn thiếu hoặc chưa thể hiện ({matchResult.missingOrUnstatedSkills.length})
                </h4>
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px' }}>
                  {matchResult.missingOrUnstatedSkills.map((m, idx) => (
                    <li key={idx} style={{ marginBottom: '4px' }}>
                      <strong>{m.skill}</strong> ({m.requirementType === 'REQUIRED' ? 'Bắt buộc' : 'Ưu tiên'}): {m.gapAnalysis}
                    </li>
                  ))}
                </ul>
              </div>

              {matchResult.unmetRequirements.length > 0 && (
                <div className="cva-editor-section">
                  <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                    Yêu cầu chưa đáp ứng
                  </h4>
                  <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px' }}>
                    {matchResult.unmetRequirements.map((u, idx) => (
                      <li key={idx} style={{ marginBottom: '4px' }}>
                        <strong>{u.requirementText}</strong> ({u.isMandatory ? 'Bắt buộc' : 'Ưu tiên'}): {u.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="cva-editor-section">
                <h4 className="cva-editor-section-title" style={{ marginBottom: '8px' }}>
                  Điểm mạnh nên nhấn mạnh &amp; Nội dung cần cải thiện
                </h4>
                <ul style={{ margin: '0 0 8px', paddingLeft: '18px', fontSize: '13px' }}>
                  {matchResult.strengthsToHighlight.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
                <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', color: '#92400e' }}>
                  {matchResult.improvementAreas.map((a, idx) => (
                    <li key={idx}>{a}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>

        {matchResult && selectedCv && (
          <div className="cva-footer">
            <button
              type="button"
              className="cva-btn-secondary"
              onClick={() => onProceedApply(selectedCv, selectedVersionId)}
            >
              Ứng tuyển với phiên bản hiện tại
            </button>
            <button
              type="button"
              className="cva-btn-primary"
              onClick={() => onStartOptimize(selectedCv, selectedVersionId)}
            >
              Tối ưu CV cho công việc này
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

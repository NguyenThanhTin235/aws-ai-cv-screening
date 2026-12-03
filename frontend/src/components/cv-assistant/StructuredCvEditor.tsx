import React, { useState } from 'react';
import type { StructuredCvDocument } from '../../types';

interface StructuredCvEditorProps {
  document: StructuredCvDocument;
  onChange: (next: StructuredCvDocument) => void;
  lastDraftSavedAt?: string | null;
}

export const StructuredCvEditor: React.FC<StructuredCvEditorProps> = ({
  document: doc,
  onChange,
  lastDraftSavedAt
}) => {
  const [previewMode, setPreviewMode] = useState(false);

  const updateSummary = (content: string) => {
    onChange({
      ...doc,
      summary: { ...doc.summary, content }
    });
  };

  const updateWorkBullet = (expIdx: number, bulletIdx: number, text: string) => {
    const nextWork = doc.workExperience.map((item, idx) =>
      idx !== expIdx
        ? item
        : {
            ...item,
            bullets: item.bullets.map((b, bIdx) => (bIdx === bulletIdx ? { ...b, text } : b))
          }
    );
    onChange({ ...doc, workExperience: nextWork });
  };

  const moveWorkItem = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= doc.workExperience.length) return;
    const copy = [...doc.workExperience];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange({ ...doc, workExperience: copy });
  };

  const updateProjectBullet = (projIdx: number, bulletIdx: number, text: string) => {
    const nextProjects = doc.projects.map((item, idx) =>
      idx !== projIdx
        ? item
        : {
            ...item,
            bullets: item.bullets.map((b, bIdx) => (bIdx === bulletIdx ? { ...b, text } : b))
          }
    );
    onChange({ ...doc, projects: nextProjects });
  };

  const moveProjectItem = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= doc.projects.length) return;
    const copy = [...doc.projects];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange({ ...doc, projects: copy });
  };

  const updateSkillGroup = (groupIdx: number, rawCommaSeparated: string) => {
    const items = rawCommaSeparated
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextSkills = doc.skills.map((g, idx) => (idx === groupIdx ? { ...g, items } : g));
    onChange({ ...doc, skills: nextSkills });
  };

  const updateAchievement = (idx: number, text: string) => {
    const nextAch = doc.achievements.map((a, i) => (i === idx ? { ...a, text } : a));
    onChange({ ...doc, achievements: nextAch });
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '10px',
          marginBottom: '14px',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ fontSize: '12.5px', color: 'var(--muted, #636361)' }}>
          {lastDraftSavedAt
            ? `Đã lưu bản nháp tự động lúc ${new Date(lastDraftSavedAt).toLocaleTimeString('vi-VN')}`
            : 'Chế độ chỉnh sửa có cấu trúc (Human-in-the-loop)'}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className={!previewMode ? 'cva-btn-primary' : 'cva-btn-secondary'}
            onClick={() => setPreviewMode(false)}
          >
            Chỉnh sửa nội dung
          </button>
          <button
            type="button"
            className={previewMode ? 'cva-btn-primary' : 'cva-btn-secondary'}
            onClick={() => setPreviewMode(true)}
          >
            Xem trước bố cục A4
          </button>
        </div>
      </div>

      {previewMode ? (
        <div
          style={{
            border: '1px solid var(--border, #eaeaea)',
            borderRadius: '8px',
            padding: '28px',
            background: '#ffffff',
            lineHeight: 1.55,
            fontSize: '13.5px',
            color: '#1f201d'
          }}
        >
          <h2 style={{ margin: '0 0 4px', color: 'var(--color-primary, #095744)', fontSize: '20px' }}>
            {doc.personalInfo.fullName}
          </h2>
          {doc.personalInfo.headline && (
            <div style={{ fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
              {doc.personalInfo.headline}
            </div>
          )}
          <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '16px' }}>
            {[doc.personalInfo.email, doc.personalInfo.phone, doc.personalInfo.location]
              .filter(Boolean)
              .join(' | ')}
          </div>

          {doc.summary.content && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 4px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                TÓM TẮT CHUYÊN MÔN
              </h4>
              <p style={{ margin: 0 }}>{doc.summary.content}</p>
            </div>
          )}

          {doc.workExperience.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                KINH NGHIỆM LÀM VIỆC
              </h4>
              {doc.workExperience.map((exp) => (
                <div key={exp.itemId} style={{ marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>
                      {exp.role} — {exp.company}
                    </span>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>
                      {exp.startDate} - {exp.endDate}
                    </span>
                  </div>
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                    {exp.bullets.map((b) => (
                      <li key={b.blockId}>{b.text}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {doc.projects.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                DỰ ÁN TIÊU BIỂU
              </h4>
              {doc.projects.map((proj) => (
                <div key={proj.itemId} style={{ marginBottom: '10px' }}>
                  <div style={{ fontWeight: 700 }}>
                    {proj.name} {proj.role ? `(${proj.role})` : ''}
                  </div>
                  {proj.techStack.length > 0 && (
                    <div style={{ fontSize: '12px', color: '#475569', fontStyle: 'italic' }}>
                      Công nghệ: {proj.techStack.join(', ')}
                    </div>
                  )}
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px' }}>
                    {proj.bullets.map((b) => (
                      <li key={b.blockId}>{b.text}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {doc.skills.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                KỸ NĂNG CHUYÊN MÔN
              </h4>
              {doc.skills.map((sk) => (
                <div key={sk.groupId} style={{ marginBottom: '4px' }}>
                  <strong>{sk.category}:</strong> {sk.items.join(', ')}
                </div>
              ))}
            </div>
          )}

          {doc.education.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                HỌC VẤN
              </h4>
              {doc.education.map((edu) => (
                <div key={edu.itemId}>
                  {edu.institution} — {edu.degree} {edu.major ? `(${edu.major})` : ''}{' '}
                  {edu.graduationYear ? `· ${edu.graduationYear}` : ''}
                </div>
              ))}
            </div>
          )}

          {doc.certifications.length > 0 && (
            <div style={{ marginBottom: '14px' }}>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                CHỨNG CHỈ
              </h4>
              {doc.certifications.map((c) => (
                <div key={c.itemId}>
                  {c.name} — {c.issuer} {c.issueDate ? `(${c.issueDate})` : ''}
                </div>
              ))}
            </div>
          )}

          {doc.achievements.length > 0 && (
            <div>
              <h4 style={{ margin: '0 0 6px', color: 'var(--color-primary, #095744)', borderBottom: '1px solid #e2e8f0', paddingBottom: '3px' }}>
                THÀNH TÍCH
              </h4>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {doc.achievements.map((a) => (
                  <li key={a.blockId}>{a.text}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* Professional Summary */}
          <div className="cva-editor-section">
            <div className="cva-editor-section-header">
              <h4 className="cva-editor-section-title">Tóm tắt chuyên môn (Professional Summary)</h4>
            </div>
            <textarea
              rows={3}
              className="cva-textarea"
              value={doc.summary.content}
              onChange={(e) => updateSummary(e.target.value)}
            />
          </div>

          {/* Work Experience */}
          <div className="cva-editor-section">
            <div className="cva-editor-section-header">
              <h4 className="cva-editor-section-title">Kinh nghiệm làm việc ({doc.workExperience.length})</h4>
            </div>
            {doc.workExperience.map((exp, expIdx) => (
              <div
                key={exp.itemId}
                style={{
                  padding: '10px 12px',
                  border: '1px solid var(--rule, #f3f3f3)',
                  borderRadius: '6px',
                  marginBottom: '10px',
                  background: '#fafafa'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    marginBottom: '8px',
                    flexWrap: 'wrap'
                  }}
                >
                  <strong style={{ fontSize: '13.5px' }}>
                    {exp.role} — {exp.company} ({exp.startDate} - {exp.endDate})
                  </strong>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="cva-btn-secondary"
                      disabled={expIdx === 0}
                      onClick={() => moveWorkItem(expIdx, -1)}
                    >
                      Chuyển lên
                    </button>
                    <button
                      type="button"
                      className="cva-btn-secondary"
                      disabled={expIdx === doc.workExperience.length - 1}
                      onClick={() => moveWorkItem(expIdx, 1)}
                    >
                      Chuyển xuống
                    </button>
                  </div>
                </div>
                {exp.bullets.map((b, bIdx) => (
                  <div key={b.blockId} style={{ marginBottom: '6px' }}>
                    <textarea
                      rows={2}
                      className="cva-textarea"
                      value={b.text}
                      onChange={(e) => updateWorkBullet(expIdx, bIdx, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Projects */}
          {doc.projects.length > 0 && (
            <div className="cva-editor-section">
              <div className="cva-editor-section-header">
                <h4 className="cva-editor-section-title">Dự án tiêu biểu ({doc.projects.length})</h4>
              </div>
              {doc.projects.map((proj, projIdx) => (
                <div
                  key={proj.itemId}
                  style={{
                    padding: '10px 12px',
                    border: '1px solid var(--rule, #f3f3f3)',
                    borderRadius: '6px',
                    marginBottom: '10px',
                    background: '#fafafa'
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '8px',
                      marginBottom: '8px',
                      flexWrap: 'wrap'
                    }}
                  >
                    <strong style={{ fontSize: '13.5px' }}>{proj.name}</strong>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="cva-btn-secondary"
                        disabled={projIdx === 0}
                        onClick={() => moveProjectItem(projIdx, -1)}
                      >
                        Chuyển lên
                      </button>
                      <button
                        type="button"
                        className="cva-btn-secondary"
                        disabled={projIdx === doc.projects.length - 1}
                        onClick={() => moveProjectItem(projIdx, 1)}
                      >
                        Chuyển xuống
                      </button>
                    </div>
                  </div>
                  {proj.bullets.map((b, bIdx) => (
                    <div key={b.blockId} style={{ marginBottom: '6px' }}>
                      <textarea
                        rows={2}
                        className="cva-textarea"
                        value={b.text}
                        onChange={(e) => updateProjectBullet(projIdx, bIdx, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Technical Skills */}
          <div className="cva-editor-section">
            <div className="cva-editor-section-header">
              <h4 className="cva-editor-section-title">Kỹ năng chuyên môn</h4>
            </div>
            {doc.skills.map((sk, idx) => (
              <div key={sk.groupId} style={{ marginBottom: '8px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, marginBottom: '4px' }}>
                  {sk.category} (phân tách bằng dấu phẩy)
                </label>
                <input
                  type="text"
                  className="cva-input"
                  value={sk.items.join(', ')}
                  onChange={(e) => updateSkillGroup(idx, e.target.value)}
                />
              </div>
            ))}
          </div>

          {/* Achievements */}
          {doc.achievements.length > 0 && (
            <div className="cva-editor-section">
              <div className="cva-editor-section-header">
                <h4 className="cva-editor-section-title">Thành tích</h4>
              </div>
              {doc.achievements.map((ach, idx) => (
                <div key={ach.blockId} style={{ marginBottom: '6px' }}>
                  <input
                    type="text"
                    className="cva-input"
                    value={ach.text}
                    onChange={(e) => updateAchievement(idx, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

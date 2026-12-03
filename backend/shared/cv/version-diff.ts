import type {
  RecommendationItem,
  StructuredCvDocument
} from '../ai/cv-assistant-schema.js';

export interface DiffBlockChange {
  blockId: string;
  status: 'ADDED' | 'MODIFIED' | 'REMOVED' | 'UNCHANGED';
  before?: string;
  after?: string;
}

export interface DiffSectionResult {
  section: string;
  label: string;
  changes: DiffBlockChange[];
}

export interface CvComparisonResult {
  summary: {
    addedCount: number;
    modifiedCount: number;
    removedCount: number;
    unchangedCount: number;
  };
  sections: DiffSectionResult[];
}

export function applyRecommendationToDocument(
  sourceDoc: StructuredCvDocument,
  rec: RecommendationItem,
  contentToApply: string
): StructuredCvDocument {
  const doc: StructuredCvDocument = JSON.parse(JSON.stringify(sourceDoc));
  const text = contentToApply.trim();
  if (!text) return doc;

  if (rec.section === 'SUMMARY') {
    doc.summary = {
      blockId: doc.summary?.blockId || 'sum_01',
      content: text
    };
    return doc;
  }

  if (rec.section === 'WORK_EXPERIENCE') {
    for (const exp of doc.workExperience) {
      const bullet = exp.bullets.find((b) => b.blockId === rec.targetBlockId);
      if (bullet) {
        bullet.text = text;
        return doc;
      }
    }
    if (doc.workExperience.length > 0 && rec.changeType === 'CLARIFY_MISSING_FACT') {
      const first = doc.workExperience[0];
      first.bullets.push({
        blockId: `${first.itemId}_b${String(first.bullets.length + 1).padStart(2, '0')}`,
        text
      });
    }
    return doc;
  }

  if (rec.section === 'PROJECTS') {
    for (const proj of doc.projects) {
      const bullet = proj.bullets.find((b) => b.blockId === rec.targetBlockId);
      if (bullet) {
        bullet.text = text;
        return doc;
      }
    }
    if (doc.projects.length > 0 && rec.changeType === 'CLARIFY_MISSING_FACT') {
      const first = doc.projects[0];
      first.bullets.push({
        blockId: `${first.itemId}_b${String(first.bullets.length + 1).padStart(2, '0')}`,
        text
      });
    }
    return doc;
  }

  if (rec.section === 'SKILLS') {
    const items = text
      .split(/[,;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const group = doc.skills.find((g) => g.groupId === rec.targetBlockId);
    if (group) {
      group.items = Array.from(new Set(items));
    } else if (doc.skills.length > 0) {
      doc.skills[0].items = Array.from(new Set([...doc.skills[0].items, ...items]));
    } else {
      doc.skills.push({
        groupId: 'sk_01',
        category: 'Kỹ năng chuyên môn',
        items: Array.from(new Set(items))
      });
    }
    return doc;
  }

  if (rec.section === 'ACHIEVEMENTS') {
    const ach = doc.achievements.find((a) => a.blockId === rec.targetBlockId);
    if (ach) {
      ach.text = text;
    } else {
      doc.achievements.push({
        blockId: `ach_${String(doc.achievements.length + 1).padStart(2, '0')}`,
        text
      });
    }
    return doc;
  }

  return doc;
}

function flattenSectionBlocks(doc: StructuredCvDocument): Record<string, Array<{ id: string; text: string }>> {
  const workBlocks: Array<{ id: string; text: string }> = [];
  for (const exp of doc.workExperience || []) {
    workBlocks.push({
      id: exp.itemId,
      text: `${exp.role} - ${exp.company} (${exp.startDate} - ${exp.endDate})`
    });
    for (const b of exp.bullets || []) {
      workBlocks.push({ id: b.blockId, text: b.text });
    }
  }

  const projectBlocks: Array<{ id: string; text: string }> = [];
  for (const proj of doc.projects || []) {
    projectBlocks.push({
      id: proj.itemId,
      text: `${proj.name}${proj.techStack?.length ? ` (${proj.techStack.join(', ')})` : ''}`
    });
    for (const b of proj.bullets || []) {
      projectBlocks.push({ id: b.blockId, text: b.text });
    }
  }

  return {
    SUMMARY: doc.summary?.content
      ? [{ id: doc.summary.blockId || 'sum_01', text: doc.summary.content }]
      : [],
    WORK_EXPERIENCE: workBlocks,
    PROJECTS: projectBlocks,
    SKILLS: (doc.skills || []).map((g) => ({
      id: g.groupId,
      text: `${g.category}: ${g.items.join(', ')}`
    })),
    EDUCATION: (doc.education || []).map((e) => ({
      id: e.itemId,
      text: `${e.institution} - ${e.degree}${e.major ? ` (${e.major})` : ''}`
    })),
    CERTIFICATIONS: (doc.certifications || []).map((c) => ({
      id: c.itemId,
      text: `${c.name} - ${c.issuer}`
    })),
    ACHIEVEMENTS: (doc.achievements || []).map((a) => ({
      id: a.blockId,
      text: a.text
    }))
  };
}

const SECTION_LABELS: Record<string, string> = {
  SUMMARY: 'Tóm tắt chuyên môn',
  WORK_EXPERIENCE: 'Kinh nghiệm làm việc',
  PROJECTS: 'Dự án tiêu biểu',
  SKILLS: 'Kỹ năng chuyên môn',
  EDUCATION: 'Học vấn',
  CERTIFICATIONS: 'Chứng chỉ',
  ACHIEVEMENTS: 'Thành tích'
};

export function compareStructuredCvs(
  fromDoc: StructuredCvDocument,
  toDoc: StructuredCvDocument
): CvComparisonResult {
  const fromMap = flattenSectionBlocks(fromDoc);
  const toMap = flattenSectionBlocks(toDoc);

  let addedCount = 0;
  let modifiedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  const sections: DiffSectionResult[] = [];

  for (const section of Object.keys(SECTION_LABELS)) {
    const fromBlocks = fromMap[section] || [];
    const toBlocks = toMap[section] || [];
    const fromById = new Map(fromBlocks.map((b) => [b.id, b.text]));
    const toById = new Map(toBlocks.map((b) => [b.id, b.text]));

    const changes: DiffBlockChange[] = [];

    for (const tb of toBlocks) {
      if (!fromById.has(tb.id)) {
        addedCount += 1;
        changes.push({ blockId: tb.id, status: 'ADDED', after: tb.text });
      } else {
        const beforeText = fromById.get(tb.id)!;
        if (beforeText.trim() !== tb.text.trim()) {
          modifiedCount += 1;
          changes.push({
            blockId: tb.id,
            status: 'MODIFIED',
            before: beforeText,
            after: tb.text
          });
        } else {
          unchangedCount += 1;
          changes.push({
            blockId: tb.id,
            status: 'UNCHANGED',
            before: beforeText,
            after: tb.text
          });
        }
      }
    }

    for (const fb of fromBlocks) {
      if (!toById.has(fb.id)) {
        removedCount += 1;
        changes.push({ blockId: fb.id, status: 'REMOVED', before: fb.text });
      }
    }

    if (changes.length > 0) {
      sections.push({
        section,
        label: SECTION_LABELS[section] || section,
        changes
      });
    }
  }

  return {
    summary: { addedCount, modifiedCount, removedCount, unchangedCount },
    sections
  };
}

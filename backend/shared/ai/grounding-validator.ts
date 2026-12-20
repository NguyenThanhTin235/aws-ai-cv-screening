import type {
  RecommendationItem,
  StructuredCvDocument
} from './cv-assistant-schema.js';

const PLACEHOLDER_REGEX =
  /\[(?:Điền|Nhập|Bổ sung|Thêm|Ví dụ|Fill|Enter|Insert|X%|N\+|[^\]]*\.\.\.)[^\]]*\]/gi;

const METRIC_REGEX =
  /\b\d+(?:[.,]\d+)?\s*(?:%|(?:x|ms|s|rps|req\/s|users|người dùng|triệu|tỷ|usd|vnđ|vnd)\b)/gi;

const TECH_ENTITY_REGEX =
  /\b(?:AWS|GCP|Azure|Kubernetes|K8s|Terraform|CDK|Docker|Kafka|Redis|GraphQL|Golang|Rust|Python|Java|TypeScript|JavaScript|React|Next\.js|Vue|Angular|PostgreSQL|MySQL|MongoDB|DynamoDB|SQS|SNS|Lambda|Textract|Bedrock|CI\/CD|Jenkins|GitLab|GitHub Actions|PMP|CKA|CISSP)\b/gi;

export function hasUnfilledPlaceholders(text: string): boolean {
  PLACEHOLDER_REGEX.lastIndex = 0;
  return PLACEHOLDER_REGEX.test(text || '');
}

export function collectDocumentBlockIds(doc: StructuredCvDocument): Set<string> {
  const ids = new Set<string>(['STRUCTURE']);
  if (doc.summary?.blockId) ids.add(doc.summary.blockId);

  for (const exp of doc.workExperience || []) {
    ids.add(exp.itemId);
    for (const b of exp.bullets || []) {
      ids.add(b.blockId);
    }
  }
  for (const proj of doc.projects || []) {
    ids.add(proj.itemId);
    for (const b of proj.bullets || []) {
      ids.add(b.blockId);
    }
  }
  for (const sk of doc.skills || []) {
    ids.add(sk.groupId);
  }
  for (const edu of doc.education || []) {
    ids.add(edu.itemId);
  }
  for (const cert of doc.certifications || []) {
    ids.add(cert.itemId);
  }
  for (const ach of doc.achievements || []) {
    ids.add(ach.blockId);
  }
  return ids;
}

export function buildDocumentCorpusText(doc: StructuredCvDocument): string {
  const parts: string[] = [
    doc.personalInfo?.headline || '',
    doc.summary?.content || ''
  ];
  for (const exp of doc.workExperience || []) {
    parts.push(exp.company, exp.role, ...(exp.bullets || []).map((b) => b.text));
  }
  for (const proj of doc.projects || []) {
    parts.push(proj.name, proj.role || '', ...(proj.techStack || []), ...(proj.bullets || []).map((b) => b.text));
  }
  for (const sk of doc.skills || []) {
    parts.push(sk.category, ...(sk.items || []));
  }
  for (const edu of doc.education || []) {
    parts.push(edu.institution, edu.degree, edu.major || '');
  }
  for (const cert of doc.certifications || []) {
    parts.push(cert.name, cert.issuer);
  }
  for (const ach of doc.achievements || []) {
    parts.push(ach.text);
  }
  return parts.filter(Boolean).join('\n');
}

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function corpusContainsToken(corpusLower: string, token: string, isMetric = false): boolean {
  const norm = normalizeToken(token);
  if (!norm) return true;
  const escaped = escapeRegExp(norm).replace(/\s+/g, '\\s+');
  const pattern = isMetric
    ? new RegExp(`(?<![a-z0-9.,])${escaped}(?![a-z0-9%])`, 'i')
    : new RegExp(`(?<![a-z0-9_+#.])${escaped}(?![a-z0-9_+#.])`, 'i');
  return pattern.test(corpusLower);
}

/**
 * Deterministic post-LLM anti-hallucination validator.
 * Flags or downgrades any proposal introducing metrics or technical skills absent from sourceDoc.
 */
export function validateAndSanitizeRecommendations(
  sourceDoc: StructuredCvDocument,
  recommendations: RecommendationItem[]
): RecommendationItem[] {
  const validIds = collectDocumentBlockIds(sourceDoc);
  const corpusLower = buildDocumentCorpusText(sourceDoc).toLowerCase();

  return (recommendations || []).map((rec) => {
    const next: RecommendationItem = { ...rec };
    const warnings: string[] = [];

    // 1. Validate targetBlockId grounding
    if (!validIds.has(next.targetBlockId) && next.changeType !== 'CLARIFY_MISSING_FACT') {
      next.changeType = 'CLARIFY_MISSING_FACT';
      next.requiresCandidateConfirmation = true;
      warnings.push('Mã phần tử mục tiêu không khớp trực tiếp với CV gốc, cần ứng viên xác nhận vị trí áp dụng.');
    }

    // 2. Check unfilled placeholders
    if (hasUnfilledPlaceholders(next.proposedContent)) {
      next.requiresCandidateConfirmation = true;
    }

    // 3. Detect newly invented quantitative metrics outside [...] placeholders
    const strippedProposed = next.proposedContent.replace(PLACEHOLDER_REGEX, ' ');
    const proposedMetrics = strippedProposed.match(METRIC_REGEX) || [];
    const inventedMetrics = proposedMetrics.filter(
      (m) => !corpusContainsToken(corpusLower, m, true)
    );
    if (inventedMetrics.length > 0) {
      next.changeType = 'CLARIFY_MISSING_FACT';
      next.requiresCandidateConfirmation = true;
      warnings.push(
        `Phát hiện số liệu định lượng chưa có trong CV gốc (${Array.from(new Set(inventedMetrics)).join(', ')}). Vui lòng xác nhận hoặc thay bằng số liệu thực tế.`
      );
    }

    // 4. Detect newly introduced technical entities absent from sourceDoc
    const proposedTechs = strippedProposed.match(TECH_ENTITY_REGEX) || [];
    const unverifiedTechs = proposedTechs.filter(
      (t) => !corpusContainsToken(corpusLower, t, false)
    );
    if (unverifiedTechs.length > 0) {
      next.changeType = 'CLARIFY_MISSING_FACT';
      next.requiresCandidateConfirmation = true;
      warnings.push(
        `Phát hiện kỹ năng/công nghệ chưa có trong CV gốc (${Array.from(new Set(unverifiedTechs)).join(', ')}). Chỉ áp dụng nếu bạn thực sự có kinh nghiệm này.`
      );
    }

    if (warnings.length > 0) {
      next.groundingWarning = warnings.join(' ');
      if (!next.confirmationPrompt) {
        next.confirmationPrompt =
          'Vui lòng xác nhận thông tin bổ sung này là chính xác với kinh nghiệm thực tế của bạn trước khi đưa vào CV.';
      }
    }

    return next;
  });
}

export function validateSingleRewriteFidelity(
  sourceDoc: StructuredCvDocument,
  proposedContent: string,
  originalRequiresConfirmation: boolean
): {
  proposedContent: string;
  requiresCandidateConfirmation: boolean;
  groundingWarning?: string;
} {
  const [checked] = validateAndSanitizeRecommendations(sourceDoc, [
    {
      recommendationId: 'single_check',
      section: 'SUMMARY',
      targetBlockId: sourceDoc.summary?.blockId || 'sum_01',
      changeType: 'REWRITE',
      priority: 'MEDIUM',
      currentContent: '',
      proposedContent,
      rationale: 'Kiểm tra tính trung thực nội dung viết lại.',
      requiresCandidateConfirmation: originalRequiresConfirmation,
      groundingEvidenceBlockIds: []
    }
  ]);

  return {
    proposedContent: checked.proposedContent,
    requiresCandidateConfirmation: checked.requiresCandidateConfirmation,
    groundingWarning: checked.groundingWarning
  };
}

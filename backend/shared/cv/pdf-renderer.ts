import crypto from 'node:crypto';
import type { StructuredCvDocument } from '../ai/cv-assistant-schema.js';
import { redactPii } from '../ai/pii-redactor.js';

let cachedPdfMake: { createPdf: (def: unknown) => { getBuffer: (cb: (buf: Uint8Array | Buffer) => void) => void } } | null = null;

function getPdfMake() {
  if (cachedPdfMake) return cachedPdfMake;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pdfMakeModule = require('pdfmake/build/pdfmake.js');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pdfFontsModule = require('pdfmake/build/vfs_fonts.js');

  const resolvedPdfMake = (pdfMakeModule && pdfMakeModule.default) || pdfMakeModule;
  const vfs =
    (pdfFontsModule && pdfFontsModule.pdfMake && pdfFontsModule.pdfMake.vfs) ||
    (pdfFontsModule && pdfFontsModule.default && pdfFontsModule.default.pdfMake && pdfFontsModule.default.pdfMake.vfs) ||
    (pdfFontsModule && pdfFontsModule.vfs) ||
    pdfFontsModule;

  if (resolvedPdfMake && vfs) {
    resolvedPdfMake.vfs = vfs;
  }
  cachedPdfMake = resolvedPdfMake;
  return resolvedPdfMake;
}

export interface RealCandidateIdentity {
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
}

export interface RenderedCvPdfResult {
  buffer: Buffer;
  sha256Hash: string;
  sanitizedPlainText: string;
}

function isRedactedPlaceholder(val?: string): boolean {
  if (!val) return true;
  return /\[(?:CANDIDATE_NAME|EMAIL_REDACTED|PHONE_REDACTED|ADDRESS_REDACTED|PROFILE_URL_REDACTED)\]/i.test(
    val
  );
}

export function buildPlainTextFromStructuredCv(doc: StructuredCvDocument): string {
  const lines: string[] = [];
  lines.push(doc.personalInfo.fullName);
  if (doc.personalInfo.headline) lines.push(doc.personalInfo.headline);
  if (doc.personalInfo.location) lines.push(doc.personalInfo.location);

  if (doc.summary?.content) {
    lines.push('', 'PROFESSIONAL SUMMARY', doc.summary.content);
  }

  if (doc.workExperience.length > 0) {
    lines.push('', 'WORK EXPERIENCE');
    for (const exp of doc.workExperience) {
      lines.push(`${exp.role} - ${exp.company} (${exp.startDate} - ${exp.endDate})`);
      for (const b of exp.bullets) {
        lines.push(`- ${b.text}`);
      }
    }
  }

  if (doc.projects.length > 0) {
    lines.push('', 'PROJECTS');
    for (const p of doc.projects) {
      lines.push(`${p.name}${p.role ? ` (${p.role})` : ''}${p.techStack.length ? ` | ${p.techStack.join(', ')}` : ''}`);
      for (const b of p.bullets) {
        lines.push(`- ${b.text}`);
      }
    }
  }

  if (doc.skills.length > 0) {
    lines.push('', 'SKILLS');
    for (const sk of doc.skills) {
      lines.push(`${sk.category}: ${sk.items.join(', ')}`);
    }
  }

  if (doc.education.length > 0) {
    lines.push('', 'EDUCATION');
    for (const edu of doc.education) {
      lines.push(
        `${edu.institution} - ${edu.degree}${edu.major ? ` (${edu.major})` : ''}${edu.graduationYear ? ` - ${edu.graduationYear}` : ''}`
      );
    }
  }

  if (doc.certifications.length > 0) {
    lines.push('', 'CERTIFICATIONS');
    for (const c of doc.certifications) {
      lines.push(`${c.name} - ${c.issuer}${c.issueDate ? ` (${c.issueDate})` : ''}`);
    }
  }

  if (doc.achievements.length > 0) {
    lines.push('', 'ACHIEVEMENTS');
    for (const a of doc.achievements) {
      lines.push(`- ${a.text}`);
    }
  }

  return lines.join('\n');
}

/**
 * Render a StructuredCvDocument into a clean, ATS-compatible A4 PDF Buffer
 * with full Vietnamese Unicode support (Roboto TTF via pdfmake vfs_fonts).
 */
export async function renderStructuredCvToPdfBuffer(
  doc: StructuredCvDocument,
  realIdentity?: RealCandidateIdentity
): Promise<RenderedCvPdfResult> {
  const displayName =
    realIdentity?.fullName && isRedactedPlaceholder(doc.personalInfo.fullName)
      ? realIdentity.fullName
      : !isRedactedPlaceholder(doc.personalInfo.fullName)
      ? doc.personalInfo.fullName
      : realIdentity?.fullName || 'Ứng viên';

  const displayEmail =
    realIdentity?.email && isRedactedPlaceholder(doc.personalInfo.email)
      ? realIdentity.email
      : !isRedactedPlaceholder(doc.personalInfo.email)
      ? doc.personalInfo.email
      : realIdentity?.email || '';

  const displayPhone =
    realIdentity?.phone && isRedactedPlaceholder(doc.personalInfo.phone)
      ? realIdentity.phone
      : !isRedactedPlaceholder(doc.personalInfo.phone)
      ? doc.personalInfo.phone
      : realIdentity?.phone || '';

  const displayLocation =
    realIdentity?.location && isRedactedPlaceholder(doc.personalInfo.location)
      ? realIdentity.location
      : !isRedactedPlaceholder(doc.personalInfo.location)
      ? doc.personalInfo.location
      : realIdentity?.location || '';

  const contactParts = [displayEmail, displayPhone, displayLocation].filter(Boolean);
  for (const link of doc.personalInfo.links || []) {
    if (link.url && !isRedactedPlaceholder(link.url)) {
      contactParts.push(`${link.label}: ${link.url}`);
    }
  }

  const content: Array<Record<string, unknown>> = [
    { text: displayName, style: 'headerName' }
  ];

  if (doc.personalInfo.headline) {
    content.push({ text: doc.personalInfo.headline, style: 'headerHeadline' });
  }
  if (contactParts.length > 0) {
    content.push({ text: contactParts.join('  |  '), style: 'contactLine' });
  }

  const pushSectionTitle = (title: string) => {
    content.push({
      text: title,
      style: 'sectionTitle'
    });
  };

  if (doc.summary?.content) {
    pushSectionTitle('TÓM TẮT CHUYÊN MÔN');
    content.push({ text: doc.summary.content, style: 'bodyText' });
  }

  if (doc.workExperience.length > 0) {
    pushSectionTitle('KINH NGHIỆM LÀM VIỆC');
    for (const exp of doc.workExperience) {
      content.push({
        columns: [
          { text: `${exp.role} — ${exp.company}`, style: 'itemTitle', width: '*' },
          { text: `${exp.startDate} - ${exp.endDate}`, style: 'itemDate', width: 'auto' }
        ],
        margin: [0, 4, 0, 2]
      });
      if (exp.bullets.length > 0) {
        content.push({
          ul: exp.bullets.map((b) => b.text),
          style: 'bulletList'
        });
      }
    }
  }

  if (doc.projects.length > 0) {
    pushSectionTitle('DỰ ÁN TIÊU BIỂU');
    for (const proj of doc.projects) {
      content.push({
        columns: [
          { text: `${proj.name}${proj.role ? ` (${proj.role})` : ''}`, style: 'itemTitle', width: '*' },
          { text: proj.period || '', style: 'itemDate', width: 'auto' }
        ],
        margin: [0, 4, 0, 2]
      });
      if (proj.techStack.length > 0) {
        content.push({
          text: `Công nghệ: ${proj.techStack.join(', ')}`,
          style: 'metaLine'
        });
      }
      if (proj.bullets.length > 0) {
        content.push({
          ul: proj.bullets.map((b) => b.text),
          style: 'bulletList'
        });
      }
    }
  }

  if (doc.skills.length > 0) {
    pushSectionTitle('KỸ NĂNG CHUYÊN MÔN');
    for (const sk of doc.skills) {
      content.push({
        text: [
          { text: `${sk.category}: `, bold: true },
          { text: sk.items.join(', ') }
        ],
        style: 'bodyText',
        margin: [0, 2, 0, 2]
      });
    }
  }

  if (doc.education.length > 0) {
    pushSectionTitle('HỌC VẤN');
    for (const edu of doc.education) {
      const line = `${edu.institution} — ${edu.degree}${edu.major ? ` (${edu.major})` : ''}${edu.graduationYear ? ` · ${edu.graduationYear}` : ''}${edu.gpa ? ` · GPA: ${edu.gpa}` : ''}`;
      content.push({ text: line, style: 'bodyText', margin: [0, 2, 0, 2] });
    }
  }

  if (doc.certifications.length > 0) {
    pushSectionTitle('CHỨNG CHỈ');
    for (const cert of doc.certifications) {
      content.push({
        text: `${cert.name} — ${cert.issuer}${cert.issueDate ? ` (${cert.issueDate})` : ''}`,
        style: 'bodyText',
        margin: [0, 2, 0, 2]
      });
    }
  }

  if (doc.achievements.length > 0) {
    pushSectionTitle('THÀNH TÍCH');
    content.push({
      ul: doc.achievements.map((a) => a.text),
      style: 'bulletList'
    });
  }

  const docDefinition = {
    pageSize: 'A4',
    pageMargins: [36, 34, 36, 34],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 10,
      lineHeight: 1.35,
      color: '#1f201d'
    },
    styles: {
      headerName: { fontSize: 18, bold: true, color: '#095744', margin: [0, 0, 0, 2] },
      headerHeadline: { fontSize: 11, bold: true, color: '#334155', margin: [0, 0, 0, 4] },
      contactLine: { fontSize: 9, color: '#475569', margin: [0, 0, 0, 8] },
      sectionTitle: {
        fontSize: 11,
        bold: true,
        color: '#095744',
        margin: [0, 10, 0, 4],
        decoration: 'underline'
      },
      itemTitle: { fontSize: 10.5, bold: true, color: '#0f172a' },
      itemDate: { fontSize: 9, color: '#64748b', alignment: 'right' },
      metaLine: { fontSize: 9, italics: true, color: '#475569', margin: [0, 0, 0, 2] },
      bodyText: { fontSize: 9.8, color: '#1e293b', margin: [0, 1, 0, 3] },
      bulletList: { fontSize: 9.8, color: '#1e293b', margin: [8, 0, 0, 4] }
    },
    content
  };

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    try {
      const pdfMakeInstance = getPdfMake();
      const pdfDoc = pdfMakeInstance.createPdf(docDefinition);
      pdfDoc.getBuffer((result: Uint8Array | Buffer) => {
        resolve(Buffer.from(result));
      });
    } catch (err) {
      reject(err);
    }
  });

  const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const rawPlainText = buildPlainTextFromStructuredCv(doc);
  const redacted = redactPii(rawPlainText, {
    candidateName: realIdentity?.fullName,
    email: realIdentity?.email,
    phone: realIdentity?.phone
  });

  return {
    buffer,
    sha256Hash,
    sanitizedPlainText: redacted.text
  };
}

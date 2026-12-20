export interface PiiRedactionContext {
  candidateName?: string;
  email?: string;
  phone?: string;
}

export interface PiiRedactionResult {
  text: string;
  counts: {
    email: number;
    phone: number;
    profileUrl: number;
    address: number;
    candidateName: number;
  };
}

function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Redact PII in-memory before sending CV text to Amazon Bedrock.
 */
export function redactPii(rawText: string, ctx: PiiRedactionContext = {}): PiiRedactionResult {
  let text = rawText || '';
  const counts = {
    email: 0,
    phone: 0,
    profileUrl: 0,
    address: 0,
    candidateName: 0
  };

  // 1. Emails
  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  text = text.replace(emailRegex, () => {
    counts.email += 1;
    return '[EMAIL_REDACTED]';
  });
  if (ctx.email && ctx.email.includes('@')) {
    const exactEmail = new RegExp(escapeRegex(ctx.email.trim()), 'gi');
    text = text.replace(exactEmail, () => {
      counts.email += 1;
      return '[EMAIL_REDACTED]';
    });
  }

  // 2. Social Profile URLs (LinkedIn / Facebook / GitHub, with or without scheme/subdomains)
  const profileUrlRegex =
    /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*(?:linkedin\.com\/in|facebook\.com|fb\.com|github\.com)\/[^\s)\],]+/gi;
  text = text.replace(profileUrlRegex, () => {
    counts.profileUrl += 1;
    return '[PROFILE_URL_REDACTED]';
  });

  // 2b. Labeled National IDs (CCCD / CMND / Passport) & Date of Birth (run before phone matcher so 12-digit CCCD is tagged as ID)
  const idNumberRegex =
    /(?:Số\s*(?:CCCD|CMND)|CCCD|CMND|Căn cước công dân|ID\s*Card|Passport)\s*[:#\-]?\s*[A-Z0-9]{8,12}\b/gi;
  text = text.replace(idNumberRegex, () => '[ID_REDACTED]');

  const dobRegex =
    /(?:Ngày sinh|Năm sinh|Sinh ngày|Date of Birth|DOB)\s*[:\-]?\s*\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}\b/gi;
  text = text.replace(dobRegex, () => '[DOB_REDACTED]');

  // 3. Phone numbers (VN +84 / 0xxx, parenthesized prefixes like (+84)/(028), or international E.164)
  // Uses negative lookbehind/lookahead to avoid matching years (2020-2024) or salary numbers.
  const phoneRegex =
    /(?<![\dA-Za-z])(?:\(\s*\+?\d{1,4}\s*\)|\+\d{1,3}|0)(?:[\s.-]?\(?\d{2,4}\)?){2,5}(?!\d)/g;
  text = text.replace(phoneRegex, (match) => {
    const digitsOnly = match.replace(/\D/g, '');
    if (digitsOnly.length < 9 || digitsOnly.length > 13) {
      return match;
    }
    counts.phone += 1;
    return '[PHONE_REDACTED]';
  });
  if (ctx.phone) {
    const cleanPhone = ctx.phone.replace(/\D/g, '');
    if (cleanPhone.length >= 9) {
      const flexiblePhone = new RegExp(cleanPhone.split('').map(escapeRegex).join('[\\s.-]*'), 'g');
      text = text.replace(flexiblePhone, () => {
        counts.phone += 1;
        return '[PHONE_REDACTED]';
      });
    }
  }

  // 4. Vietnamese Street / Ward / District / City Addresses
  // Requires explicit address structure so common phrases like "Số lượng" or "Đường truyền" are untouched.
  const addressLineRegex =
    /(?:Địa chỉ|Address|Nơi ở|Chỗ ở)\s*[:\-]\s*[^\n]+/gi;
  text = text.replace(addressLineRegex, () => {
    counts.address += 1;
    return '[ADDRESS_REDACTED]';
  });

  const specificAddressRegex =
    /(?:Số\s+\d+[A-Za-z0-9/]*[\s,]+(?:Đường|Phố|Ngõ|Hẻm)\s+[^\n,]{2,40}|(?:Phường|Xã)\s+[\p{L}\d\s]{2,25},\s*(?:Quận|Huyện|Thị xã|TP\.?|Thành phố)\s+[\p{L}\d\s]{2,30})/giu;
  text = text.replace(specificAddressRegex, () => {
    counts.address += 1;
    return '[ADDRESS_REDACTED]';
  });

  // 5. Candidate Name (diacritic-insensitive matching for full, suffix, first+last, and reversed VN permutations)
  if (ctx.candidateName) {
    const trimmed = ctx.candidateName.trim();
    const parts = trimmed.split(/\s+/).filter((p) => p.length >= 2);
    if (parts.length >= 2) {
      const variants = new Set<string>([
        trimmed,
        stripVietnameseDiacritics(trimmed),
        `${parts[parts.length - 1]} ${parts[0]}`,
        stripVietnameseDiacritics(`${parts[parts.length - 1]} ${parts[0]}`)
      ]);
      if (parts.length >= 3) {
        const lastTwo = parts.slice(-2).join(' ');
        const firstLast = `${parts[0]} ${parts[parts.length - 1]}`;
        const givenFirst = `${parts.slice(1).join(' ')} ${parts[0]}`;
        for (const v of [lastTwo, firstLast, givenFirst]) {
          variants.add(v);
          variants.add(stripVietnameseDiacritics(v));
        }
      }

      // Build diacritic-tolerant replacement by scanning normalized text
      for (const variant of Array.from(variants).sort((a, b) => b.length - a.length)) {
        const normVariant = stripVietnameseDiacritics(variant).toLowerCase();
        const words = normVariant.split(/\s+/).map(escapeRegex);
        if (words.length < 2) continue;
        // Match against original text by building a per-character diacritic-aware regex
        const patternStr = words
          .map((w) =>
            w
              .split('')
              .map((ch) => diacriticCharClass(ch))
              .join('')
          )
          .join('\\s+');
        const regex = new RegExp(`(?<![\\p{L}\\d])${patternStr}(?![\\p{L}\\d])`, 'giu');
        text = text.replace(regex, () => {
          counts.candidateName += 1;
          return '[CANDIDATE_NAME]';
        });
      }
    }
  }

  return { text, counts };
}

function diacriticCharClass(ch: string): string {
  switch (ch) {
    case 'a':
      return '[aàáạảãâầấậẩẫăằắặẳẵ]';
    case 'e':
      return '[eèéẹẻẽêềếệểễ]';
    case 'i':
      return '[iìíịỉĩ]';
    case 'o':
      return '[oòóọỏõôồốộổỗơờớợởỡ]';
    case 'u':
      return '[uùúụủũưừứựửữ]';
    case 'y':
      return '[yỳýỵỷỹ]';
    case 'd':
      return '[dđ]';
    default:
      return escapeRegex(ch);
  }
}

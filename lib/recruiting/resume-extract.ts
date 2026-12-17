/**
 * Résumé text field extraction (pure heuristics, zero I/O).
 *
 * PRIVACY & SECURITY GUARANTEE:
 * The résumé is read inside our own server code and is NEVER sent to any
 * third-party AI, LLM, external API, or outside service of any kind, and is
 * never used to train anything. No network requests occur here.
 *
 * Heuristics only surface values that are explicitly and clearly present in the
 * extracted text. If a field is missing or ambiguous, it is omitted rather than
 * guessed. Never extracts email, safety-history, medical/DOT, age, work
 * authorization, certifications, consent, signature, or Flex/FedEx fields.
 */

import { ALLOWED_ENDORSEMENTS } from '@/lib/recruiting/validation';

export type SuggestionConfidence = 'high' | 'medium';

export interface SuggestedValue<T> {
  value: T;
  confidence: SuggestionConfidence;
}

export interface ExtractedEmployer {
  employerName: string;
  role: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface ResumeSuggestions {
  legalName?: SuggestedValue<string>;
  mobilePhone?: SuggestedValue<string>;
  streetAddress?: SuggestedValue<string>;
  city?: SuggestedValue<string>;
  state?: SuggestedValue<string>;
  zip?: SuggestedValue<string>;
  cdlClass?: SuggestedValue<'Class A' | 'Class B'>;
  endorsements?: SuggestedValue<string[]>;
  totalTractorTrailerYears?: SuggestedValue<string>;
  employers?: SuggestedValue<ExtractedEmployer[]>;
}

export const ALLOWED_RESUME_SUGGESTION_KEYS = [
  'legalName',
  'mobilePhone',
  'streetAddress',
  'city',
  'state',
  'zip',
  'cdlClass',
  'endorsements',
  'totalTractorTrailerYears',
  'employers',
] as const;

export const ALLOWED_EMPLOYER_ITEM_KEYS = [
  'employerName',
  'role',
  'startDate',
  'endDate',
  'isCurrent',
] as const;

const MAX_EXTRACT_CHARS = 100_000;
const MAX_EMPLOYERS = 6;

const US_STATE_CODES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
]);

const BANNED_NAME_WORDS = new Set([
  'resume',
  'résumé',
  'curriculum',
  'vitae',
  'cv',
  'objective',
  'summary',
  'profile',
  'experience',
  'employment',
  'history',
  'skills',
  'education',
  'references',
  'cdl',
  'driver',
  'drivers',
  'truck',
  'trucking',
  'linehaul',
  'logistics',
  'commercial',
  'phone',
  'mobile',
  'cell',
  'email',
  'address',
  'street',
  'road',
  'avenue',
  'ave',
  'blvd',
  'lane',
  'contact',
  'work',
  'qualification',
  'qualifications',
  'certify',
  'certified',
  'endorsements',
  'endorsement',
  'ignore',
  'previous',
  'instructions',
  'application',
  'accidents',
  'violations',
  'medical',
  'card',
  'license',
]);

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const ROLE_HINT_RE =
  /\b(?:driver|operator|courier|specialist|supervisor|manager|dispatcher|technician|mechanic|lead|associate|linehaul|line\s+haul|p&d|otr|regional|local|cdl|trucker|owner[-\s]operator|delivery|loader|warehouse)\b/i;

const COMPANY_HINT_RE =
  /\b(?:inc\.?|llc|l\.l\.c\.|corp\.?|corporation|co\.?|company|logistics|freight|transport|transportation|trucking|lines|carriers?|express|supply\s+chain|distribution|services|systems|group|enterprises|solutions|fedex|ups|xpo|werner|schneider|swift|estes|old\s+dominion|saia|abf|penske|ryder|sysco|us\s+foods|j\.?\s*b\.?\s*hunt)\b/i;

const EMPLOYMENT_SECTION_RE =
  /^(?:work\s+history|employment\s+history|employment|work\s+experience|professional\s+experience|driving\s+experience|relevant\s+experience|experience|career\s+history)\b[:\s]*$/i;

const OTHER_SECTION_RE =
  /^(?:education|certifications?|licenses?(?:\s*(?:&|and)\s*endorsements?)?|endorsements?|skills|core\s+competencies|qualifications|summary|professional\s+summary|career\s+summary|objective|references|training|awards|military|volunteer|equipment)\b[:\s]*$/i;

function normalizeSpaces(input: string): string {
  return input.replace(/[\u00A0\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function toTitleCaseIfAllCaps(name: string): string {
  const lettersOnly = name.replace(/[^A-Za-z]/g, '');
  if (lettersOnly.length > 0 && lettersOnly === lettersOnly.toUpperCase()) {
    return name
      .split(' ')
      .map((w) =>
        w.length <= 2 && w.endsWith('.')
          ? w.toUpperCase()
          : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
      )
      .join(' ');
  }
  return name;
}

/**
 * Heuristic: Legal Name
 * Checks only the first 5 non-empty lines (splitting multi-column separators if needed).
 * Requires 2-4 capitalized name tokens with letters, spaces, hyphens, apostrophes, or periods,
 * and rejects common section/résumé/document header words.
 */
function extractLegalName(rawLines: string[]): SuggestedValue<string> | undefined {
  const candidateLines = rawLines
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 5);

  for (let lineIdx = 0; lineIdx < candidateLines.length; lineIdx++) {
    const line = candidateLines[lineIdx];
    const parts = line
      .split(/\s{3,}|\t|\s*\|\s*|\s*•\s*/)
      .map((p) => normalizeSpaces(p))
      .filter(Boolean);

    for (let partIdx = 0; partIdx < parts.length; partIdx++) {
      const candidate = parts[partIdx];
      if (candidate.length < 4 || candidate.length > 80) continue;
      if (/[@\d:/\\]/.test(candidate)) continue;
      if (/^(?:https?|www\.)/i.test(candidate)) continue;

      const words = candidate.split(' ').filter(Boolean);
      if (words.length < 2 || words.length > 4) continue;

      let valid = true;
      let substantialWords = 0;
      for (const word of words) {
        const lower = word.toLowerCase().replace(/[.,]/g, '');
        if (BANNED_NAME_WORDS.has(lower)) {
          valid = false;
          break;
        }
        // Each token must start with an uppercase letter (prevents matching lowercase prose)
        // and contain only letters, apostrophes, hyphens, or periods.
        if (!/^[A-Z][A-Za-z'.-]*$/.test(word)) {
          valid = false;
          break;
        }
        if (word.replace(/[^A-Za-z]/g, '').length >= 2) {
          substantialWords += 1;
        }
      }

      if (!valid || substantialWords < 2) continue;

      const normalized = toTitleCaseIfAllCaps(candidate);
      const isAllCaps = candidate === candidate.toUpperCase();
      const confidence: SuggestionConfidence =
        lineIdx <= 1 && parts.length === 1 && !isAllCaps ? 'high' : 'medium';

      return { value: normalized, confidence };
    }
  }

  return undefined;
}

/**
 * Heuristic: Mobile Phone
 * Looks in the header/contact area (first 18 lines, or labeled Phone/Mobile/Cell lines)
 * for standard 10-digit US phone numbers.
 */
function extractMobilePhone(rawLines: string[]): SuggestedValue<string> | undefined {
  const topLines = rawLines
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 18);

  const phoneRegex =
    /(?:^|[^\d])(?:\+?1[-.\s]?)?(?:\(([2-9]\d{2})\)|([2-9]\d{2}))[-.\s](\d{3})[-.\s](\d{4})(?:[^\d]|$)/;
  const compactLabeledRegex =
    /(?:phone|mobile|cell|tel)\s*[:\-]?\s*(?:\+?1[-.\s]?)?\(?([2-9]\d{2})\)?[-.\s]?(\d{3})[-.\s]?(\d{4})(?:[^\d]|$)/i;

  for (let i = 0; i < topLines.length; i++) {
    const line = topLines[i];
    const labeled = compactLabeledRegex.exec(line);
    if (labeled) {
      return {
        value: `(${labeled[1]}) ${labeled[2]}-${labeled[3]}`,
        confidence: 'high',
      };
    }
    const m = phoneRegex.exec(line);
    if (m) {
      const area = m[1] || m[2];
      const hasLabel = /\b(?:phone|mobile|cell|tel)\b/i.test(line);
      return {
        value: `(${area}) ${m[3]}-${m[4]}`,
        confidence: hasLabel || i < 8 ? 'high' : 'medium',
      };
    }
  }

  return undefined;
}

/**
 * Heuristic: Street Address, City, State (2 letters), ZIP
 * Restricts search to the top 15 non-empty lines (contact header) so prior employer
 * locations are never mistaken for the applicant's home address.
 */
function extractAddress(rawLines: string[]): {
  streetAddress?: SuggestedValue<string>;
  city?: SuggestedValue<string>;
  state?: SuggestedValue<string>;
  zip?: SuggestedValue<string>;
} {
  const leftLines: string[] = [];
  const rightLines: string[] = [];
  const rawHeader = rawLines.map((l) => l.trim()).filter(Boolean).slice(0, 15);
  for (const line of rawHeader) {
    if (EMPLOYMENT_SECTION_RE.test(line)) break;
    // Keep left column and right column lines contiguous so two-line addresses
    // ("450 Oak Rd" above "Columbus, OH 43215") remain adjacent in two-column layouts.
    const cols = line
      .split(/\s{3,}|\t|\s*\|\s*/)
      .map((c) => normalizeSpaces(c))
      .filter(Boolean);
    if (cols[0]) leftLines.push(cols[0]);
    if (cols.length > 1) {
      const rest = cols.slice(1).join(' ');
      if (rest) rightLines.push(rest);
    }
  }
  const headerLines = [...leftLines, ...rightLines];

  const singleLineRe =
    /^(\d{1,6}\s+[^,|]{3,90}?|[Pp]\.?\s*[Oo]\.?\s*[Bb][Oo][Xx]\s+\d+),\s*([A-Za-z][A-Za-z .'-]{1,40}),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/;
  const cityStateZipRe =
    /^([A-Za-z][A-Za-z .'-]{1,40}),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/;
  const streetOnlyRe =
    /^(?:\d{1,6}\s+[A-Za-z0-9.#,'\/ -]{3,90}|[Pp]\.?\s*[Oo]\.?\s*[Bb][Oo][Xx]\s+\d+)$/;

  for (let i = 0; i < headerLines.length; i++) {
    const line = headerLines[i].replace(/^address\s*[:\-]\s*/i, '').trim();

    const single = singleLineRe.exec(line);
    if (single) {
      const stateCode = single[3].toUpperCase();
      if (US_STATE_CODES.has(stateCode)) {
        return {
          streetAddress: { value: single[1].trim(), confidence: 'high' },
          city: { value: single[2].trim(), confidence: 'high' },
          state: { value: stateCode, confidence: 'high' },
          zip: { value: single[4].trim(), confidence: 'high' },
        };
      }
    }

    const csz = cityStateZipRe.exec(line);
    if (csz) {
      const stateCode = csz[2].toUpperCase();
      if (US_STATE_CODES.has(stateCode)) {
        const prev = i > 0 ? headerLines[i - 1].replace(/^address\s*[:\-]\s*/i, '').trim() : '';
        const hasStreetPrev = Boolean(prev && streetOnlyRe.test(prev) && !/@/.test(prev));
        return {
          ...(hasStreetPrev ? { streetAddress: { value: prev, confidence: 'high' } } : {}),
          city: { value: csz[1].trim(), confidence: hasStreetPrev ? 'high' : 'medium' },
          state: { value: stateCode, confidence: hasStreetPrev ? 'high' : 'medium' },
          zip: { value: csz[3].trim(), confidence: hasStreetPrev ? 'high' : 'medium' },
        };
      }
    }
  }

  return {};
}

/**
 * Heuristic: CDL Class ('Class A' | 'Class B' only)
 * Only returns a class when explicitly stated (e.g. "CDL Class A", "CDL-A", "Class A CDL").
 * Leaves omitted if absent, negated, or ambiguous between A and B.
 */
function extractCdlClass(text: string): SuggestedValue<'Class A' | 'Class B'> | undefined {
  const sanitized = text.replace(
    /\b(?:no|not|without|lacks?)\s+(?:a\s+)?(?:cdl[-\s]*(?:class\s*)?[ab]|class\s*[ab]\s*cdl)\b/gi,
    ''
  );
  const hasClassA = /\b(?:cdl[-\s]*(?:class\s*)?a|class\s*a\s*cdl)\b/i.test(sanitized);
  const hasClassB = /\b(?:cdl[-\s]*(?:class\s*)?b|class\s*b\s*cdl)\b/i.test(sanitized);

  if (hasClassA && !hasClassB) {
    return { value: 'Class A', confidence: 'high' };
  }
  if (hasClassB && !hasClassA) {
    return { value: 'Class B', confidence: 'high' };
  }
  return undefined;
}

const ENDORSEMENT_SECTION_HEADER_RE =
  /^(?:(?:cdl|commercial\s+driver(?:'s)?)\s+)?(?:licenses?\s*(?:&|and)\s*endorsements?|endorsements?)\s*[:\-]?\s*$/i;

const INLINE_ENDORSEMENT_LINE_RE =
  /(?:(?:cdl|commercial\s+driver(?:'s)?)\s+)?(?:licenses?\s*(?:&|and)\s*endorsements?|endorsements?)\s*[:\-]\s*(.+)$/i;

const ENDORSEMENT_FULL_WORD_MATCHERS: Array<{
  label: (typeof ALLOWED_ENDORSEMENTS)[number];
  re: RegExp;
}> = [
  {
    label: 'Doubles/Triples (T)',
    re: /\b(?:doubles?\s*[\/&,-]\s*triples?|double\s*[\/&]\s*triple)\b/i,
  },
  {
    label: 'Tanker (N)',
    re: /\btanker\b/i,
  },
  {
    label: 'HazMat (H)',
    re: /\b(?:haz[\s-]?mat|hazardous\s+materials?)\b/i,
  },
  {
    label: 'Passenger (P)',
    re: /\bpassenger\b/i,
  },
  {
    label: 'School Bus (S)',
    re: /\bschool\s+bus\b/i,
  },
];

const ENDORSEMENT_CODE_MAP: Record<string, (typeof ALLOWED_ENDORSEMENTS)[number]> = {
  T: 'Doubles/Triples (T)',
  N: 'Tanker (N)',
  H: 'HazMat (H)',
  P: 'Passenger (P)',
  S: 'School Bus (S)',
};

const ENDORSEMENT_NAME_ATOM =
  '(?:doubles?\\s*[\\/&,-]\\s*triples?|double\\s*[\\/&]\\s*triple|tanker|haz[\\s-]?mat|hazardous\\s+materials?|passenger|school\\s+bus)(?:\\s*\\([TNHPS]\\))?';

function stripNegatedEndorsements(segment: string): string {
  return segment.replace(
    new RegExp(
      `\\b(?:no|not|without|lacks?|never)\\b(?:\\s+(?:a|an|any|current|valid|certified|for|with|holds?))?\\s+(?:${ENDORSEMENT_NAME_ATOM}|[TNHPS]\\b)(?:\\s*(?:,|\\bor\\b|\\band\\b|\\/|&)\\s*(?:no\\s+)?(?:${ENDORSEMENT_NAME_ATOM}|[TNHPS]\\b))*(?:\\s+endorsements?)?`,
      'gi'
    ),
    ' '
  );
}

function matchFullEndorsementNames(segment: string, found: Set<string>): boolean {
  const cleaned = stripNegatedEndorsements(segment);
  let matchedAny = false;
  for (const matcher of ENDORSEMENT_FULL_WORD_MATCHERS) {
    if (matcher.re.test(cleaned)) {
      found.add(matcher.label);
      matchedAny = true;
    }
  }
  return matchedAny;
}

function matchSingleLetterEndorsementCodes(segment: string, codeFound: Set<string>): void {
  const cleaned = stripNegatedEndorsements(segment);
  const tokens = cleaned
    .split(/[\s,\/&;+.\-]+/)
    .map((t) => t.replace(/[()]/g, '').trim().toUpperCase())
    .filter((t) => t.length === 1 && t in ENDORSEMENT_CODE_MAP);

  for (const code of tokens) {
    codeFound.add(ENDORSEMENT_CODE_MAP[code]);
  }
}

/**
 * Heuristic: Endorsements (strictly from ALLOWED_ENDORSEMENTS)
 * Counts full endorsement names ONLY when:
 *  (a) inside an "Endorsements" / "Licenses & Endorsements" section (until the next heading)
 *      or an "Endorsements:" / "Licenses & Endorsements:" line, or
 *  (b) inside an explicit phrase such as "<name> endorsement(s)" or "endorsement(s): ... <name>".
 * Keeps single-letter codes (T, N, H, P, S) only inside explicit endorsement lists/sections.
 * Ignores negated mentions ("no hazmat endorsement") and standalone experience/training prose.
 * Never sets the separate doublesTriplesEndorsement yes/no field.
 */
function extractEndorsements(text: string): SuggestedValue<string[]> | undefined {
  const wordFound = new Set<string>();
  const codeFound = new Set<string>();

  const rawLines = text.split(/\r\n|\n|\r/);
  const leftCol: string[] = [];
  const rightCol: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      leftCol.push('');
      continue;
    }
    const parts = trimmed.split(/\s{3,}|\t|\s*\|\s*/).map((p) => normalizeSpaces(p));
    if (parts[0]) leftCol.push(parts[0]);
    if (parts.length > 1) {
      const rest = parts.slice(1).filter(Boolean).join(' ');
      if (rest) rightCol.push(rest);
    }
  }

  const processLineList = (lines: string[]) => {
    let inEndorsementSection = false;

    for (const raw of lines) {
      const line = normalizeSpaces(raw);
      if (!line) continue;

      if (ENDORSEMENT_SECTION_HEADER_RE.test(line)) {
        inEndorsementSection = true;
        continue;
      }

      if (
        inEndorsementSection &&
        (EMPLOYMENT_SECTION_RE.test(line) ||
          (OTHER_SECTION_RE.test(line) && !ENDORSEMENT_SECTION_HEADER_RE.test(line)))
      ) {
        inEndorsementSection = false;
      }

      const inlineHeaderMatch = INLINE_ENDORSEMENT_LINE_RE.exec(line);
      if (inlineHeaderMatch) {
        const segment = inlineHeaderMatch[1].slice(0, 160);
        matchFullEndorsementNames(segment, wordFound);
        matchSingleLetterEndorsementCodes(segment, codeFound);
        continue;
      }

      if (inEndorsementSection) {
        matchFullEndorsementNames(line, wordFound);
        matchSingleLetterEndorsementCodes(line, codeFound);
      }

      // Context (b): explicit "<name> endorsement(s)" phrase anywhere in text
      const cleanedLine = stripNegatedEndorsements(line);
      const beforeEndorsementRe = new RegExp(
        `\\b(${ENDORSEMENT_NAME_ATOM}(?:\\s*(?:,|\\band\\b|\\bor\\b|&|\\/)\\s*${ENDORSEMENT_NAME_ATOM})*)\\s+endorsements?\\b`,
        'gi'
      );
      let phraseMatch: RegExpExecArray | null;
      while ((phraseMatch = beforeEndorsementRe.exec(cleanedLine)) !== null) {
        matchFullEndorsementNames(phraseMatch[1], wordFound);
      }

      // Context (b): "endorsement(s) for/in/include ... <name>"
      const afterEndorsementRe =
        /\bendorsements?\s+(?:for|in|include|including|are|of)\s+([^\n.;]{1,120})/gi;
      let afterMatch: RegExpExecArray | null;
      while ((afterMatch = afterEndorsementRe.exec(cleanedLine)) !== null) {
        matchFullEndorsementNames(afterMatch[1], wordFound);
      }

      // Explicit single-letter code list followed by "endorsement(s)", e.g. "T/N/H endorsements"
      const codeBeforeEndorsementRe = /\b([TNHPS](?:\s*[,\/&]\s*[TNHPS])+)\s+endorsements?\b/gi;
      let codeMatch: RegExpExecArray | null;
      while ((codeMatch = codeBeforeEndorsementRe.exec(cleanedLine)) !== null) {
        matchSingleLetterEndorsementCodes(codeMatch[1], codeFound);
      }
    }
  };

  processLineList(leftCol);
  if (rightCol.length > 0) {
    processLineList(rightCol);
  }

  const combined = new Set<string>([...wordFound, ...codeFound]);
  if (combined.size === 0) return undefined;

  const hasCodeOnly = Array.from(codeFound).some((label) => !wordFound.has(label));
  const ordered = ALLOWED_ENDORSEMENTS.filter((label) => combined.has(label));
  return {
    value: ordered,
    confidence: hasCodeOnly ? 'medium' : 'high',
  };
}

/**
 * Heuristic: Total Tractor-Trailer Years
 * Matches explicit phrases pairing a number of years with tractor-trailer / CDL-A /
 * Class A / OTR / linehaul / commercial driving experience.
 * NEVER computes years from employment date ranges.
 */
function extractTotalTractorTrailerYears(text: string): SuggestedValue<string> | undefined {
  const drivingKeywords =
    '(?:tractor[-\\s]?trailer|cdl[-\\s]*a|class\\s*a(?:\\s*cdl)?|otr|over[-\\s]the[-\\s]road|linehaul|line[-\\s]haul|semi[-\\s]?truck|18[-\\s]wheeler|commercial\\s+driving)';

  const patterns = [
    new RegExp(
      `\\b(\\d{1,2}(?:\\.\\d)?)(\\+?)\\s*(?:years?|yrs?)\\s+(?:of\\s+)?(?:verifiable\\s+)?${drivingKeywords}(?:\\s+driving)?(?:\\s+experience)?\\b`,
      'i'
    ),
    new RegExp(
      `\\b${drivingKeywords}(?:\\s+driving)?\\s+experience\\s*[:\\-]\\s*(\\d{1,2}(?:\\.\\d)?)(\\+?)\\s*(?:years?|yrs?)\\b`,
      'i'
    ),
  ];

  for (const re of patterns) {
    const m = re.exec(text);
    if (!m) continue;
    const rawNum = m[1];
    const hasPlus = m[2] === '+';
    const parsed = Number(rawNum);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 60) continue;

    return {
      value: rawNum,
      confidence: hasPlus ? 'medium' : 'high',
    };
  }

  return undefined;
}

interface ParsedDateToken {
  formatted: string;
  isCurrent: boolean;
  isYearOnly: boolean;
}

function parseResumeDateToken(raw: string): ParsedDateToken | null {
  const token = normalizeSpaces(raw).replace(/\.$/, '');
  if (!token) return null;

  if (/^(?:present|current|currently|now|to\s+date)$/i.test(token)) {
    return { formatted: '', isCurrent: true, isYearOnly: false };
  }

  // MM/YYYY or M/YYYY
  const slashMatch = /^(\d{1,2})\/(\d{4})$/.exec(token);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const year = Number(slashMatch[2]);
    if (month >= 1 && month <= 12 && year >= 1960 && year <= 2035) {
      return {
        formatted: `${String(month).padStart(2, '0')}/${year}`,
        isCurrent: false,
        isYearOnly: false,
      };
    }
    return null;
  }

  // YYYY-MM
  const isoMonthMatch = /^(\d{4})-(\d{1,2})$/.exec(token);
  if (isoMonthMatch) {
    const year = Number(isoMonthMatch[1]);
    const month = Number(isoMonthMatch[2]);
    if (month >= 1 && month <= 12 && year >= 1960 && year <= 2035) {
      return {
        formatted: `${String(month).padStart(2, '0')}/${year}`,
        isCurrent: false,
        isYearOnly: false,
      };
    }
    return null;
  }

  // Month YYYY or Mon. YYYY
  const monthNameMatch = /^([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(token);
  if (monthNameMatch) {
    const mm = MONTH_MAP[monthNameMatch[1].toLowerCase()];
    const year = Number(monthNameMatch[2]);
    if (mm && year >= 1960 && year <= 2035) {
      return {
        formatted: `${mm}/${year}`,
        isCurrent: false,
        isYearOnly: false,
      };
    }
    return null;
  }

  // Year-only YYYY: never invent a month (no 01/YYYY). Leave empty and mark medium confidence.
  const yearMatch = /^(\d{4})$/.exec(token);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (year >= 1960 && year <= 2035) {
      return {
        formatted: '',
        isCurrent: false,
        isYearOnly: true,
      };
    }
  }

  return null;
}

const SINGLE_DATE_PART =
  '(?:\\d{1,2}\\/\\d{4}|\\d{4}-\\d{1,2}|(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?\\s+\\d{4}|(?:19|20)\\d{2})';

const DATE_RANGE_RE = new RegExp(
  `(${SINGLE_DATE_PART})\\s*(?:-|–|—|\\bto\\b|\\bthrough\\b)\\s*(${SINGLE_DATE_PART}|Present|Current|Currently|Now|To\\s+Date)\\b`,
  'i'
);

function splitEmployerAndRole(
  headerText: string,
  fallbackNextLine?: string
): { employerName: string; role: string; heuristicConfidence: SuggestionConfidence } {
  const clean = normalizeSpaces(headerText.replace(/^[•\-*]\s*/, ''));

  const stripTrailingLocation = (s: string) =>
    s
      .replace(/,\s*[A-Za-z .'-]+,\s*[A-Z]{2}(?:\s+\d{5})?$/, '')
      .replace(/\s*\(\s*\)\s*$/, '')
      .trim();

  // Case 1: "Role at Company" or "Role @ Company"
  const atMatch = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec(clean);
  if (atMatch) {
    return {
      role: stripTrailingLocation(atMatch[1]).slice(0, 120),
      employerName: stripTrailingLocation(atMatch[2]).slice(0, 120),
      heuristicConfidence: 'high',
    };
  }

  // Case 2: Delimited on same line ("Company | Role", "Company — Role", "Company - Role", "Role, Company")
  const segments = clean
    .split(/\s*[|—–]\s*|\s+-\s+|\s*,\s*(?=[A-Z])/)
    .map((s) => stripTrailingLocation(s))
    .filter((s) => s.length > 0 && !US_STATE_CODES.has(s.toUpperCase()));

  if (segments.length >= 2) {
    const first = segments[0];
    const second = segments[1];
    const firstLooksRole = ROLE_HINT_RE.test(first) && !COMPANY_HINT_RE.test(first);
    const secondLooksCompany = COMPANY_HINT_RE.test(second);
    const secondLooksRole = ROLE_HINT_RE.test(second) && !COMPANY_HINT_RE.test(second);

    if (firstLooksRole && !secondLooksRole) {
      return {
        employerName: second.slice(0, 120),
        role: first.slice(0, 120),
        heuristicConfidence: secondLooksCompany ? 'high' : 'medium',
      };
    }

    return {
      employerName: first.slice(0, 120),
      role: second.slice(0, 120),
      heuristicConfidence: secondLooksRole || COMPANY_HINT_RE.test(first) ? 'high' : 'medium',
    };
  }

  const singlePart = stripTrailingLocation(clean);
  if (fallbackNextLine) {
    const nextClean = stripTrailingLocation(normalizeSpaces(fallbackNextLine));
    if (nextClean && !DATE_RANGE_RE.test(nextClean)) {
      const singleLooksRole = ROLE_HINT_RE.test(singlePart) && !COMPANY_HINT_RE.test(singlePart);
      if (singleLooksRole && !ROLE_HINT_RE.test(nextClean)) {
        return {
          employerName: nextClean.slice(0, 120),
          role: singlePart.slice(0, 120),
          heuristicConfidence: 'medium',
        };
      }
      return {
        employerName: singlePart.slice(0, 120),
        role: nextClean.slice(0, 120),
        heuristicConfidence: 'high',
      };
    }
  }

  return {
    employerName: singlePart.slice(0, 120),
    role: '',
    heuristicConfidence: 'medium',
  };
}

/**
 * Splits two-column lines (separated by >=3 spaces, tab, or |) into independent
 * logical lines so an Employment section inside a messy two-column layout can still
 * be scanned cleanly.
 */
function collectEmploymentLines(rawLines: string[]): string[] {
  const singleColLines: string[] = [];
  let inSection = false;

  for (const rawLine of rawLines) {
    const trimmed = normalizeSpaces(rawLine);
    if (!trimmed) {
      if (inSection) singleColLines.push('');
      continue;
    }
    if (EMPLOYMENT_SECTION_RE.test(trimmed)) {
      inSection = true;
      continue;
    }
    if (inSection && OTHER_SECTION_RE.test(trimmed)) {
      inSection = false;
      continue;
    }
    if (inSection) {
      singleColLines.push(rawLine);
    }
  }

  if (singleColLines.some((l) => DATE_RANGE_RE.test(l))) {
    return singleColLines;
  }

  // Fallback for two-column résumés where left and right columns were flattened onto the same line.
  const leftCol: string[] = [];
  const rightCol: string[] = [];
  for (const rawLine of rawLines) {
    const parts = rawLine.split(/\s{3,}|\t|\s*\|\s*/).map((p) => normalizeSpaces(p));
    if (parts[0]) leftCol.push(parts[0]);
    if (parts.length > 1) {
      const rest = parts.slice(1).filter(Boolean).join(' ');
      if (rest) rightCol.push(rest);
    }
  }

  for (const col of [rightCol, leftCol]) {
    const collected: string[] = [];
    let active = false;
    for (const line of col) {
      if (EMPLOYMENT_SECTION_RE.test(line)) {
        active = true;
        continue;
      }
      if (active && OTHER_SECTION_RE.test(line)) {
        active = false;
        continue;
      }
      if (active) {
        collected.push(line);
      }
    }
    if (collected.some((l) => DATE_RANGE_RE.test(l))) {
      return collected;
    }
  }

  return [];
}

function parseMmYyyySortKey(mmYyyy: string): number | null {
  const m = /^(0[1-9]|1[0-2])\/(\d{4})$/.exec(mmYyyy);
  if (!m) return null;
  return Number(m[2]) * 12 + Number(m[1]);
}

/**
 * Heuristic: Employers (sorted: isCurrent first, then startDate descending,
 * undated entries after dated ones in original order; capped at 6 after sorting).
 * Only extracts from an explicit Employment / Experience / Work History section.
 * Formats dates as MM/YYYY (year-only dates leave that side empty with medium confidence).
 * "Present", "Current", or "Now" -> isCurrent: true and endDate: ''.
 */
function extractEmployers(rawLines: string[]): SuggestedValue<ExtractedEmployer[]> | undefined {
  const sectionLines = collectEmploymentLines(rawLines);
  if (sectionLines.length === 0) return undefined;

  const employers: ExtractedEmployer[] = [];
  let overallConfidence: SuggestionConfidence = 'high';

  const isBullet = (line: string) => /^[•\-*▪◦]\s*/.test(line.trim());

  for (let i = 0; i < sectionLines.length; i++) {
    const line = normalizeSpaces(sectionLines[i]);
    if (!line || isBullet(sectionLines[i])) continue;

    const dateMatch = DATE_RANGE_RE.exec(line);
    if (!dateMatch) continue;

    const startParsed = parseResumeDateToken(dateMatch[1]);
    const endParsed = parseResumeDateToken(dateMatch[2]);
    if (!startParsed || !endParsed || startParsed.isCurrent) continue;

    if (startParsed.isYearOnly || endParsed.isYearOnly) {
      overallConfidence = 'medium';
    }

    const beforeDate = normalizeSpaces(
      line
        .slice(0, dateMatch.index)
        .replace(/[|(,\-–—]+$/, '')
        .trim()
    );
    const afterDate = normalizeSpaces(
      line
        .slice(dateMatch.index + dateMatch[0].length)
        .replace(/^[)|,\-–—]+/, '')
        .trim()
    );

    let headerCandidate = beforeDate || afterDate;
    let secondaryLine: string | undefined;

    if (!headerCandidate) {
      // Date range was on its own line; look immediately above for Company / Role
      const prev1 = i >= 1 && !isBullet(sectionLines[i - 1]) ? normalizeSpaces(sectionLines[i - 1]) : '';
      const prev2 = i >= 2 && !isBullet(sectionLines[i - 2]) ? normalizeSpaces(sectionLines[i - 2]) : '';
      if (prev2 && prev1 && !DATE_RANGE_RE.test(prev2) && !DATE_RANGE_RE.test(prev1)) {
        headerCandidate = prev2;
        secondaryLine = prev1;
      } else if (prev1 && !DATE_RANGE_RE.test(prev1)) {
        headerCandidate = prev1;
      }
    } else if (
      !/[|—–]|\s-\s|\s+(?:at|@)\s+/i.test(headerCandidate) &&
      i + 1 < sectionLines.length &&
      !isBullet(sectionLines[i + 1])
    ) {
      const nextLine = normalizeSpaces(sectionLines[i + 1]);
      if (nextLine && !DATE_RANGE_RE.test(nextLine) && nextLine.length <= 90) {
        secondaryLine = nextLine;
      }
    }

    if (!headerCandidate) continue;

    const { employerName, role, heuristicConfidence } = splitEmployerAndRole(
      headerCandidate,
      secondaryLine
    );

    if (!employerName) continue;
    if (heuristicConfidence === 'medium') {
      overallConfidence = 'medium';
    }

    employers.push({
      employerName,
      role,
      startDate: startParsed.formatted,
      endDate: endParsed.isCurrent ? '' : endParsed.formatted,
      isCurrent: endParsed.isCurrent,
    });
  }

  if (employers.length === 0) return undefined;

  // Sort: isCurrent first, then startDate descending (year then month);
  // entries with empty startDate remain after dated entries in original order.
  const sorted = employers
    .map((emp, idx) => ({ emp, idx, key: parseMmYyyySortKey(emp.startDate) }))
    .sort((a, b) => {
      if (a.emp.isCurrent !== b.emp.isCurrent) {
        return a.emp.isCurrent ? -1 : 1;
      }
      if (a.key !== null && b.key !== null) {
        if (a.key !== b.key) return b.key - a.key;
        return a.idx - b.idx;
      }
      if (a.key !== null) return -1;
      if (b.key !== null) return 1;
      return a.idx - b.idx;
    })
    .slice(0, MAX_EMPLOYERS)
    .map((item) => item.emp);

  return {
    value: sorted,
    confidence: overallConfidence,
  };
}

export function extractResumeFields(text: string): ResumeSuggestions {
  if (typeof text !== 'string' || text.trim().length === 0) {
    return {};
  }

  const truncated = text.slice(0, MAX_EXTRACT_CHARS);
  const rawLines = truncated.split(/\r\n|\n|\r/);
  const suggestions: ResumeSuggestions = {};

  const legalName = extractLegalName(rawLines);
  if (legalName) suggestions.legalName = legalName;

  const mobilePhone = extractMobilePhone(rawLines);
  if (mobilePhone) suggestions.mobilePhone = mobilePhone;

  const address = extractAddress(rawLines);
  if (address.streetAddress) suggestions.streetAddress = address.streetAddress;
  if (address.city) suggestions.city = address.city;
  if (address.state) suggestions.state = address.state;
  if (address.zip) suggestions.zip = address.zip;

  const cdlClass = extractCdlClass(truncated);
  if (cdlClass) suggestions.cdlClass = cdlClass;

  const endorsements = extractEndorsements(truncated);
  if (endorsements) suggestions.endorsements = endorsements;

  const totalTractorTrailerYears = extractTotalTractorTrailerYears(truncated);
  if (totalTractorTrailerYears) suggestions.totalTractorTrailerYears = totalTractorTrailerYears;

  const employers = extractEmployers(rawLines);
  if (employers) suggestions.employers = employers;

  return suggestions;
}

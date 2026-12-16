import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  FADV_PACKAGE_ALLOWED_STATUSES,
  isStatusAllowedForFadvPackage,
  type FadvPackageAllowedStatus,
} from '@/lib/domain/rules';
import {
  APPLICATION_FILE_KIND_LABELS,
  formatHowHeardDisplay,
  parseExperienceYearsNumber,
} from '@/lib/recruiting/validation';
import { extractSafeExtension } from '@/lib/recruiting/files';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';

export {
  FADV_PACKAGE_ALLOWED_STATUSES,
  isStatusAllowedForFadvPackage,
  type FadvPackageAllowedStatus,
};

export const FADV_PACKAGE_BUCKET = 'fadv-packages';
export const FADV_PACKAGE_SIGNED_URL_TTL_SECONDS = 300;
export const FADV_PACKAGE_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour
export const FADV_PACKAGE_PDF_HEADER =
  'Prepared for manual First Advantage submission - 52 Logistics, Inc.';

export type FadvPackageSourceFileKind = 'resume' | 'cdl_front' | 'cdl_back' | 'dot_medical_card';

export function sanitizeReferenceForFilename(referenceNumber: string): string {
  const cleaned = referenceNumber.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || 'APPLICATION';
}

export function buildFadvPackageZipEntryName(
  kind: 'application_pdf' | FadvPackageSourceFileKind,
  referenceNumber: string,
  originalFilename = '',
  mimeType = ''
): string {
  const safeRef = sanitizeReferenceForFilename(referenceNumber);
  if (kind === 'application_pdf') {
    return `01_Application_${safeRef}.pdf`;
  }
  const ext = extractSafeExtension(originalFilename, mimeType);
  switch (kind) {
    case 'resume':
      return `02_Resume_${safeRef}.${ext}`;
    case 'cdl_front':
      return `03_CDL_Front_${safeRef}.${ext}`;
    case 'cdl_back':
      return `04_CDL_Back_${safeRef}.${ext}`;
    case 'dot_medical_card':
      return `05_DOT_Medical_Card_${safeRef}.${ext}`;
  }
}

export interface FadvPackageEmployerRecord {
  employerName: string;
  role: string;
  startDate: string;
  endDate: string;
  commercialRelevant: string;
  reasonForLeaving: string;
  permissionToContact?: string;
}

export interface FadvPackagePdfData {
  referenceNumber: string;
  submittedAt: string;
  openingTitle: string;
  terminalLabel: string;
  howHeard: string;
  legalName: string;
  preferredName: string;
  email: string;
  phone: string;
  streetAddress: string;
  city: string;
  state: string;
  zip: string;
  age21Confirmed: string;
  authorizedToWork: string;
  cdlClass: string;
  cdlState: string;
  cdlStatus: string;
  cdlExpiration: string;
  endorsements: string;
  totalTractorTrailerYears: string;
  tractorTrailerYearsLast3: string;
  tractorTrailerYearsLast10: string;
  doublesTriplesYears: string;
  doublesTriplesEndorsement: string;
  tractorTrailer2of3: string;
  tractorTrailer5of10: string;
  tractorTrailerMonths: string;
  previousFedexEmployment: string;
  fedexIdStatus: string;
  fedexIdNumber: string;
  availability: string;
  dotMedicalCardStatus: string;
  dotMedicalExpiration: string;
  currentEmployer: FadvPackageEmployerRecord;
  additionalEmployers: FadvPackageEmployerRecord[];
  certificationStatementsAccepted: string[];
  certificationText: string;
  typedSignature: string;
  signedAt: string;
}

export interface BuildFadvPackagePdfDataInput {
  application: {
    reference_number?: string | null;
    submitted_at?: string | null;
    applicant_name?: string | null;
    preferred_name?: string | null;
    email?: string | null;
    mobile_phone?: string | null;
    city?: string | null;
    state?: string | null;
    zip?: string | null;
    age_21_confirmed?: boolean | null;
    age_18_confirmed?: boolean | null;
    is_flex?: boolean | null;
    flex_preferred_terminal?: string | null;
    flex_days_available?: string[] | null;
    flex_preferred_hours?: string | null;
    flex_restrictions?: string | null;
    fedex_id_status?: string | null;
    fedex_id_number?: string | null;
    answers?: Record<string, unknown> | null;
  };
  submission?: {
    job_title_snapshot?: string | null;
    certification_text?: string | null;
    typed_signature?: string | null;
    signed_at?: string | null;
  } | null;
  openingTitle?: string | null;
  terminalLabel?: string | null;
}

function asCleanStr(value: unknown, fallback = 'Not provided'): string {
  if (typeof value === 'string') {
    const t = value.trim();
    return t.length > 0 ? t : fallback;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Not recorded';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function formatYesNo(value: unknown): string {
  if (value === 'yes' || value === true) return 'Yes';
  if (value === 'no' || value === false) return 'No';
  return 'Not specified';
}

function formatFedexIdStatusLabel(value: string): string {
  switch (value) {
    case 'active':
      return 'Active FedEx ID';
    case 'expired_or_former':
      return 'Expired / Former FedEx ID';
    case 'none':
      return 'No prior FedEx ID';
    case 'unsure':
      return 'Unsure';
    default:
      return 'Not provided';
  }
}

/**
 * Extracts strictly approved provider data for the First Advantage PDF.
 * Intentionally allowlist-only: internal notes, qualification_flags,
 * voluntary_demographics, tokens, status_history, recruiter names, SSN, DOB,
 * driver's license numbers, and screening results are NEVER read or emitted.
 */
export function buildFadvPackagePdfData(input: BuildFadvPackagePdfDataInput): FadvPackagePdfData {
  const app = input.application;
  const rawAnswers = (app.answers && typeof app.answers === 'object' ? app.answers : {}) as Record<
    string,
    unknown
  >;

  const additionalEmployersRaw = Array.isArray(rawAnswers.additionalEmployers)
    ? (rawAnswers.additionalEmployers as Array<Record<string, unknown>>)
    : [];

  const additionalEmployers: FadvPackageEmployerRecord[] = additionalEmployersRaw.map((emp) => ({
    employerName: asCleanStr(emp?.employerName),
    role: asCleanStr(emp?.role),
    startDate: asCleanStr(emp?.startDate),
    endDate: emp?.isCurrent === true ? 'Present' : asCleanStr(emp?.endDate, 'Not provided'),
    commercialRelevant: emp?.commercialRelevant === true ? 'Yes' : 'No',
    reasonForLeaving: asCleanStr(emp?.reasonForLeaving, 'None listed'),
  }));

  const currentEmployerName = asCleanStr(rawAnswers.currentEmployerName);
  const fedexIdStatusRaw =
    typeof app.fedex_id_status === 'string' && app.fedex_id_status.trim()
      ? app.fedex_id_status.trim()
      : typeof rawAnswers.fedexIdStatus === 'string'
        ? rawAnswers.fedexIdStatus.trim()
        : '';
  const fedexIdNumberRaw =
    typeof app.fedex_id_number === 'string' && app.fedex_id_number.trim()
      ? app.fedex_id_number.trim()
      : typeof rawAnswers.fedexIdNumber === 'string'
        ? rawAnswers.fedexIdNumber.trim()
        : '';

  const mentionsFedexEmployer =
    /fedex/i.test(currentEmployerName) ||
    additionalEmployers.some((emp) => /fedex/i.test(emp.employerName));

  let previousFedexEmployment = 'No prior FedEx employment or ID reported';
  if (fedexIdStatusRaw === 'active' || fedexIdStatusRaw === 'expired_or_former') {
    previousFedexEmployment = 'Yes (FedEx ID history reported)';
  } else if (mentionsFedexEmployer) {
    previousFedexEmployment = 'Yes (FedEx listed in employment history)';
  } else if (fedexIdStatusRaw === 'unsure') {
    previousFedexEmployment = 'Applicant selected Unsure regarding prior FedEx ID';
  }

  const isFlex = Boolean(app.is_flex ?? rawAnswers.isFlex);
  const startAvail = asCleanStr(rawAnswers.startAvailability, 'Not specified');
  const startNote = asCleanStr(rawAnswers.startDateNote, '');
  const scheduleNote = asCleanStr(rawAnswers.scheduleAvailability, '');

  const availabilityParts: string[] = [];
  if (isFlex) {
    const prefTerm = asCleanStr(
      app.flex_preferred_terminal ?? rawAnswers.flexPreferredTerminal,
      ''
    );
    const days = Array.isArray(app.flex_days_available)
      ? app.flex_days_available.map(String).filter(Boolean)
      : Array.isArray(rawAnswers.flexDaysAvailable)
        ? rawAnswers.flexDaysAvailable.map(String).filter(Boolean)
        : [];
    const prefHours = asCleanStr(app.flex_preferred_hours ?? rawAnswers.flexPreferredHours, '');
    const restrictions = asCleanStr(app.flex_restrictions ?? rawAnswers.flexRestrictions, '');
    if (prefTerm || days.length > 0 || prefHours || restrictions) {
      if (prefTerm) availabilityParts.push(`Flex Preferred Terminal: ${prefTerm}`);
      if (days.length > 0) availabilityParts.push(`Days Available: ${days.join(', ')}`);
      if (prefHours) availabilityParts.push(`Preferred Hours: ${prefHours}`);
      if (restrictions) availabilityParts.push(`Schedule Restrictions: ${restrictions}`);
    } else {
      availabilityParts.push(
        'Flex Driver Program (no assigned terminal, recurring schedule, or fixed weekly commitment; shifts chosen in Driver Portal once approved)'
      );
    }
  } else if (scheduleNote) {
    availabilityParts.push(`Schedule: ${scheduleNote}`);
  }
  availabilityParts.push(
    `Start Availability: ${startAvail}${startNote ? ` (${startNote})` : ''}`
  );

  const endorsementsList = Array.isArray(rawAnswers.endorsements)
    ? rawAnswers.endorsements.map((item) => String(item).trim()).filter(Boolean)
    : [];

  const age21Confirmed =
    app.age_21_confirmed === true || rawAnswers.age21Confirmed === true
      ? 'Yes (Confirmed 21+ years of age)'
      : app.age_21_confirmed === false
        ? 'No / Unconfirmed'
        : app.age_18_confirmed === true
          ? 'Legacy record (18+ confirmed)'
          : 'Unconfirmed';

  const certificationStatementsAccepted: string[] = [];
  if (rawAnswers.privacyNoticeAcknowledged === true) {
    certificationStatementsAccepted.push('Privacy Notice and Applicant Notice: Accepted');
  }
  if (rawAnswers.electronicConsentAccepted === true) {
    certificationStatementsAccepted.push('Electronic Records & Communications Consent: Accepted');
  }
  if (rawAnswers.complySafetyAttendanceDrugAlcohol === true) {
    certificationStatementsAccepted.push(
      'Safety, Attendance, Drug/Alcohol & DOT Compliance Agreement: Accepted'
    );
  }
  if (rawAnswers.certificationAccepted === true || input.submission?.typed_signature) {
    certificationStatementsAccepted.push('Truthful Application Certification Statement: Accepted');
  }
  if (certificationStatementsAccepted.length === 0) {
    certificationStatementsAccepted.push('Certification acknowledgements recorded on submission.');
  }

  return {
    referenceNumber: asCleanStr(app.reference_number, 'UNASSIGNED'),
    submittedAt: formatDateTime(app.submitted_at),
    openingTitle: asCleanStr(
      input.openingTitle || input.submission?.job_title_snapshot,
      'Unassigned Opening'
    ),
    terminalLabel: asCleanStr(
      input.terminalLabel,
      'Terminal 170 — Harrisburg / Terminal 176 — East Harrisburg'
    ),
    howHeard: formatHowHeardDisplay(rawAnswers.howHeard, rawAnswers.howHeardDetail),
    legalName: asCleanStr(app.applicant_name ?? rawAnswers.legalName),
    preferredName: asCleanStr(app.preferred_name ?? rawAnswers.preferredName, 'None'),
    email: asCleanStr(app.email ?? rawAnswers.email),
    phone: asCleanStr(app.mobile_phone ?? rawAnswers.mobilePhone),
    streetAddress: asCleanStr(rawAnswers.streetAddress),
    city: asCleanStr(app.city ?? rawAnswers.city),
    state: asCleanStr(app.state ?? rawAnswers.state),
    zip: asCleanStr(app.zip ?? rawAnswers.zip),
    age21Confirmed,
    authorizedToWork: formatYesNo(rawAnswers.authorizedToWork),
    cdlClass: asCleanStr(rawAnswers.cdlClass),
    cdlState: asCleanStr(rawAnswers.cdlState),
    cdlStatus: asCleanStr(rawAnswers.cdlStatus),
    cdlExpiration: asCleanStr(rawAnswers.cdlExpiration),
    endorsements: endorsementsList.length > 0 ? endorsementsList.join(', ') : 'None listed',
    totalTractorTrailerYears: asCleanStr(
      rawAnswers.totalTractorTrailerYears ?? rawAnswers.commercialDrivingYears,
      'Not provided'
    ),
    tractorTrailerYearsLast3: asCleanStr(rawAnswers.tractorTrailerYearsLast3, 'Not provided'),
    tractorTrailerYearsLast10: asCleanStr(rawAnswers.tractorTrailerYearsLast10, 'Not provided'),
    doublesTriplesYears: asCleanStr(rawAnswers.doublesTriplesYears, 'Not provided'),
    doublesTriplesEndorsement: formatYesNo(rawAnswers.doublesTriplesEndorsement),
    tractorTrailer2of3: (() => {
      if (rawAnswers.tractorTrailer2of3 !== undefined && rawAnswers.tractorTrailer2of3 !== '') {
        return formatYesNo(rawAnswers.tractorTrailer2of3);
      }
      const last3Num = parseExperienceYearsNumber(rawAnswers.tractorTrailerYearsLast3);
      return last3Num !== null ? (last3Num >= 2 ? 'Yes' : 'No') : 'Not specified';
    })(),
    tractorTrailer5of10: (() => {
      if (rawAnswers.tractorTrailer5of10 !== undefined && rawAnswers.tractorTrailer5of10 !== '') {
        return formatYesNo(rawAnswers.tractorTrailer5of10);
      }
      const last10Num = parseExperienceYearsNumber(rawAnswers.tractorTrailerYearsLast10);
      return last10Num !== null ? (last10Num >= 5 ? 'Yes' : 'No') : 'Not specified';
    })(),
    tractorTrailerMonths: asCleanStr(rawAnswers.tractorTrailerMonths, 'Not specified'),
    previousFedexEmployment,
    fedexIdStatus: formatFedexIdStatusLabel(fedexIdStatusRaw),
    fedexIdNumber: fedexIdNumberRaw || 'Not provided',
    availability: availabilityParts.join(' | '),
    dotMedicalCardStatus: asCleanStr(rawAnswers.dotMedicalCardStatus),
    dotMedicalExpiration: asCleanStr(rawAnswers.dotMedicalExpiration),
    currentEmployer: {
      employerName: currentEmployerName,
      role: asCleanStr(rawAnswers.currentEmployerRole),
      startDate: asCleanStr(rawAnswers.currentEmployerStart),
      endDate:
        rawAnswers.currentEmployerIsCurrent === true
          ? 'Present'
          : asCleanStr(rawAnswers.currentEmployerEnd, 'Not provided'),
      commercialRelevant: rawAnswers.currentCommercialRelevant === true ? 'Yes' : 'No',
      reasonForLeaving: asCleanStr(rawAnswers.reasonForLeaving, 'None listed'),
      permissionToContact: asCleanStr(rawAnswers.permissionToContact, 'Not specified'),
    },
    additionalEmployers,
    certificationStatementsAccepted,
    certificationText: asCleanStr(
      input.submission?.certification_text,
      'Applicant certified all provided information as true and complete.'
    ),
    typedSignature: asCleanStr(
      input.submission?.typed_signature ?? rawAnswers.typedSignature,
      'Not signed'
    ),
    signedAt: formatDateTime(input.submission?.signed_at),
  };
}

function asciiClean(value: string): string {
  return value
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const cleaned = asciiClean(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        // Hard-break unusually long tokens (URLs / strings without spaces)
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (font.widthOfTextAtSize(nextChunk, fontSize) > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export async function generateFadvApplicationPdf(data: FadvPackagePdfData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const topStartY = 736;
  const bottomLimitY = 52;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = topStartY;

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomLimitY) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = topStartY;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(28);
    y -= 6;
    page.drawText(asciiClean(title).toUpperCase(), {
      x: marginX,
      y,
      size: 10.5,
      font: fontBold,
      color: rgb(0.125, 0.047, 0.471),
    });
    y -= 5;
    page.drawLine({
      start: { x: marginX, y },
      end: { x: pageWidth - marginX, y },
      thickness: 0.75,
      color: rgb(0.82, 0.8, 0.76),
    });
    y -= 13;
  };

  const drawField = (label: string, value: string) => {
    const labelText = `${asciiClean(label)}: `;
    const labelFontSize = 9;
    const valueFontSize = 9.5;
    const labelWidth = Math.min(185, fontBold.widthOfTextAtSize(labelText, labelFontSize) + 4);
    const wrapped = wrapText(value, fontRegular, valueFontSize, contentWidth - labelWidth);
    const needed = Math.max(15, wrapped.length * 13 + 3);
    ensureSpace(needed);

    page.drawText(labelText, {
      x: marginX,
      y,
      size: labelFontSize,
      font: fontBold,
      color: rgb(0.24, 0.22, 0.3),
    });

    wrapped.forEach((line, idx) => {
      page.drawText(line, {
        x: marginX + labelWidth,
        y: y - idx * 13,
        size: valueFontSize,
        font: fontRegular,
        color: rgb(0.055, 0.043, 0.122),
      });
    });

    y -= needed;
  };

  const drawParagraph = (text: string, fontSize = 9, bold = false) => {
    const font = bold ? fontBold : fontRegular;
    const lines = wrapText(text, font, fontSize, contentWidth);
    for (const line of lines) {
      ensureSpace(14);
      page.drawText(line, {
        x: marginX,
        y,
        size: fontSize,
        font,
        color: rgb(0.12, 0.1, 0.18),
      });
      y -= 13;
    }
    y -= 3;
  };

  // Title block on page 1
  page.drawText('DRIVER EMPLOYMENT APPLICATION SUMMARY', {
    x: marginX,
    y,
    size: 14,
    font: fontBold,
    color: rgb(0.055, 0.043, 0.122),
  });
  y -= 18;

  drawSectionHeading('Application & Position Summary');
  drawField('Reference Number', data.referenceNumber);
  drawField('Submitted Date/Time', data.submittedAt);
  drawField('Opening', data.openingTitle);
  drawField('Terminal', data.terminalLabel);
  drawField('How Applicant Heard', data.howHeard);

  drawSectionHeading('Applicant Identity & Contact');
  drawField('Legal Name', data.legalName);
  drawField('Preferred Name', data.preferredName);
  drawField('Email', data.email);
  drawField('Phone', data.phone);
  drawField('Street Address', data.streetAddress);
  drawField('City / State / ZIP', `${data.city}, ${data.state} ${data.zip}`);
  drawField('Age 21+ Confirmation', data.age21Confirmed);
  drawField('US Work Authorization', data.authorizedToWork);

  drawSectionHeading('CDL & Tractor-Trailer Experience');
  drawField('CDL Class', data.cdlClass);
  drawField('CDL State', data.cdlState);
  drawField('CDL Status', data.cdlStatus);
  drawField('CDL Expiration', data.cdlExpiration);
  drawField('Endorsements', data.endorsements);
  drawField('Total Verifiable Tractor-Trailer Experience (Yrs)', data.totalTractorTrailerYears);
  drawField('Tractor-Trailer Experience in Last 3 Yrs (Yrs)', data.tractorTrailerYearsLast3);
  drawField('Tractor-Trailer Experience in Last 10 Yrs (Yrs)', data.tractorTrailerYearsLast10);
  drawField('Doubles/Triples Experience (Yrs)', data.doublesTriplesYears);
  drawField('Holds Doubles/Triples (T) Endorsement', data.doublesTriplesEndorsement);
  drawField('2 yrs Tractor-Trailer in Last 3 yrs', data.tractorTrailer2of3);
  drawField('5 yrs Tractor-Trailer in Last 10 yrs', data.tractorTrailer5of10);
  if (data.tractorTrailerMonths !== 'Not specified') {
    drawField('Tractor-Trailer Months (Info)', data.tractorTrailerMonths);
  }

  drawSectionHeading('FedEx History, Availability & DOT Medical');
  drawField('Previous FedEx Employment', data.previousFedexEmployment);
  drawField('FedEx ID Status', data.fedexIdStatus);
  drawField('FedEx ID Number', data.fedexIdNumber);
  drawField('Availability', data.availability);
  drawField('DOT Medical Card Status', data.dotMedicalCardStatus);
  drawField('DOT Medical Card Expiration', data.dotMedicalExpiration);

  drawSectionHeading('Employment History');
  drawParagraph('Current / Most Recent Employer', 9.5, true);
  drawField('Employer', data.currentEmployer.employerName);
  drawField('Role / Title', data.currentEmployer.role);
  drawField('Dates', `${data.currentEmployer.startDate} to ${data.currentEmployer.endDate}`);
  drawField('Commercial Driving Relevant', data.currentEmployer.commercialRelevant);
  drawField('Permission to Contact', data.currentEmployer.permissionToContact || 'Not specified');
  drawField('Reason for Leaving', data.currentEmployer.reasonForLeaving);

  if (data.additionalEmployers.length > 0) {
    data.additionalEmployers.forEach((emp, idx) => {
      y -= 4;
      drawParagraph(`Additional Employer #${idx + 1}`, 9.5, true);
      drawField('Employer', emp.employerName);
      drawField('Role / Title', emp.role);
      drawField('Dates', `${emp.startDate} to ${emp.endDate}`);
      drawField('Commercial Driving Relevant', emp.commercialRelevant);
      drawField('Reason for Leaving', emp.reasonForLeaving);
    });
  }

  drawSectionHeading('Certification & Electronic Signature');
  for (const statement of data.certificationStatementsAccepted) {
    drawParagraph(`* ${statement}`, 9, false);
  }
  drawParagraph(data.certificationText, 8.5, false);
  drawField('Typed Signature', data.typedSignature);
  drawField('Signed Date/Time', data.signedAt);

  // Stamp header & page-numbered footer on every page
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawText(FADV_PACKAGE_PDF_HEADER, {
      x: marginX,
      y: 764,
      size: 8.5,
      font: fontBold,
      color: rgb(0.36, 0.35, 0.43),
    });
    p.drawLine({
      start: { x: marginX, y: 756 },
      end: { x: pageWidth - marginX, y: 756 },
      thickness: 0.75,
      color: rgb(0.125, 0.047, 0.471),
    });

    p.drawLine({
      start: { x: marginX, y: 38 },
      end: { x: pageWidth - marginX, y: 38 },
      thickness: 0.5,
      color: rgb(0.82, 0.8, 0.76),
    });
    const pageText = `Page ${idx + 1} of ${totalPages}`;
    p.drawText(pageText, {
      x: pageWidth - marginX - fontRegular.widthOfTextAtSize(pageText, 8.5),
      y: 25,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.36, 0.35, 0.43),
    });
    p.drawText(`Reference: ${asciiClean(data.referenceNumber)}`, {
      x: marginX,
      y: 25,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.36, 0.35, 0.43),
    });
  });

  return pdfDoc.save();
}

type AdminSupabaseClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

interface StorageObjectLike {
  name: string;
  id?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function resolveStorageObjectTimestampMs(obj: StorageObjectLike): number | null {
  const dateStr = obj.created_at || obj.updated_at;
  if (dateStr) {
    const parsed = Date.parse(dateStr);
    if (!Number.isNaN(parsed)) return parsed;
  }
  // Fallback: parse "<epochMs>.zip" filename when metadata timestamps are missing
  const nameMatch = /^(\d{13})\.zip$/i.exec(obj.name);
  if (nameMatch) {
    const num = Number(nameMatch[1]);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

/**
 * Deletes objects in private bucket 'fadv-packages' older than 1 hour.
 * Invoked before package preparation and by the maintenance cron route.
 */
export async function cleanupExpiredFadvPackages(
  admin: AdminSupabaseClient,
  options: { nowMs?: number; maxAgeMs?: number } = {}
): Promise<{ removedCount: number; removedPaths: string[]; error?: string }> {
  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? FADV_PACKAGE_MAX_AGE_MS;

  const listAll = async (prefix: string): Promise<{ items: StorageObjectLike[]; error?: string }> => {
    const items: StorageObjectLike[] = [];
    let offset = 0;
    const limit = 1000;
    while (true) {
      const { data, error } = await admin.storage
        .from(FADV_PACKAGE_BUCKET)
        .list(prefix, { limit, offset });
      if (error) {
        return { items, error: error.message };
      }
      const batch = (data ?? []) as StorageObjectLike[];
      items.push(...batch);
      if (batch.length < limit) break;
      offset += limit;
    }
    return { items };
  };

  const rootRes = await listAll('');
  if (rootRes.error) {
    return { removedCount: 0, removedPaths: [], error: rootRes.error };
  }

  const expiredPaths: string[] = [];

  for (const entry of rootRes.items) {
    if (!entry.id) {
      // Folder prefix (e.g. "<applicationId>")
      const nestedRes = await listAll(entry.name);
      if (nestedRes.error) {
        return { removedCount: 0, removedPaths: [], error: nestedRes.error };
      }
      for (const child of nestedRes.items) {
        if (!child.id) continue;
        const tsMs = resolveStorageObjectTimestampMs(child);
        if (tsMs !== null && nowMs - tsMs > maxAgeMs) {
          expiredPaths.push(`${entry.name}/${child.name}`);
        }
      }
    } else {
      const tsMs = resolveStorageObjectTimestampMs(entry);
      if (tsMs !== null && nowMs - tsMs > maxAgeMs) {
        expiredPaths.push(entry.name);
      }
    }
  }

  let removedCount = 0;
  for (let i = 0; i < expiredPaths.length; i += 100) {
    const chunk = expiredPaths.slice(i, i + 100);
    const { error: removeErr } = await admin.storage.from(FADV_PACKAGE_BUCKET).remove(chunk);
    if (removeErr) {
      return {
        removedCount,
        removedPaths: expiredPaths.slice(0, removedCount),
        error: removeErr.message,
      };
    }
    removedCount += chunk.length;
  }

  return { removedCount, removedPaths: expiredPaths };
}

export function getRequiredFadvPackageFileLabel(kind: FadvPackageSourceFileKind): string {
  return APPLICATION_FILE_KIND_LABELS[kind];
}

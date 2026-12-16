import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import {
  buildFadvPackagePdfData,
  buildFadvPackageZipEntryName,
  cleanupExpiredFadvPackages,
  FADV_PACKAGE_PDF_HEADER,
  generateFadvApplicationPdf,
  isStatusAllowedForFadvPackage,
} from './fadv-package';

function decodePdfContentStrings(operatorStream: string): string {
  const parts: string[] = [];
  // pdf-lib encodes StandardFont text as hex literals <48656c6c6f> or (...) literals
  const tokenRegex = /<([0-9A-Fa-f]+)>|\(([^()]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(operatorStream)) !== null) {
    if (match[1]) {
      parts.push(Buffer.from(match[1], 'hex').toString('latin1'));
    } else if (match[2] !== undefined) {
      parts.push(match[2]);
    }
  }
  return parts.join('\n');
}

function extractPdfOperatorsText(pdfBytes: Uint8Array, doc: PDFDocument): string {
  const chunks: string[] = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      const filter = obj.dict.get(PDFName.of('Filter'));
      const raw = obj.contents;
      let streamStr = '';
      if (filter && String(filter).includes('FlateDecode')) {
        try {
          streamStr = zlib.inflateSync(raw).toString('latin1');
        } catch {
          streamStr = '';
        }
      } else {
        streamStr = Buffer.from(raw).toString('latin1');
      }
      if (streamStr) {
        chunks.push(decodePdfContentStrings(streamStr));
      }
    }
  }
  if (chunks.length === 0) {
    chunks.push(Buffer.from(pdfBytes).toString('latin1'));
  }
  return chunks.join('\n');
}

test('buildFadvPackageZipEntryName uses reference number only and never applicant name', () => {
  assert.equal(
    buildFadvPackageZipEntryName('application_pdf', '52L-2026-AB12'),
    '01_Application_52L-2026-AB12.pdf'
  );
  assert.equal(
    buildFadvPackageZipEntryName('resume', '52L-2026-AB12', 'Jordan_Driver_Resume.docx', ''),
    '02_Resume_52L-2026-AB12.docx'
  );
  assert.equal(
    buildFadvPackageZipEntryName('cdl_front', '52L-2026-AB12', 'IMG_001.HEIC', 'image/heic'),
    '03_CDL_Front_52L-2026-AB12.heic'
  );
  assert.equal(
    buildFadvPackageZipEntryName('cdl_back', '52L-2026-AB12', 'back.png', 'image/png'),
    '04_CDL_Back_52L-2026-AB12.png'
  );
  assert.equal(
    buildFadvPackageZipEntryName('dot_medical_card', '52L-2026-AB12', 'med.pdf', 'application/pdf'),
    '05_DOT_Medical_Card_52L-2026-AB12.pdf'
  );
});

test('isStatusAllowedForFadvPackage permits all six FADV package preparation statuses', () => {
  for (const s of [
    'ready_to_invite_fadv',
    'fadv_package_prepared',
    'fadv_invitation_sent',
    'candidate_completing_fadv',
    'screening_complete_management_review',
    'ready_for_hiring',
  ]) {
    assert.equal(isStatusAllowedForFadvPackage(s), true);
  }
  for (const s of [
    'new',
    'incomplete',
    'ready_for_review',
    'additional_info_required',
    'hired',
    'rejected',
    'fadv_not_cleared',
    'withdrawn',
    'archived',
  ]) {
    assert.equal(isStatusAllowedForFadvPackage(s), false);
  }
});

test('buildFadvPackagePdfData & generateFadvApplicationPdf include approved fields and exclude notes, flags, demographics, tokens, history, recruiter names, and screening data', async () => {
  const syntheticInput = {
    application: {
      reference_number: '52L-2026-FADV99',
      submitted_at: '2026-11-30T15:30:00Z',
      applicant_name: 'Jordan Testdriver',
      preferred_name: 'Jordy',
      email: 'jordan.driver@example.com',
      mobile_phone: '717-555-0199',
      city: 'Lewisberry',
      state: 'PA',
      zip: '17339',
      age_21_confirmed: true,
      is_flex: true,
      flex_preferred_terminal: '170',
      flex_days_available: ['Monday', 'Wednesday', 'Friday'],
      flex_preferred_hours: 'Daytime runs',
      flex_restrictions: 'None',
      fedex_id_status: 'expired_or_former',
      fedex_id_number: 'FX-884422',
      // Excluded fields injected on input to ensure strict allowlist filtering:
      qualification_flags: [{ code: 'flag_secret', label: 'FLAG_SENTINEL_DO_NOT_LEAK', severity: 'review' }],
      notes: 'INTERNAL_NOTE_SENTINEL_DO_NOT_LEAK',
      voluntary_demographics: { race: 'DEMOGRAPHICS_SENTINEL_DO_NOT_LEAK' },
      status_history: [{ to_status: 'STATUS_HISTORY_SENTINEL' }],
      resume_tokens: [{ token: 'TOKEN_SENTINEL' }],
      recruiter_name: 'RECRUITER_NAME_SENTINEL',
      screening_result: 'SCREENING_RESULT_SENTINEL',
      answers: {
        streetAddress: '450 Riverfront Way',
        howHeard: 'employee_referral',
        howHeardDetail: 'Jordan Senior',
        authorizedToWork: 'yes',
        cdlStatus: 'active_cdl_a',
        cdlClass: 'Class A',
        cdlState: 'PA',
        cdlExpiration: '08/2028',
        endorsements: ['Doubles/Triples (T)'],
        totalTractorTrailerYears: '6',
        tractorTrailerYearsLast3: '2.5',
        tractorTrailerYearsLast10: '6',
        doublesTriplesYears: '3.5',
        doublesTriplesEndorsement: 'yes',
        tractorTrailer2of3: 'yes',
        tractorTrailer5of10: 'yes',
        tractorTrailerMonths: '72',
        startAvailability: 'immediate',
        startDateNote: 'Ready Monday',
        dotMedicalCardStatus: 'current',
        dotMedicalExpiration: '05/2027',
        currentEmployerName: 'Keystone Freight LLC',
        currentEmployerRole: 'Linehaul Driver',
        currentEmployerStart: '02/2023',
        currentEmployerIsCurrent: true,
        currentCommercialRelevant: true,
        permissionToContact: 'yes',
        reasonForLeaving: 'Seeking closer terminal',
        additionalEmployers: [
          {
            employerName: 'Central PA Ground Contractor',
            role: 'FedEx Ground Linehaul',
            startDate: '01/2020',
            endDate: '01/2023',
            isCurrent: false,
            commercialRelevant: true,
            reasonForLeaving: 'Route ended',
          },
        ],
        privacyNoticeAcknowledged: true,
        electronicConsentAccepted: true,
        complySafetyAttendanceDrugAlcohol: true,
        certificationAccepted: true,
        // Prohibited / excluded fields smuggled inside answers:
        ssn: 'SSN_SENTINEL_999_00_1111',
        dob: 'DOB_SENTINEL_1980_01_01',
        drivers_license_number: 'DL_NUM_SENTINEL_123456',
        mvr_result: 'MVR_SENTINEL',
        clearinghouse_result: 'CLEARINGHOUSE_SENTINEL',
        drug_test_result: 'DRUG_TEST_SENTINEL',
        background_check_result: 'BG_CHECK_SENTINEL',
        internal_notes: 'INTERNAL_ANSWERS_NOTE_SENTINEL',
      },
    },
    submission: {
      job_title_snapshot: 'Flex Driver Program',
      certification_text: 'I certify all answers are true and complete.',
      typed_signature: 'Jordan Testdriver',
      signed_at: '2026-11-30T15:30:00Z',
    },
    openingTitle: 'Flex Driver Program',
    terminalLabel: 'Terminal 170 (Lewisberry, PA)',
  };

  const pdfData = buildFadvPackagePdfData(
    syntheticInput as unknown as Parameters<typeof buildFadvPackagePdfData>[0]
  );
  const serializedDto = JSON.stringify(pdfData);

  // Excluded sentinels must NOT appear in DTO
  for (const forbidden of [
    'FLAG_SENTINEL_DO_NOT_LEAK',
    'INTERNAL_NOTE_SENTINEL_DO_NOT_LEAK',
    'DEMOGRAPHICS_SENTINEL_DO_NOT_LEAK',
    'STATUS_HISTORY_SENTINEL',
    'TOKEN_SENTINEL',
    'RECRUITER_NAME_SENTINEL',
    'SCREENING_RESULT_SENTINEL',
    'SSN_SENTINEL_999_00_1111',
    'DOB_SENTINEL_1980_01_01',
    'DL_NUM_SENTINEL_123456',
    'MVR_SENTINEL',
    'CLEARINGHOUSE_SENTINEL',
    'DRUG_TEST_SENTINEL',
    'BG_CHECK_SENTINEL',
    'INTERNAL_ANSWERS_NOTE_SENTINEL',
  ]) {
    assert.equal(serializedDto.includes(forbidden), false, `DTO leaked forbidden sentinel: ${forbidden}`);
  }

  const pdfBytes = await generateFadvApplicationPdf(pdfData);
  assert.equal(Buffer.from(pdfBytes.slice(0, 5)).toString('utf8'), '%PDF-');

  const parsedDoc = await PDFDocument.load(pdfBytes);
  assert.ok(parsedDoc.getPageCount() >= 1);

  const renderedStreamText = extractPdfOperatorsText(pdfBytes, parsedDoc);

  // Approved fields & required header/footer must appear in PDF stream text
  for (const expected of [
    FADV_PACKAGE_PDF_HEADER,
    '52L-2026-FADV99',
    'Jordan Testdriver',
    '450 Riverfront Way',
    'Current Employee Referral',
    'Jordan Senior',
    '08/2028',
    'Total Verifiable Tractor-Trailer Experience (Yrs)',
    '3.5',
    'FX-884422',
    'Keystone Freight LLC',
    'Central PA Ground Contractor',
    'I certify all answers are true and complete.',
    `Page 1 of ${parsedDoc.getPageCount()}`,
  ]) {
    assert.ok(
      renderedStreamText.includes(expected),
      `Expected rendered PDF to contain: ${expected}`
    );
  }

  // Excluded sentinels must NEVER appear in rendered PDF
  for (const forbidden of [
    'FLAG_SENTINEL_DO_NOT_LEAK',
    'INTERNAL_NOTE_SENTINEL_DO_NOT_LEAK',
    'DEMOGRAPHICS_SENTINEL_DO_NOT_LEAK',
    'STATUS_HISTORY_SENTINEL',
    'TOKEN_SENTINEL',
    'RECRUITER_NAME_SENTINEL',
    'SCREENING_RESULT_SENTINEL',
    'SSN_SENTINEL_999_00_1111',
    'DOB_SENTINEL_1980_01_01',
    'DL_NUM_SENTINEL_123456',
  ]) {
    assert.equal(
      renderedStreamText.includes(forbidden),
      false,
      `Rendered PDF leaked forbidden sentinel: ${forbidden}`
    );
  }

  // Simplified Flex DTO (no legacy terminal/day preferences) uses clean Driver Portal wording
  const simplifiedFlexDto = buildFadvPackagePdfData({
    application: {
      ...syntheticInput.application,
      flex_preferred_terminal: null,
      flex_days_available: [],
      flex_preferred_hours: null,
      flex_restrictions: null,
    },
    submission: syntheticInput.submission,
    openingTitle: 'Flex Driver Program',
    terminalLabel: 'No assigned terminal',
  } as unknown as Parameters<typeof buildFadvPackagePdfData>[0]);
  assert.match(simplifiedFlexDto.availability, /Driver Portal/i);
  assert.equal(simplifiedFlexDto.availability.includes('Flex Preferred Terminal'), false);
});

test('cleanupExpiredFadvPackages removes only objects older than 1 hour inside nested folders', async () => {
  const nowMs = Date.UTC(2026, 11, 1, 12, 0, 0);
  const removedBatches: string[][] = [];

  const mockAdmin = {
    storage: {
      from: (bucket: string) => {
        assert.equal(bucket, 'fadv-packages');
        return {
          list: async (prefix: string) => {
            if (prefix === '') {
              return {
                data: [
                  { name: 'app-1', id: null },
                  { name: 'app-2', id: null },
                ],
                error: null,
              };
            }
            if (prefix === 'app-1') {
              return {
                data: [
                  {
                    name: 'old.zip',
                    id: 'obj-1',
                    created_at: new Date(nowMs - 61 * 60 * 1000).toISOString(),
                  },
                  {
                    name: 'fresh.zip',
                    id: 'obj-2',
                    created_at: new Date(nowMs - 15 * 60 * 1000).toISOString(),
                  },
                ],
                error: null,
              };
            }
            return {
              data: [
                {
                  name: 'exact_edge.zip',
                  id: 'obj-3',
                  created_at: new Date(nowMs - 60 * 60 * 1000).toISOString(),
                },
                {
                  name: 'very_old.zip',
                  id: 'obj-4',
                  created_at: new Date(nowMs - 3 * 60 * 60 * 1000).toISOString(),
                },
              ],
              error: null,
            };
          },
          remove: async (paths: string[]) => {
            removedBatches.push(paths);
            return { data: paths, error: null };
          },
        };
      },
    },
  };

  const result = await cleanupExpiredFadvPackages(
    mockAdmin as unknown as Parameters<typeof cleanupExpiredFadvPackages>[0],
    { nowMs }
  );

  assert.equal(result.removedCount, 2);
  assert.deepEqual(result.removedPaths, ['app-1/old.zip', 'app-2/very_old.zip']);
  assert.deepEqual(removedBatches, [['app-1/old.zip', 'app-2/very_old.zip']]);
});

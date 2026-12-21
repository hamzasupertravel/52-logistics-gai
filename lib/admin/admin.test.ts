import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {
  findForbiddenLocationField,
  isSafePublicHttpsUrl,
  adminJobMutationSchema,
  adminSettingsUpdateSchema,
  adminTerminalSchema,
  adminSocialLinkSchema,
} from './validation';
import { evaluateAllLaunchGates, type LaunchChecklistSnapshot } from './launch-gates';
import { buildReportCsv, buildReportPdf, escapeCsvCell } from './reports';
import { buildDerivativeFilename, generateApprovedWebpDerivatives, inspectMediaBuffer } from './media';

test('findForbiddenLocationField rejects Metuchen and Fairless Hills across admin fields', () => {
  assert.equal(
    findForbiddenLocationField({
      title: 'Terminal 170 Linehaul URR',
      standardCopy: 'Based at Terminal 170 (Lewisberry, PA).',
    }),
    null
  );

  const metuchenErr = findForbiddenLocationField({
    title: 'Linehaul URR',
    summary: 'Dispatched near Metuchen NJ',
  });
  assert.ok(metuchenErr && metuchenErr.includes('summary'));

  const fairlessErr = findForbiddenLocationField({
    standardCopy: 'Supporting Fairless Hills yard',
  });
  assert.ok(fairlessErr && fairlessErr.includes('standardCopy'));
});

test('isSafePublicHttpsUrl blocks non-https and SSRF private/loopback targets', () => {
  assert.equal(isSafePublicHttpsUrl('https://apps.apple.com/us/app/motive-driver/id706401738'), true);
  assert.equal(isSafePublicHttpsUrl('http://apps.apple.com/test'), false);
  assert.equal(isSafePublicHttpsUrl('https://localhost:3000/admin'), false);
  assert.equal(isSafePublicHttpsUrl('https://127.0.0.1/status'), false);
  assert.equal(isSafePublicHttpsUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafePublicHttpsUrl('https://10.0.0.5/internal'), false);
  assert.equal(isSafePublicHttpsUrl('https://192.168.1.10/router'), false);
});

test('evaluateAllLaunchGates enforces smtp_live_test and keeps db_security_fix blocked (A5)', () => {
  const baseSnapshot: LaunchChecklistSnapshot = {
    environment: 'production',
    smtpConfigured: false,
    supabasePublicConfigured: true,
    supabaseAdminConfigured: true,
    cronSecretConfigured: true,
    documentUploadSecretConfigured: true,
    settingsMap: {
      smtp_delivery_verified: { verified: false, value: { test_email_delivered: false } },
      company_address: {
        verified: true,
        value: {
          street: '510 Industrial Dr. & 111 Fulling Mill Rd.',
          city: 'Lewisberry & Middletown',
          state: 'PA',
          zip: '17339 / 17057',
        },
      },
      brand_qualifier: { verified: true, value: {} },
      retention_policy: { verified: true, value: {} },
      fadv_portal_config: { verified: true, value: {} },
      cdl_upload_enabled: { verified: true, value: {} },
      dot_medical_upload_enabled: { verified: true, value: {} },
      voluntary_demographics_enabled: { verified: true, value: {} },
      staging_banner: { verified: true, value: { owner_uat_signed_off: true } },
    },
    counts: {
      publishedJobs: 6,
      ownerApprovedJobs: 6,
      approvedPages: 10,
      totalPages: 10,
      legalDraftPagesPending: 0,
      approvedLogos: 1,
      approvedPhotos: 8,
      heldMediaRemaining: 3,
      publishedHeldMediaViolation: false,
      approvedModules: 6,
      totalModules: 6,
      hasApprovedCurrentHandbook: true,
      approvedSafetyTopics: 9,
      totalSafetyTopics: 9,
      requiredSystemsCount: 5,
      requiredSystemsApprovedAndTested: 5,
      tripBuddyApproved: true,
      avrApproved: true,
      gateAccessApproved: true,
      activeSocialLinksCount: 1,
      verifiedSocialLinksCount: 1,
      activeApprovedEmailTemplatesCount: 10,
      totalEmailTemplatesCount: 10,
    },
  };

  const blocked = evaluateAllLaunchGates(baseSnapshot);
  assert.equal(blocked.productionBlocked, true);
  assert.equal(blocked.items.find((i) => i.id === 'smtp_live_test')?.status, 'blocked');
  assert.equal(blocked.items.find((i) => i.id === 'db_security_fix')?.status, 'blocked');
  assert.equal(
    blocked.items.find((i) => i.id === 'fadv_portal_package_confirmation')?.status,
    'blocked'
  );

  const withSmtpPassed = evaluateAllLaunchGates({
    ...baseSnapshot,
    smtpConfigured: true,
    settingsMap: {
      ...baseSnapshot.settingsMap,
      smtp_delivery_verified: {
        verified: true,
        value: { test_email_delivered: true, last_verified_recipient: 'owner@52logisticsinc.com' },
      },
    },
  });
  assert.equal(withSmtpPassed.items.find((i) => i.id === 'smtp_live_test')?.status, 'pass');
  // A5: Open critical DB security gate keeps production launch blocked until applied & tested
  assert.equal(withSmtpPassed.items.find((i) => i.id === 'db_security_fix')?.status, 'blocked');
  assert.equal(
    withSmtpPassed.items.find((i) => i.id === 'fadv_portal_package_confirmation')?.status,
    'blocked'
  );
  assert.equal(withSmtpPassed.productionBlocked, true);

  // approved_system_links_30d: passes when approved systems tested in 30d >= total with links; pending otherwise
  assert.equal(
    withSmtpPassed.items.find((i) => i.id === 'approved_system_links_30d')?.status,
    'pending'
  );
  const withLinksTested = evaluateAllLaunchGates({
    ...baseSnapshot,
    counts: {
      ...baseSnapshot.counts,
      approvedSystemsWithLinksCount: 5,
      approvedSystemsTestedWithin30Days: 5,
    },
  });
  assert.equal(
    withLinksTested.items.find((i) => i.id === 'approved_system_links_30d')?.status,
    'pass'
  );
  assert.equal(
    withLinksTested.items.find((i) => i.id === 'document_upload_secret')?.status,
    'pass'
  );

  const missingUploadSecret = evaluateAllLaunchGates({
    ...baseSnapshot,
    documentUploadSecretConfigured: false,
  });
  assert.equal(
    missingUploadSecret.items.find((i) => i.id === 'document_upload_secret')?.status,
    'blocked'
  );
});

test('CSV formula escaping neutralizes formula injection and buildReportPdf outputs valid PDF bytes', async () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('Linehaul, Lewisberry'), '"Linehaul, Lewisberry"');

  const sampleReport = {
    type: 'applications' as const,
    title: 'Completed Applications Report',
    description: 'Test report',
    generatedAt: '2026-11-25T12:00:00Z',
    columns: ['Reference', 'Applicant', 'Status'],
    rows: [['52L-2026-0001', 'Jordan Driver', 'ready_for_review']],
    highlights: [{ label: 'Total', value: '1' }],
  };

  const csv = buildReportCsv(sampleReport);
  assert.ok(csv.includes('52L-2026-0001,Jordan Driver,ready_for_review'));

  const pdfBytes = await buildReportPdf(sampleReport);
  assert.ok(pdfBytes.length > 500);
  const header = Buffer.from(pdfBytes.slice(0, 5)).toString('utf8');
  assert.equal(header, '%PDF-');
});

test('Sharp media helper validates image buffer, hashes sha256, and generates derivative WebPs', async () => {
  const pngBuffer = await sharp({
    create: {
      width: 800,
      height: 500,
      channels: 3,
      background: { r: 32, g: 12, b: 120 },
    },
  })
    .png()
    .toBuffer();

  const meta = await inspectMediaBuffer(pngBuffer);
  assert.equal(meta.width, 800);
  assert.equal(meta.height, 500);
  assert.equal(meta.orientation, 'landscape');
  assert.equal(meta.sha256.length, 64);

  const derivatives = await generateApprovedWebpDerivatives({
    sourceBuffer: pngBuffer,
    unitNumber: '529064',
    assetSet: 'Set A',
  });
  assert.ok(derivatives.some((d) => d.width === 768));
  assert.ok(derivatives.some((d) => d.width === 320));
  assert.equal(
    buildDerivativeFilename({
      unitOrSubject: '529064',
      viewOrSet: 'Set A',
      statusTag: 'approved',
      width: 768,
    }),
    '52logistics_529064_set_a_approved_768.webp'
  );
});

test('admin schemas enforce valid inputs including Terminals and Social Link verification', () => {
  const validJob = adminJobMutationSchema.safeParse({
    slug: 't170-linehaul-sun-thu',
    title: 'Terminal 170 Linehaul URR',
    positionType: 'Linehaul URR',
    daysSchedule: 'Sunday–Thursday',
    hoursSchedule: '9:30 AM until finished',
    terminalLocation: 'Terminal 170 — 510 Industrial Dr., Lewisberry, PA 17339',
    standardCopy: 'Based at Terminal 170 (Lewisberry, PA). Subject to operational needs.',
    paySummary: 'Historical 1,600–2,000 miles/week, $0.65–$0.80 CPM.',
    benefitsSummary: 'Home daily.',
    qualificationsSummary: 'Active Class A CDL with Doubles/Triples.',
    status: 'published',
  });
  assert.equal(validJob.success, true);

  const validTerminal = adminTerminalSchema.safeParse({
    code: '176',
    name: 'Terminal 176',
    street: '111 Fulling Mill Rd.',
    city: 'Middletown',
    state: 'PA',
    zip: '17057',
    operationTypes: 'Hybrid and P&D URR',
    isActive: true,
    addressVerified: false,
    mapPinEnabled: false,
  });
  assert.equal(validTerminal.success, true);

  const incompleteSocialLink = adminSocialLinkSchema.safeParse({
    platform: 'indeed',
    label: '52 Logistics on Indeed',
    url: 'https://www.indeed.com/cmp/52-Logistics-Inc',
    accessibleLabel: '52 Logistics Indeed postings (opens in new tab)',
    isActive: true,
    ownerApproved: true,
  });
  assert.equal(incompleteSocialLink.success, false);

  const validSocialLink = adminSocialLinkSchema.safeParse({
    platform: 'indeed',
    label: '52 Logistics on Indeed',
    url: 'https://www.indeed.com/cmp/52-Logistics-Inc',
    accessibleLabel: '52 Logistics Indeed postings (opens in new tab)',
    verifierName: 'Owner Reviewer',
    verifiedAt: '2026-11-29T12:00:00Z',
    placement: 'careers_and_footer',
    campaignCode: 'STG-INDEED-01',
    isActive: true,
    ownerApproved: true,
  });
  assert.equal(validSocialLink.success, true);

  const validSocialLinkWithoutCampaign = adminSocialLinkSchema.safeParse({
    platform: 'indeed',
    label: '52 Logistics on Indeed',
    url: 'https://www.indeed.com/cmp/52-Logistics-Inc',
    accessibleLabel: '52 Logistics Indeed postings (opens in new tab)',
    verifierName: 'Owner Reviewer',
    verifiedAt: '2026-11-29T12:00:00Z',
    placement: 'careers_and_footer',
    isActive: true,
    ownerApproved: true,
  });
  assert.equal(validSocialLinkWithoutCampaign.success, true);

  const validSetting = adminSettingsUpdateSchema.safeParse({
    key: 'dot_medical_upload_enabled',
    verified: true,
    value: { enabled: true, reason: 'Owner approved conditional upload.' },
  });
  assert.equal(validSetting.success, true);

  const validCdlSetting = adminSettingsUpdateSchema.safeParse({
    key: 'cdl_upload_enabled',
    verified: true,
    value: { enabled: true, reason: 'Owner approved CDL front/back uploads.' },
  });
  assert.equal(validCdlSetting.success, true);

  const validMinDoubles = adminSettingsUpdateSchema.safeParse({
    key: 'min_doubles_triples_years',
    verified: true,
    value: { years: 2, reason: 'Minimum 2 years doubles/triples experience.' },
  });
  assert.equal(validMinDoubles.success, true);

  const validMinDoublesZero = adminSettingsUpdateSchema.safeParse({
    key: 'min_doubles_triples_years',
    verified: true,
    value: { years: 0 },
  });
  assert.equal(validMinDoublesZero.success, true);

  const invalidMinDoublesNegative = adminSettingsUpdateSchema.safeParse({
    key: 'min_doubles_triples_years',
    verified: true,
    value: { years: -1 },
  });
  assert.equal(invalidMinDoublesNegative.success, false);

  const invalidMinDoublesTooHigh = adminSettingsUpdateSchema.safeParse({
    key: 'min_doubles_triples_years',
    verified: true,
    value: { years: 21 },
  });
  assert.equal(invalidMinDoublesTooHigh.success, false);
});

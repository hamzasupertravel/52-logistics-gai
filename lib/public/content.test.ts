import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FALLBACK_JOBS,
  FALLBACK_MODULES,
  FALLBACK_SAFETY_TOPICS,
  FALLBACK_SYSTEMS,
  FALLBACK_TERMINALS,
  shouldShowFlexCopy,
  shouldShowJobCompensation,
  VERBATIM_FLEX_COPY,
  type PublicSiteSettings,
} from './content';
import {
  APPROVED_ABOUT_PARAGRAPHS,
  APPROVED_CONTACT_COPY,
  APPROVED_FAQ_ITEMS,
  APPROVED_FLEX_QUALIFICATIONS,
  APPROVED_HOME_COPY,
  APPROVED_SCHEDULED_QUALIFICATIONS,
  APPROVED_WHY_DRIVE_ITEMS,
} from './approved-copy';
import { buildJobPostingsJsonLd, buildOrganizationJsonLd } from './seo';
import { assertNoForbiddenLocations } from '../domain/rules';

test('Terminals fallback seeds Terminal 170 — Harrisburg and Terminal 176 — East Harrisburg unverified', () => {
  assert.equal(FALLBACK_TERMINALS.length, 2);
  assert.equal(FALLBACK_TERMINALS[0].code, '170');
  assert.equal(FALLBACK_TERMINALS[0].name, 'Terminal 170 — Harrisburg');
  assert.equal(FALLBACK_TERMINALS[0].city, 'Lewisberry');
  assert.equal(FALLBACK_TERMINALS[0].zip, '17339');
  assert.equal(FALLBACK_TERMINALS[0].address_verified, false);
  assert.equal(FALLBACK_TERMINALS[0].map_pin_enabled, false);

  assert.equal(FALLBACK_TERMINALS[1].code, '176');
  assert.equal(FALLBACK_TERMINALS[1].name, 'Terminal 176 — East Harrisburg');
  assert.equal(FALLBACK_TERMINALS[1].operation_types, 'Hybrid URR and P&D URR');
  assert.equal(FALLBACK_TERMINALS[1].city, 'Middletown');
  assert.equal(FALLBACK_TERMINALS[1].zip, '17057');
  assert.equal(FALLBACK_TERMINALS[1].address_verified, false);
  assert.equal(FALLBACK_TERMINALS[1].map_pin_enabled, false);
});

test('Careers fallback contains the 6 SRS v4.6 openings with pay_summary and unapproved details', () => {
  assert.equal(FALLBACK_JOBS.length, 6);

  const expected = [
    ['Terminal 170 — Harrisburg Linehaul URR', 'Sunday–Thursday', '9:30 AM until finished'],
    ['Terminal 170 — Harrisburg Linehaul URR', 'Tuesday–Saturday', '9:30 AM until finished'],
    ['Terminal 176 — East Harrisburg URR', 'Sunday–Friday', '3:00 PM–2:00 AM'],
    ['Terminal 176 — East Harrisburg URR', 'Monday–Friday', '3:00 PM–2:00 AM'],
    ['Terminal 176 — East Harrisburg URR', 'Monday–Friday', '2:00 PM–1:00 AM'],
    ['Flex Driver Program', 'Shift-Based (No Fixed Schedule)', 'Shifts posted in Driver Portal once approved'],
  ];

  FALLBACK_JOBS.forEach((job, idx) => {
    assert.equal(job.title, expected[idx][0]);
    assert.equal(job.days_schedule, expected[idx][1]);
    assert.equal(job.hours_schedule, expected[idx][2]);
    assert.equal(job.details_owner_approved, false);
    assert.ok(job.pay_summary && job.pay_summary.length > 0);
    assert.ok(job.qualifications_summary && job.qualifications_summary.length > 0);
    if (job.slug === 'flex-driver-program') {
      assert.equal(job.terminal_id, null);
      assert.equal(job.qualifications_summary, APPROVED_FLEX_QUALIFICATIONS);
    } else {
      assert.equal(job.qualifications_summary, APPROVED_SCHEDULED_QUALIFICATIONS);
      assert.equal(/doubles|triples|clean mvr/i.test(job.qualifications_summary), false);
    }
    assertNoForbiddenLocations(JSON.stringify(job), `job[${idx}]`);
  });
});

test('Compensation & Flex copy staging controls show Pending confirmation in staging and hide unapproved in prod', () => {
  const settings: PublicSiteSettings = {
    address: {
      street: '510 Industrial Dr. (Terminal 170) & 111 Fulling Mill Rd. (Terminal 176)',
      city: 'Lewisberry & Middletown',
      state: 'PA',
      zip: '17339 / 17057',
      terminal: 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)',
      map_pin_enabled: false,
      verified: false,
    },
    brandQualifier: {
      text: '52 Logistics, Inc. is an independent contracted service provider.',
      verified: false,
    },
    contacts: {
      recruiting: 'recruiting@52logisticsinc.com',
      office: 'office@52logisticsinc.com',
    },
    stagingReviewControls: {
      showUnapprovedCompensationInStaging: true,
      showFlexCopyInStaging: true,
      ownerApproved: false,
    },
  };

  assert.deepEqual(shouldShowJobCompensation(FALLBACK_JOBS[0], settings, true), {
    show: true,
    pendingConfirmation: true,
  });
  assert.deepEqual(shouldShowJobCompensation(FALLBACK_JOBS[0], settings, false), {
    show: false,
    pendingConfirmation: false,
  });

  assert.deepEqual(shouldShowFlexCopy({ blockApprovalState: 'draft', settings, stagingMode: true }), {
    show: true,
    pendingConfirmation: true,
  });
  assert.deepEqual(shouldShowFlexCopy({ blockApprovalState: 'draft', settings, stagingMode: false }), {
    show: false,
    pendingConfirmation: false,
  });
  assert.ok(VERBATIM_FLEX_COPY.includes('$300 per day worked'));
});

test('Public resource previews contain zero forbidden locations and hide unapproved Trip Buddy URLs', () => {
  assert.equal(FALLBACK_MODULES.length, 6);
  assert.equal(FALLBACK_SAFETY_TOPICS.length, 8);
  assert.equal(FALLBACK_SYSTEMS.length, 6);

  assertNoForbiddenLocations(JSON.stringify(FALLBACK_MODULES), 'FALLBACK_MODULES');
  assertNoForbiddenLocations(JSON.stringify(FALLBACK_SAFETY_TOPICS), 'FALLBACK_SAFETY_TOPICS');
  assertNoForbiddenLocations(JSON.stringify(FALLBACK_SYSTEMS), 'FALLBACK_SYSTEMS');

  const tripBuddy = FALLBACK_SYSTEMS.find((s) => s.slug === 'trip-buddy');
  assert.ok(tripBuddy);
  assert.equal(tripBuddy.owner_approved, false);
  assert.equal(tripBuddy.is_restricted, true);
});

test('Organization JSON-LD emits multi-terminal Lewisberry and Middletown locations without street addresses until verified', () => {
  const settings: PublicSiteSettings = {
    address: {
      street: '510 Industrial Dr. (Terminal 170) & 111 Fulling Mill Rd. (Terminal 176)',
      city: 'Lewisberry & Middletown',
      state: 'PA',
      zip: '17339 / 17057',
      terminal: 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)',
      map_pin_enabled: false,
      verified: false,
    },
    brandQualifier: {
      text: '52 Logistics, Inc. is an independent contracted service provider.',
      verified: false,
    },
    contacts: {
      recruiting: 'recruiting@52logisticsinc.com',
      office: 'office@52logisticsinc.com',
    },
    stagingReviewControls: {
      showUnapprovedCompensationInStaging: true,
      showFlexCopyInStaging: true,
      ownerApproved: false,
    },
  };

  const unverifiedSchema = buildOrganizationJsonLd(settings, [], FALLBACK_TERMINALS) as Record<string, unknown>;
  assert.deepEqual(unverifiedSchema.areaServed, ['Lewisberry, PA', 'Middletown, PA']);
  const locs = unverifiedSchema.location as Array<{ address: Record<string, string> }>;
  assert.equal(locs.length, 2);
  assert.equal(locs[0].address.addressLocality, 'Lewisberry');
  assert.equal(locs[0].address.streetAddress, undefined);
  assert.equal(locs[1].address.addressLocality, 'Middletown');
  assertNoForbiddenLocations(JSON.stringify(unverifiedSchema), 'orgJsonLd');

  const verifiedTerminals = FALLBACK_TERMINALS.map((t) => ({ ...t, address_verified: true }));
  const verifiedSchema = buildOrganizationJsonLd(settings, [], verifiedTerminals) as Record<string, unknown>;
  const verifiedLocs = verifiedSchema.location as Array<{ address: Record<string, string> }>;
  assert.equal(verifiedLocs[0].address.streetAddress, '510 Industrial Dr.');
  assert.equal(verifiedLocs[1].address.streetAddress, '111 Fulling Mill Rd.');
});

test('JobPosting JSON-LD emits 6 SRS v4.5 PA jobs with Lewisberry/Middletown locations and omits unapproved salary', () => {
  const schemas = buildJobPostingsJsonLd(FALLBACK_JOBS);
  assert.equal(schemas.length, 6);
  for (const schema of schemas) {
    assert.equal('baseSalary' in schema, false);
    assertNoForbiddenLocations(JSON.stringify(schema), 'jobSchema');
  }
  assert.equal(
    (schemas[0].jobLocation as { address: { addressLocality: string } }).address.addressLocality,
    'Lewisberry'
  );
  assert.equal(
    (schemas[2].jobLocation as { address: { addressLocality: string } }).address.addressLocality,
    'Middletown'
  );
  assert.ok(Array.isArray(schemas[5].jobLocation));
});

test('Approved public copy defaults match exact SRS v4.5 approved wording including Harrisburg', () => {
  assert.equal(APPROVED_HOME_COPY.heroHeadline, 'Move Your Career Forward with 52 Logistics.');
  assert.equal(
    APPROVED_HOME_COPY.heroSupporting,
    'Join a professional Harrisburg-area transportation team built around safety, accountability, reliable equipment, and respect for the people behind every mile.'
  );
  assert.deepEqual(APPROVED_HOME_COPY.trustPoints, [
    'Terminal 170 and Terminal 176',
    'Structured Onboarding',
    'Safety-First Operations',
  ]);
  assert.equal(
    APPROVED_HOME_COPY.driverRespectSection,
    'At 52 Logistics, drivers are not treated like numbers. We provide clear expectations, organized onboarding, direct access to required resources, and a professional support system designed to help qualified drivers succeed from application through day-to-day operations.'
  );
  assert.equal(
    APPROVED_HOME_COPY.closingCta,
    'Ready for your next opportunity? Review the current Harrisburg openings and submit one secure application today.'
  );

  assert.deepEqual(
    APPROVED_WHY_DRIVE_ITEMS.map((item) => item.body),
    [
      'Harrisburg-based operation with clearly published schedules.',
      'Professional fleet presentation and organized operating standards.',
      'Structured application, screening handoff, onboarding, and Driver Academy.',
      'Direct access to required apps, procedures, safety resources, and company contacts.',
      'Clear acknowledgement and communication records so drivers know what is required.',
      'A safety-first culture built on accountability, communication, and respect.',
    ]
  );

  assert.deepEqual(
    APPROVED_ABOUT_PARAGRAPHS.map((p) => p.body),
    [
      '52 Logistics, Inc. is a Pennsylvania-based independent contracted service provider supporting FedEx operations from Terminal 170 in Lewisberry and Terminal 176 in Middletown. We focus on dependable service, safe operating practices, well-maintained equipment, and disciplined communication.',
      'Our company was built on the belief that strong transportation performance starts with strong people. We set clear expectations, provide structured onboarding, centralize the tools and information drivers need, and maintain direct communication between drivers and management. From the application process through ongoing training and company announcements, our goal is to make every step organized, professional, and easy to follow.',
      'Our drivers support local linehaul relay, hybrid, pickup and delivery, and as-needed Flex coverage. We value safety, accountability, punctuality, care of equipment, accurate documentation, customer service, and respect for customers, terminal partners, the public, and one another.',
      'We are continuing to strengthen our company through better systems, better training access, and a driver-centered digital experience. Qualified professionals who take pride in doing the job correctly are invited to explore our current opportunities.',
    ]
  );

  assert.equal(
    APPROVED_CONTACT_COPY,
    'For recruiting questions, application assistance, or information about current openings, contact recruiting@52logisticsinc.com. For general company matters, contact office@52logisticsinc.com. Do not email Social Security numbers, driver’s-license images, background-check documents, drug-testing records, medical details, passwords, or gate-access information.'
  );

  assert.deepEqual(
    APPROVED_FAQ_ITEMS.map((item) => ({ q: item.question, a: item.answer })),
    [
      {
        q: 'Where is 52 Logistics based?',
        a: 'We operate from Terminal 170 in Lewisberry and Terminal 176 in Middletown, Pennsylvania.',
      },
      {
        q: 'How do I apply?',
        a: 'Choose an opening on the Careers page and complete the secure application. You may save and return using your private resume link.',
      },
      {
        q: 'Does applying guarantee employment?',
        a: 'No. Submission begins the review process and does not create an employment agreement or guarantee an interview, screening invitation, or position.',
      },
      {
        q: 'What happens after I apply?',
        a: 'Recruiting reviews your application. Qualified candidates advance to First Advantage for required pre-employment screening. After successful completion and required FedEx approval, candidates may move forward with hiring and company onboarding.',
      },
      {
        q: 'Should I send sensitive documents by email?',
        a: 'No. Use only the secure method provided by recruiting or the approved third-party provider.',
      },
      {
        q: 'Can I apply from my phone?',
        a: 'Yes. The complete application, signature, save/resume, and approved uploads must work on current iPhone and Android browsers.',
      },
    ]
  );

  const combinedApprovedText = JSON.stringify({
    APPROVED_HOME_COPY,
    APPROVED_WHY_DRIVE_ITEMS,
    APPROVED_ABOUT_PARAGRAPHS,
    APPROVED_CONTACT_COPY,
    APPROVED_FAQ_ITEMS,
    APPROVED_SCHEDULED_QUALIFICATIONS,
    APPROVED_FLEX_QUALIFICATIONS,
  });
  assert.equal(/central pa|central pennsylvania|home daily operations/i.test(combinedApprovedText), false);
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FALLBACK_JOBS,
  FALLBACK_MODULES,
  FALLBACK_SAFETY_TOPICS,
  FALLBACK_SYSTEMS,
  type PublicSiteSettings,
} from './content';
import { buildJobPostingsJsonLd, buildOrganizationJsonLd } from './seo';
import { assertNoForbiddenLocations } from '../domain/rules';

test('Careers fallback contains exactly the six required Harrisburg openings', () => {
  assert.equal(FALLBACK_JOBS.length, 6);

  const expected = [
    ['Linehaul URR', 'Sunday–Thursday', '9:30 AM until finished'],
    ['Linehaul URR', 'Tuesday–Saturday', '9:30 AM until finished'],
    ['P&D URR', 'Monday–Friday', '9:30 AM until finished'],
    ['Hybrid URR', 'Monday–Friday', '2:00 PM–1:00 AM'],
    ['Hybrid URR', 'Monday–Friday', '4:00 PM–11:00 PM'],
    ['Spare URR', 'Friday–Monday', 'Times TBD'],
  ];

  FALLBACK_JOBS.forEach((job, idx) => {
    assert.equal(job.title, expected[idx][0]);
    assert.equal(job.days_schedule, expected[idx][1]);
    assert.equal(job.hours_schedule, expected[idx][2]);
    assert.equal(job.terminal_location, 'FedEx – Harrisburg, Terminal 170');
    assert.equal(job.details_owner_approved, false);
    assertNoForbiddenLocations(JSON.stringify(job), `job[${idx}]`);
  });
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

test('Organization JSON-LD omits street address until verified and includes Harrisburg', () => {
  const settings: PublicSiteSettings = {
    address: {
      street: '510 Industrial Dr.',
      city: 'Harrisburg',
      state: 'PA',
      zip: '17339',
      terminal: 'FedEx – Harrisburg, Terminal 170',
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
  };

  const unverifiedSchema = buildOrganizationJsonLd(settings, []) as Record<string, unknown>;
  assert.equal(unverifiedSchema.address, undefined);
  assert.ok(unverifiedSchema.areaServed);
  assertNoForbiddenLocations(JSON.stringify(unverifiedSchema), 'orgJsonLd');

  const verifiedSchema = buildOrganizationJsonLd(
    { ...settings, address: { ...settings.address, verified: true } },
    []
  ) as Record<string, unknown>;
  assert.ok(verifiedSchema.address);
});

test('JobPosting JSON-LD emits 6 Harrisburg PA jobs and omits unapproved salary', () => {
  const schemas = buildJobPostingsJsonLd(FALLBACK_JOBS);
  assert.equal(schemas.length, 6);
  for (const schema of schemas) {
    assert.equal(schema.jobLocation.address.addressLocality, 'Harrisburg');
    assert.equal(schema.jobLocation.address.addressRegion, 'PA');
    assert.equal('baseSalary' in schema, false);
    assertNoForbiddenLocations(JSON.stringify(schema), 'jobSchema');
  }
});

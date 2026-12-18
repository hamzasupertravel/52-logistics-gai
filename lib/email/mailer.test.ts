import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SMTP_NOT_CONFIGURED_REASON,
  interpolateTemplate,
  sendPlatformEmail,
} from './mailer';
import { EMAIL_TEMPLATE_CATALOG, evaluateLaunchEmailGate } from './templates';
import { isStaging } from '../env';

test('SMTP_NOT_CONFIGURED_REASON matches exact deferred email wording', () => {
  assert.equal(SMTP_NOT_CONFIGURED_REASON, 'Not sent: SMTP not configured');
});

test('interpolateTemplate replaces placeholders and blanks missing keys safely', () => {
  const rendered = interpolateTemplate(
    'Ref {{reference_number}} for {{position_title}} ({{missing}})',
    { reference_number: '52L-1001', position_title: 'Linehaul URR' }
  );
  assert.equal(rendered, 'Ref 52L-1001 for Linehaul URR ()');
});

test('EMAIL_TEMPLATE_CATALOG defines all required SRS event keys including document_expiry_reminder', () => {
  const keys = EMAIL_TEMPLATE_CATALOG.map((t) => t.event_key);
  assert.deepEqual(keys, [
    'application_received',
    'incomplete_application',
    'recruiter_alert',
    'missing_item',
    'portal_invitation',
    'onboarding_assigned',
    'acknowledgement_assigned',
    'safety_meeting',
    'onboarding_completed',
    'email_failure',
    'document_expiry_reminder',
  ]);
});

test('production Launch Checklist blocks launch until SMTP is configured and test email delivers', () => {
  assert.equal(
    evaluateLaunchEmailGate({
      environment: 'staging',
      smtpConfigured: false,
      testEmailDelivered: false,
    }).blocked,
    false
  );

  const prodNoSmtp = evaluateLaunchEmailGate({
    environment: 'production',
    smtpConfigured: false,
    testEmailDelivered: false,
  });
  assert.equal(prodNoSmtp.blocked, true);

  const prodUntested = evaluateLaunchEmailGate({
    environment: 'production',
    smtpConfigured: true,
    testEmailDelivered: false,
  });
  assert.equal(prodUntested.blocked, true);

  const prodReady = evaluateLaunchEmailGate({
    environment: 'production',
    smtpConfigured: true,
    testEmailDelivered: true,
  });
  assert.equal(prodReady.blocked, false);
  assert.equal(prodReady.reason, null);
});

test('sendPlatformEmail never crashes when SMTP is unconfigured and returns exact deferred error', async () => {
  const prevHost = process.env.SMTP_HOST;
  delete process.env.SMTP_HOST;
  try {
    const result = await sendPlatformEmail({
      eventKey: 'portal_invitation',
      to: 'driver@52logisticsinc.com',
      subject: 'Your 52 Logistics Driver Portal access',
      text: 'Deferred test',
    });
    assert.equal(result.ok, false);
    assert.equal(result.status, 'failed');
    assert.equal(result.error, 'Not sent: SMTP not configured');
  } finally {
    if (prevHost !== undefined) process.env.SMTP_HOST = prevHost;
  }
});

test('isStaging defaults to true and switches off only when APP_ENV=production', () => {
  const prevEnv = process.env.APP_ENV;
  try {
    process.env.APP_ENV = 'staging';
    assert.equal(isStaging(), true);
    process.env.APP_ENV = 'production';
    assert.equal(isStaging(), false);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = prevEnv;
    }
  }
});

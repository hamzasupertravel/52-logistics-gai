import { evaluateLaunchEmailGate } from '@/lib/email/templates';

export type GateStatus = 'pass' | 'pending' | 'blocked';

export interface LaunchGateItem {
  id: string;
  title: string;
  category: 'infrastructure' | 'brand_media' | 'recruiting_legal' | 'driver_operations' | 'sign_off';
  status: GateStatus;
  detail: string;
  href: string;
  actionLabel: string;
}

export interface LaunchChecklistSnapshot {
  environment: 'staging' | 'production';
  smtpConfigured: boolean;
  supabasePublicConfigured: boolean;
  supabaseAdminConfigured: boolean;
  cronSecretConfigured: boolean;
  documentUploadSecretConfigured: boolean;
  settingsMap: Record<string, { verified: boolean; value: Record<string, unknown> }>;
  counts: {
    publishedJobs: number;
    ownerApprovedJobs: number;
    approvedPages: number;
    totalPages: number;
    legalDraftPagesPending: number;
    approvedLogos: number;
    approvedPhotos: number;
    heldMediaRemaining: number;
    publishedHeldMediaViolation: boolean;
    approvedModules: number;
    totalModules: number;
    hasApprovedCurrentHandbook: boolean;
    approvedSafetyTopics: number;
    totalSafetyTopics: number;
    requiredSystemsCount: number;
    requiredSystemsApprovedAndTested: number;
    approvedSystemsWithLinksCount?: number;
    approvedSystemsTestedWithin30Days?: number;
    tripBuddyApproved: boolean;
    avrApproved: boolean;
    gateAccessApproved: boolean;
    activeSocialLinksCount: number;
    verifiedSocialLinksCount: number;
    activeApprovedEmailTemplatesCount: number;
    totalEmailTemplatesCount: number;
  };
}

export function evaluateAllLaunchGates(snapshot: LaunchChecklistSnapshot): {
  items: LaunchGateItem[];
  productionBlocked: boolean;
  blockingReasons: string[];
  summary: { pass: number; pending: number; blocked: number; total: number };
} {
  const smtpSetting = snapshot.settingsMap.smtp_delivery_verified;
  const testEmailDelivered = Boolean(
    smtpSetting?.verified && smtpSetting.value?.test_email_delivered === true
  );
  const emailGate = evaluateLaunchEmailGate({
    environment: snapshot.environment,
    smtpConfigured: snapshot.smtpConfigured,
    testEmailDelivered,
  });

  const addressSetting = snapshot.settingsMap.company_address;
  const brandSetting = snapshot.settingsMap.brand_qualifier;
  const retentionSetting = snapshot.settingsMap.retention_policy;
  const fadvSetting = snapshot.settingsMap.fadv_portal_config;
  const stagingSetting = snapshot.settingsMap.staging_banner;
  const cdlSetting = snapshot.settingsMap.cdl_upload_enabled;
  const dotSetting = snapshot.settingsMap.dot_medical_upload_enabled;
  const demoSetting = snapshot.settingsMap.voluntary_demographics_enabled;

  const items: LaunchGateItem[] = [
    {
      id: 'smtp_live_test',
      title: 'Authenticated Domain SMTP & Live Test Email Delivered',
      category: 'infrastructure',
      status: testEmailDelivered && snapshot.smtpConfigured ? 'pass' : 'blocked',
      detail:
        testEmailDelivered && snapshot.smtpConfigured
          ? `Live test email delivered to ${String(smtpSetting?.value?.last_verified_recipient || 'verified recipient')}.`
          : snapshot.environment === 'production'
          ? 'BLOCKING PRODUCTION LAUNCH: Configure SMTP_* secrets and deliver a live test email in Admin > Email & Templates.'
          : 'Blocked until SMTP_* secrets are added and at least one live test email delivers successfully.',
      href: '/admin/email-templates',
      actionLabel: 'Email & Templates',
    },
    {
      id: 'db_security_fix',
      title: 'Database security fix (profile privileges, signature and audit write access) applied and tested',
      category: 'infrastructure',
      status: 'blocked',
      detail:
        'OPEN CRITICAL ISSUE: Database security hardening for profile privileges, signature/acknowledgement protection, and audit log write access has not yet been applied and verified. Must remain blocked until remediated and tested.',
      href: '/admin/launch-checklist',
      actionLabel: 'Security Gate',
    },
    {
      id: 'supabase_secrets',
      title: 'Supabase Public & Server Secret Keys Configured',
      category: 'infrastructure',
      status:
        snapshot.supabasePublicConfigured && snapshot.supabaseAdminConfigured ? 'pass' : 'blocked',
      detail:
        snapshot.supabasePublicConfigured && snapshot.supabaseAdminConfigured
          ? 'NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY configured.'
          : 'Missing required Supabase environment configuration.',
      href: '/admin',
      actionLabel: 'Environment Readiness',
    },
    {
      id: 'cron_secret',
      title: 'Scheduled Maintenance CRON_SECRET Configured',
      category: 'infrastructure',
      status: snapshot.cronSecretConfigured ? 'pass' : 'pending',
      detail: snapshot.cronSecretConfigured
        ? 'CRON_SECRET (>= 16 chars) configured for /api/cron/maintenance.'
        : 'Set CRON_SECRET (>= 16 chars) for automated retention and token expiry maintenance.',
      href: '/admin/settings',
      actionLabel: 'Review Settings',
    },
    {
      id: 'document_upload_secret',
      title: 'Driver Document Upload DOCUMENT_UPLOAD_SECRET Configured',
      category: 'infrastructure',
      status: snapshot.documentUploadSecretConfigured ? 'pass' : 'blocked',
      detail: snapshot.documentUploadSecretConfigured
        ? 'DOCUMENT_UPLOAD_SECRET (>= 32 chars) configured for driver document uploads.'
        : 'Set DOCUMENT_UPLOAD_SECRET (>= 32 chars) to enable Driver Portal document uploads and confirmations.',
      href: '/admin/driver-documents',
      actionLabel: 'Driver Documents',
    },
    {
      id: 'logo_variants',
      title: 'Brand Logo Variants Approved (Transparent, Header, Dark, Favicon)',
      category: 'brand_media',
      status: snapshot.counts.approvedLogos > 0 ? 'pass' : 'pending',
      detail:
        snapshot.counts.approvedLogos > 0
          ? 'Official 52 Logistics logo register entry approved.'
          : 'Confirm vector/transparent logo QA in Media Register before production launch.',
      href: '/admin/media',
      actionLabel: 'Media Register',
    },
    {
      id: 'approved_photos',
      title: 'Approved Fleet & Operations Photography (No Held Photos Published)',
      category: 'brand_media',
      status: snapshot.counts.publishedHeldMediaViolation
        ? 'blocked'
        : snapshot.counts.approvedPhotos > 0
        ? 'pass'
        : 'pending',
      detail: snapshot.counts.publishedHeldMediaViolation
        ? 'BLOCKED: A held Set B city-lettering image is marked approved without owner override.'
        : `${snapshot.counts.approvedPhotos} fleet/cab asset(s) approved; ${snapshot.counts.heldMediaRemaining} held Set B city-lettering photo(s) isolated.`,
      href: '/admin/media',
      actionLabel: 'Media Register',
    },
    {
      id: 'public_copy_legal_pages',
      title: 'Public Copy & Legal Notices Approved (Terminals 170 & 176)',
      category: 'recruiting_legal',
      status:
        snapshot.counts.totalPages > 0 &&
        snapshot.counts.approvedPages >= snapshot.counts.totalPages &&
        snapshot.counts.legalDraftPagesPending === 0
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.approvedPages}/${snapshot.counts.totalPages} pages approved (${snapshot.counts.legalDraftPagesPending} legal drafts pending review).`,
      href: '/admin/pages',
      actionLabel: 'Pages & Copy',
    },
    {
      id: 'brand_qualifier',
      title: 'Contracted Service Provider & FedEx Trademark Wording Approved',
      category: 'recruiting_legal',
      status: brandSetting?.verified ? 'pass' : 'pending',
      detail: brandSetting?.verified
        ? 'Independent contracted service provider & FedEx mark qualifier approved.'
        : 'Pending owner/legal approval of contracted service provider qualifier.',
      href: '/admin/settings',
      actionLabel: 'Settings',
    },
    {
      id: 'terminal_addresses',
      title: 'Verified Terminal 170 & 176 Addresses & Map Pin Authorization',
      category: 'brand_media',
      status: addressSetting?.verified ? 'pass' : 'pending',
      detail: addressSetting?.verified
        ? `${String(addressSetting.value?.terminal || 'Terminal 170 (Lewisberry, PA) & Terminal 176 (Middletown, PA)')} verified.`
        : 'Terminal 170 (510 Industrial Dr., Lewisberry, PA 17339) & Terminal 176 (111 Fulling Mill Rd., Middletown, PA 17057) pending owner verification (map pins remain hidden).',
      href: '/admin/terminals',
      actionLabel: 'Manage Terminals',
    },
    {
      id: 'openings_and_pay',
      title: 'Six Active Openings (T170, T176 & Flex) & Owner-Approved Details',
      category: 'recruiting_legal',
      status:
        snapshot.counts.publishedJobs >= 6 &&
        snapshot.counts.ownerApprovedJobs >= snapshot.counts.publishedJobs
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.publishedJobs} published openings (${snapshot.counts.ownerApprovedJobs} owner-approved compensation/details).`,
      href: '/admin/jobs',
      actionLabel: 'Openings & Jobs',
    },
    {
      id: 'legal_retention_forms',
      title: 'Retention Policy, CDL / DOT Medical Uploads & Voluntary EEO Gate Configured',
      category: 'recruiting_legal',
      status:
        retentionSetting?.verified &&
        cdlSetting?.verified &&
        dotSetting?.verified &&
        demoSetting?.verified
          ? 'pass'
          : 'pending',
      detail: `Retention: ${retentionSetting?.verified ? 'Approved' : 'Pending'} · CDL Upload: ${cdlSetting?.verified ? 'Confirmed' : 'Pending'} · DOT Upload: ${dotSetting?.verified ? 'Confirmed' : 'Pending'} · Demographics: ${demoSetting?.verified ? 'Confirmed' : 'Pending'}.`,
      href: '/admin/forms',
      actionLabel: 'Forms & Retention',
    },
    {
      id: 'fadv_handoff_config',
      title: 'First Advantage Manual Handoff Workflow & Minimum-Data Rules',
      category: 'recruiting_legal',
      status: fadvSetting?.verified ? 'pass' : 'pending',
      detail: fadvSetting?.verified
        ? 'First Advantage employer workflow and minimum-data handoff policy confirmed.'
        : 'Confirm First Advantage employer portal guidance and minimum-data handoff configuration.',
      href: '/admin/settings',
      actionLabel: 'Settings',
    },
    {
      id: 'fadv_portal_package_confirmation',
      title: 'First Advantage confirms the employer portal accepts the package files and transfer method (SRS 10.1)',
      category: 'recruiting_legal',
      status: 'blocked',
      detail:
        'BLOCKED: Waiting for confirmation from First Advantage that the employer portal accepts the package files and manual transfer method (SRS 10.1).',
      href: '/admin/settings',
      actionLabel: 'Settings',
    },
    {
      id: 'academy_modules',
      title: 'Driver Academy (6 Modules) Approved & Published',
      category: 'driver_operations',
      status:
        snapshot.counts.totalModules >= 6 &&
        snapshot.counts.approvedModules >= snapshot.counts.totalModules
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.approvedModules}/${snapshot.counts.totalModules} Driver Academy modules approved.`,
      href: '/admin/academy',
      actionLabel: 'Driver Academy',
    },
    {
      id: 'handbook_approved',
      title: 'Official Driver Handbook Uploaded & Approved',
      category: 'driver_operations',
      status: snapshot.counts.hasApprovedCurrentHandbook ? 'pass' : 'pending',
      detail: snapshot.counts.hasApprovedCurrentHandbook
        ? 'Current handbook version is approved and enabled for electronic signature.'
        : 'Current handbook remains in draft; upload and approve official version.',
      href: '/admin/handbook',
      actionLabel: 'Handbook',
    },
    {
      id: 'safety_topics',
      title: 'Safety Center (9 Topics) Reviewed & Approved',
      category: 'driver_operations',
      status:
        snapshot.counts.totalSafetyTopics >= 9 &&
        snapshot.counts.approvedSafetyTopics >= snapshot.counts.totalSafetyTopics
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.approvedSafetyTopics}/${snapshot.counts.totalSafetyTopics} Safety Center topics approved.`,
      href: '/admin/safety',
      actionLabel: 'Safety Center',
    },
    {
      id: 'systems_links_tested',
      title: 'Required Apps & Systems Approved & HTTPS Links Verified',
      category: 'driver_operations',
      status:
        snapshot.counts.requiredSystemsCount > 0 &&
        snapshot.counts.requiredSystemsApprovedAndTested >= snapshot.counts.requiredSystemsCount
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.requiredSystemsApprovedAndTested}/${snapshot.counts.requiredSystemsCount} required systems approved with passing link checks.`,
      href: '/admin/systems',
      actionLabel: 'Apps & Systems',
    },
    {
      id: 'approved_system_links_30d',
      title: 'All approved system links tested within 30 days',
      category: 'driver_operations',
      status:
        (snapshot.counts.approvedSystemsWithLinksCount ?? 0) > 0 &&
        (snapshot.counts.approvedSystemsTestedWithin30Days ?? 0) >=
          (snapshot.counts.approvedSystemsWithLinksCount ?? 0)
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.approvedSystemsTestedWithin30Days ?? 0}/${
        snapshot.counts.approvedSystemsWithLinksCount ?? 0
      } approved systems with external links passed link verification within the last 30 days.`,
      href: '/admin/systems',
      actionLabel: 'Test System Links',
    },
    {
      id: 'trip_buddy_avr_gate',
      title: 'Trip Buddy, FedEx AVR & Terminal Gate Procedures Verified',
      category: 'driver_operations',
      status:
        snapshot.counts.tripBuddyApproved &&
        snapshot.counts.avrApproved &&
        snapshot.counts.gateAccessApproved
          ? 'pass'
          : 'pending',
      detail: `Trip Buddy: ${snapshot.counts.tripBuddyApproved ? 'Approved' : 'Pending'} · AVR: ${snapshot.counts.avrApproved ? 'Approved' : 'Pending'} · Gate Access: ${snapshot.counts.gateAccessApproved ? 'Approved' : 'Pending'}.`,
      href: '/admin/systems',
      actionLabel: 'Restricted Systems',
    },
    {
      id: 'social_indeed_links',
      title: 'Social Media & Indeed Links Approved & Checked',
      category: 'brand_media',
      status:
        snapshot.counts.activeSocialLinksCount === 0
          ? 'pending'
          : snapshot.counts.verifiedSocialLinksCount >= snapshot.counts.activeSocialLinksCount
          ? 'pass'
          : 'pending',
      detail:
        snapshot.counts.activeSocialLinksCount === 0
          ? 'No active owner-approved social or Indeed URLs configured yet (intentionally hidden on public site).'
          : `${snapshot.counts.verifiedSocialLinksCount}/${snapshot.counts.activeSocialLinksCount} active external links verified.`,
      href: '/admin/social-links',
      actionLabel: 'Social & Indeed',
    },
    {
      id: 'email_templates_approved',
      title: 'All 10 Notification Email Templates Reviewed & Owner Approved',
      category: 'infrastructure',
      status:
        snapshot.counts.totalEmailTemplatesCount >= 10 &&
        snapshot.counts.activeApprovedEmailTemplatesCount >= snapshot.counts.totalEmailTemplatesCount
          ? 'pass'
          : 'pending',
      detail: `${snapshot.counts.activeApprovedEmailTemplatesCount}/${snapshot.counts.totalEmailTemplatesCount} email templates owner-approved.`,
      href: '/admin/email-templates',
      actionLabel: 'Email & Templates',
    },
    {
      id: 'owner_uat_sign_off',
      title: 'Owner UAT Sign-Off & Production Cutover Confirmation',
      category: 'sign_off',
      status: stagingSetting?.value?.owner_uat_signed_off === true ? 'pass' : 'pending',
      detail:
        stagingSetting?.value?.owner_uat_signed_off === true
          ? 'Owner UAT sign-off recorded.'
          : 'Pending owner UAT verification in staging prior to production cutover.',
      href: '/admin/settings',
      actionLabel: 'Record Sign-Off',
    },
  ];

  const blockingReasons: string[] = [];
  if (emailGate.blocked && emailGate.reason) {
    blockingReasons.push(emailGate.reason);
  }
  for (const item of items) {
    if (item.status === 'blocked' && item.id !== 'smtp_live_test') {
      blockingReasons.push(`${item.title}: ${item.detail}`);
    }
  }

  const productionBlocked =
    snapshot.environment === 'production' &&
    (emailGate.blocked || items.some((i) => i.status === 'blocked'));

  const pass = items.filter((i) => i.status === 'pass').length;
  const pending = items.filter((i) => i.status === 'pending').length;
  const blocked = items.filter((i) => i.status === 'blocked').length;

  return {
    items,
    productionBlocked,
    blockingReasons,
    summary: { pass, pending, blocked, total: items.length },
  };
}

export interface EmailTemplateDefinition {
  event_key: string;
  label: string;
  trigger: string;
  variables: string[];
  defaultSubject: string;
  defaultBody: string;
  containsSingleUseOrExpiringLink: boolean;
}

export const EMAIL_TEMPLATE_CATALOG: EmailTemplateDefinition[] = [
  {
    event_key: 'application_received',
    label: 'Application Received',
    trigger: 'Sent after an applicant submits a complete employment application.',
    variables: ['position_title', 'reference_number'],
    defaultSubject: 'We received your 52 Logistics application',
    defaultBody:
      'Thank you for applying for {{position_title}} with 52 Logistics, Inc. (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg). Your reference number is {{reference_number}}. Recruiting will review your submission. If you advance, pre-employment screening is completed through First Advantage as required for FedEx operations. Submission does not guarantee employment.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'incomplete_application',
    label: 'Incomplete Application Resume Link',
    trigger: 'Sent when an applicant saves progress and requests an expiring resume link.',
    variables: ['resume_url', 'missing_categories'],
    defaultSubject: 'Complete your 52 Logistics application',
    defaultBody:
      'Your progress has been saved. To continue later, open the link in your email: {{resume_url}}, or choose Resume Saved Application on the application page and enter your email and reference number. Remaining sections: {{missing_categories}}. Please do not forward this private link.',
    containsSingleUseOrExpiringLink: true,
  },
  {
    event_key: 'recruiter_alert',
    label: 'Recruiter New Application Alert',
    trigger: 'Sent to recruiting inbox when a new application is submitted.',
    variables: ['reference_number', 'position_title', 'applicant_name', 'dashboard_url'],
    defaultSubject: 'New 52 Logistics application: {{reference_number}}',
    defaultBody:
      'A new application ({{reference_number}}) was submitted for {{position_title}} by {{applicant_name}}. Review securely in the Recruiter Workspace: {{dashboard_url}}. No sensitive attachments are included.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'missing_item',
    label: 'Missing Item Request',
    trigger: 'Sent when a recruiter requests additional items via an expiring single-use upload link.',
    variables: ['reference_number', 'requested_items', 'action_url'],
    defaultSubject: 'Additional information needed',
    defaultBody:
      'Recruiting has requested additional information for application {{reference_number}}: {{requested_items}}. Submit securely here: {{action_url}}. Do not reply with sensitive documents.',
    containsSingleUseOrExpiringLink: true,
  },
  {
    event_key: 'portal_invitation',
    label: 'Driver Portal Invitation',
    trigger: 'Sent when administration invites a driver or staff member with a single-use setup token.',
    variables: ['expires_at', 'setup_url', 'support_email'],
    defaultSubject: 'Your 52 Logistics Driver Portal access',
    defaultBody:
      'You have been invited to the 52 Logistics Driver Portal. Use this single-use setup link before {{expires_at}} to activate your account: {{setup_url}}. Never share your password or access details. Support: {{support_email}}.',
    containsSingleUseOrExpiringLink: true,
  },
  {
    event_key: 'onboarding_assigned',
    label: 'Onboarding Tasks Assigned',
    trigger: 'Sent when Academy modules or onboarding assignments are issued to a driver.',
    variables: ['items_summary', 'due_date', 'portal_url'],
    defaultSubject: 'Your 52 Logistics onboarding tasks',
    defaultBody:
      'New onboarding tasks have been assigned to your Driver Portal account: {{items_summary}}. Due date: {{due_date}}. Sign in to your portal: {{portal_url}}.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'acknowledgement_assigned',
    label: 'Handbook / Policy Acknowledgement Assigned',
    trigger: 'Sent when a handbook version, safety policy, or announcement requires driver signature.',
    variables: ['item_title', 'version_label', 'deadline', 'portal_url', 'support_email'],
    defaultSubject: 'Action required: {{item_title}}',
    defaultBody:
      'Please review and sign {{item_title}} (version {{version_label}}) by {{deadline}}. Open securely in your Driver Portal: {{portal_url}}. Support: {{support_email}}.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'safety_meeting',
    label: 'Safety Meeting Assigned',
    trigger: 'Sent when a driver is assigned a scheduled or self-paced safety meeting.',
    variables: ['meeting_title', 'scheduled_date', 'delivery_mode', 'due_date', 'portal_url'],
    defaultSubject: 'Safety meeting assigned: {{meeting_title}}',
    defaultBody:
      'You have been assigned a safety meeting: {{meeting_title}} ({{scheduled_date}} / {{delivery_mode}}). Due by {{due_date}}. View in your Driver Portal: {{portal_url}}.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'onboarding_completed',
    label: 'Onboarding Verified & Completed',
    trigger: 'Sent when management signs off Module 6 onboarding completion for a driver.',
    variables: ['summary', 'offline_steps'],
    defaultSubject: '52 Logistics onboarding completed',
    defaultBody:
      'Your digital Driver Academy onboarding has been verified by management. Summary: {{summary}}. Remaining offline steps (if any): {{offline_steps}}.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'email_failure',
    label: 'Website Email Delivery Issue Alert',
    trigger: 'Alert notice template for administrators when an automated email fails.',
    variables: ['event_key', 'recipient_ref', 'error_context'],
    defaultSubject: 'Website email delivery issue',
    defaultBody:
      'An automated email failed to deliver. Type: {{event_key}}, Recipient ref: {{recipient_ref}}, Error: {{error_context}}. Log in to Admin > Email & Templates to retry.',
    containsSingleUseOrExpiringLink: false,
  },
  {
    event_key: 'document_expiry_reminder',
    label: 'Driver Document Expiry Reminder',
    trigger:
      'Sent by daily maintenance when an active driver has a verified document reaching a reminder threshold or expiring.',
    variables: ['document_name', 'expiry_statement'],
    defaultSubject: '52 Logistics — Important Compliance Reminder',
    defaultBody:
      '{{expiry_statement}} Please upload your renewed document through the Driver Portal to avoid interruption to your driving eligibility.\n\nSAFETY FIRST',
    containsSingleUseOrExpiringLink: false,
  },
];

export function evaluateLaunchEmailGate(params: {
  environment: 'staging' | 'production';
  smtpConfigured: boolean;
  testEmailDelivered: boolean;
}): { blocked: boolean; reason: string | null } {
  if (params.environment === 'staging') {
    return {
      blocked: false,
      reason: params.smtpConfigured && params.testEmailDelivered
        ? null
        : 'Deferred in staging (SMTP test email must pass before production launch).',
    };
  }

  if (!params.smtpConfigured) {
    return {
      blocked: true,
      reason: 'Launch blocked: SMTP secrets are not configured in production.',
    };
  }

  if (!params.testEmailDelivered) {
    return {
      blocked: true,
      reason: 'Launch blocked: At least one live SMTP test email must succeed before launch.',
    };
  }

  return { blocked: false, reason: null };
}

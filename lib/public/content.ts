import { createSupabasePublicClient } from '@/lib/supabase/server';
import { hasSupabaseConfig, isStaging } from '@/lib/env';
import type { ApprovedSocialLink } from '@/components/layout/SiteFooter';
import type { PublicJob, PublicSiteSettings, PublicTerminal } from './visibility';
import {
  APPROVED_FLEX_QUALIFICATIONS,
  APPROVED_SCHEDULED_QUALIFICATIONS,
} from './approved-copy';
export {
  VERBATIM_FLEX_COPY,
  shouldShowFlexCopy,
  shouldShowJobCompensation,
  type PublicJob,
  type PublicSiteSettings,
  type PublicTerminal,
} from './visibility';

export interface PublicPageRecord {
  slug: string;
  title: string;
  meta_description: string;
  approval_state: string;
  legal_draft_notice: boolean;
}

export interface PublicContentBlock {
  page_slug: string;
  block_key: string;
  title: string;
  body: string;
  sort_order: number;
  approval_state: string;
}

export interface PublicModulePreview {
  slug: string;
  module_number: number;
  title: string;
  objective: string;
  is_restricted: boolean;
  approval_state: string;
}

export interface PublicSystemPreview {
  slug: string;
  name: string;
  resource_type: string;
  purpose: string;
  is_restricted: boolean;
  is_required: boolean;
  owner_approved: boolean;
}

export interface PublicSafetyPreview {
  slug: string;
  topic: string;
  source_name: string;
  summary_markdown: string;
  status: string;
  is_restricted: boolean;
}

export interface PublicApprovedMedia {
  id: string;
  original_filename: string;
  edited_filename: string | null;
  asset_set: string;
  unit_number: string | null;
  orientation: string;
  page_use: string;
  alt_text: string;
  desktop_focal_point: string;
  mobile_focal_point: string;
  derivatives: Record<string, string>;
}


export const FALLBACK_TERMINALS: PublicTerminal[] = [
  {
    id: 'fallback-terminal-170',
    code: '170',
    name: 'Terminal 170 — Harrisburg',
    street: '510 Industrial Dr.',
    city: 'Lewisberry',
    state: 'PA',
    zip: '17339',
    operation_types: 'Linehaul URR',
    is_active: true,
    address_verified: false,
    map_pin_enabled: false,
    sort_order: 1,
  },
  {
    id: 'fallback-terminal-176',
    code: '176',
    name: 'Terminal 176 — East Harrisburg',
    street: '111 Fulling Mill Rd.',
    city: 'Middletown',
    state: 'PA',
    zip: '17057',
    operation_types: 'Hybrid URR and P&D URR',
    is_active: true,
    address_verified: false,
    map_pin_enabled: false,
    sort_order: 2,
  },
];

export const FALLBACK_JOBS: PublicJob[] = [
  {
    id: 'fallback-t170-linehaul-sun-thu',
    slug: 't170-linehaul-sun-thu',
    title: 'Terminal 170 — Harrisburg Linehaul URR',
    position_type: 'Linehaul URR',
    days_schedule: 'Sunday–Thursday',
    hours_schedule: '9:30 AM until finished',
    terminal_id: 'fallback-terminal-170',
    terminal_location: 'Terminal 170 — Harrisburg — 510 Industrial Dr., Lewisberry, PA 17339',
    standard_copy:
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary:
      'Linehaul URR position based at Terminal 170 — Harrisburg (510 Industrial Dr., Lewisberry, PA 17339). Home daily.',
    pay_summary: 'Historical 1,600–2,000 miles/week, $0.65–$0.80 CPM, $150/day standby when no work is available. Home daily.',
    benefits_summary: 'Home daily.',
    qualifications_summary: APPROVED_SCHEDULED_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 1,
  },
  {
    id: 'fallback-t170-linehaul-tue-sat',
    slug: 't170-linehaul-tue-sat',
    title: 'Terminal 170 — Harrisburg Linehaul URR',
    position_type: 'Linehaul URR',
    days_schedule: 'Tuesday–Saturday',
    hours_schedule: '9:30 AM until finished',
    terminal_id: 'fallback-terminal-170',
    terminal_location: 'Terminal 170 — Harrisburg — 510 Industrial Dr., Lewisberry, PA 17339',
    standard_copy:
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary:
      'Linehaul URR position based at Terminal 170 — Harrisburg (510 Industrial Dr., Lewisberry, PA 17339). Home daily.',
    pay_summary: 'Historical 1,600–2,000 miles/week, $0.65–$0.80 CPM, $150/day standby when no work is available. Home daily.',
    benefits_summary: 'Home daily.',
    qualifications_summary: APPROVED_SCHEDULED_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 2,
  },
  {
    id: 'fallback-t176-urr-sun-fri',
    slug: 't176-urr-sun-fri',
    title: 'Terminal 176 — East Harrisburg URR',
    position_type: 'Hybrid and P&D URR',
    days_schedule: 'Sunday–Friday',
    hours_schedule: '3:00 PM–2:00 AM',
    terminal_id: 'fallback-terminal-176',
    terminal_location: 'Terminal 176 — East Harrisburg — 111 Fulling Mill Rd., Middletown, PA 17057',
    standard_copy:
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
    summary:
      'Hybrid and P&D URR position based at Terminal 176 — East Harrisburg (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
    pay_summary: '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
    benefits_summary: 'Home daily.',
    qualifications_summary: APPROVED_SCHEDULED_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 3,
  },
  {
    id: 'fallback-t176-urr-mon-fri-1500',
    slug: 't176-urr-mon-fri-1500',
    title: 'Terminal 176 — East Harrisburg URR',
    position_type: 'Hybrid and P&D URR',
    days_schedule: 'Monday–Friday',
    hours_schedule: '3:00 PM–2:00 AM',
    terminal_id: 'fallback-terminal-176',
    terminal_location: 'Terminal 176 — East Harrisburg — 111 Fulling Mill Rd., Middletown, PA 17057',
    standard_copy:
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
    summary:
      'Hybrid and P&D URR position based at Terminal 176 — East Harrisburg (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
    pay_summary: '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
    benefits_summary: 'Home daily.',
    qualifications_summary: APPROVED_SCHEDULED_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 4,
  },
  {
    id: 'fallback-t176-urr-mon-fri-1400',
    slug: 't176-urr-mon-fri-1400',
    title: 'Terminal 176 — East Harrisburg URR',
    position_type: 'Hybrid and P&D URR',
    days_schedule: 'Monday–Friday',
    hours_schedule: '2:00 PM–1:00 AM',
    terminal_id: 'fallback-terminal-176',
    terminal_location: 'Terminal 176 — East Harrisburg — 111 Fulling Mill Rd., Middletown, PA 17057',
    standard_copy:
      'Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction.',
    summary:
      'Hybrid and P&D URR position based at Terminal 176 — East Harrisburg (111 Fulling Mill Rd., Middletown, PA 17057). Home daily.',
    pay_summary: '$300/day, $1,500 gross for five days; no mileage pay or standby promise. Home daily.',
    benefits_summary: 'Home daily.',
    qualifications_summary: APPROVED_SCHEDULED_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 5,
  },
  {
    id: 'fallback-flex-driver-program',
    slug: 'flex-driver-program',
    title: 'Flex Driver Program',
    position_type: 'Flex Driver',
    days_schedule: 'Shift-Based (No Fixed Schedule)',
    hours_schedule: 'Shifts posted in Driver Portal once approved',
    terminal_id: null,
    terminal_location: 'No assigned terminal (Terminal 170 — Harrisburg & Terminal 176 — East Harrisburg)',
    standard_copy:
      'Your Schedule. Your Choice. Your Commitment. Flex drivers are not assigned to a terminal, recurring schedule, or fixed weekly commitment. Shifts will be posted in the Driver Portal once approved. Work is not guaranteed and there is no obligation to accept.',
    summary:
      'Flex Driver Program — Your Schedule. Your Choice. Your Commitment. No assigned terminal, recurring schedule, or fixed weekly commitment; shifts will be posted in the Driver Portal once approved.',
    pay_summary: '$300 per day worked when an offered assignment is accepted and completed. Work is not guaranteed.',
    benefits_summary: 'No recurring commitment; no obligation to accept.',
    qualifications_summary: APPROVED_FLEX_QUALIFICATIONS,
    details_owner_approved: false,
    status: 'published',
    sort_order: 6,
  },
];

export const FALLBACK_MODULES: PublicModulePreview[] = [
  {
    slug: 'welcome-to-52-logistics',
    module_number: 1,
    title: '1. Welcome to 52 Logistics',
    objective: 'Company introduction, Terminal 170 (Lewisberry) & Terminal 176 (Middletown) operations, expectations, contacts, and portal tour.',
    is_restricted: false,
    approval_state: 'draft',
  },
  {
    slug: 'driver-handbook',
    module_number: 2,
    title: '2. Handbook',
    objective: 'Review current handbook, key policies, questions route, electronic signature, and download unlock.',
    is_restricted: true,
    approval_state: 'draft',
  },
  {
    slug: 'required-apps-and-systems',
    module_number: 3,
    title: '3. Required Apps & Systems',
    objective: 'Motive, Whip Around, MyFleetAI/Linehaul Central, Trip Buddy, AVR, and gate procedure setup and verification.',
    is_restricted: true,
    approval_state: 'draft',
  },
  {
    slug: 'safety-fundamentals',
    module_number: 4,
    title: '4. Safety Fundamentals',
    objective: 'HOS, DVIR, fatigue, backing, weather, pull-off, defensive driving, and drug/alcohol expectations.',
    is_restricted: true,
    approval_state: 'draft',
  },
  {
    slug: 'terminal-and-operating-procedures',
    module_number: 5,
    title: '5. Terminal & Operating Procedures',
    objective: 'Arrival, gate, AVR, Trip Buddy, communications, equipment care, and escalation.',
    is_restricted: true,
    approval_state: 'draft',
  },
  {
    slug: 'completion-and-management-verification',
    module_number: 6,
    title: '6. Completion & Management Verification',
    objective: 'Review summary, outstanding offline steps, driver certification, and authorized management verification.',
    is_restricted: true,
    approval_state: 'draft',
  },
];

export const FALLBACK_SAFETY_TOPICS: PublicSafetyPreview[] = [
  {
    slug: 'hours-of-service-eld',
    topic: 'Hours of Service and ELD',
    source_name: '52 Logistics / FMCSA Reference',
    summary_markdown: 'Motive use, duty status, inspections, roadside display, and company policy controls.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'dvir-vehicle-condition',
    topic: 'DVIR and Vehicle Condition',
    source_name: '52 Logistics / Whip Around',
    summary_markdown: 'Pre-trip/post-trip expectations, Whip Around use, defect escalation, and do-not-operate criteria.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'fatigue-fitness-for-duty',
    topic: 'Fatigue and Fitness for Duty',
    source_name: '52 Logistics Safety',
    summary_markdown: 'Rest expectations, warning signs, stop-work and dispatch escalation (no-retaliation wording subject to owner approval).',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'backing-yard-safety',
    topic: 'Backing and Yard Safety',
    source_name: '52 Logistics Safety',
    summary_markdown: 'GOAL (Get Out And Look), spotters, yard speed, visibility, pedestrian and equipment awareness.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'weather-winter-operations',
    topic: 'Weather and Winter Operations',
    source_name: '52 Logistics Safety',
    summary_markdown: 'Trip planning, following distance, traction, snow/ice removal, and dispatch escalation.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'safe-pull-off-breakdown',
    topic: 'Safe Pull-Off and Breakdown',
    source_name: '52 Logistics Safety',
    summary_markdown: 'Safe location selection, hazard lights, visibility, reflective triangles, notifications, and emergency response.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'defensive-driving',
    topic: 'Defensive Driving',
    source_name: '52 Logistics Safety',
    summary_markdown: 'Space management, scanning ahead, speed control, avoiding distractions, seat belts, and following distance.',
    status: 'draft',
    is_restricted: false,
  },
  {
    slug: 'drug-alcohol-expectations',
    topic: 'Drug and Alcohol Expectations',
    source_name: '52 Logistics HR / Legal Draft',
    summary_markdown: 'Policy summary and approved reporting/support path (pending legal/HR review).',
    status: 'draft',
    is_restricted: false,
  },
];

export const FALLBACK_SYSTEMS: PublicSystemPreview[] = [
  {
    slug: 'motive-driver',
    name: 'Motive Driver',
    resource_type: 'mobile_app',
    purpose: 'Electronic Logging Device (ELD), Hours of Service (HOS) tracking, and roadside inspection display.',
    is_restricted: false,
    is_required: true,
    owner_approved: true,
  },
  {
    slug: 'whip-around',
    name: 'Whip Around',
    resource_type: 'mobile_app',
    purpose: 'Pre-trip and post-trip Driver Vehicle Inspection Reports (DVIR) and defect escalation.',
    is_restricted: false,
    is_required: true,
    owner_approved: true,
  },
  {
    slug: 'myfleetai-linehaul-central',
    name: 'MyFleetAI / Linehaul Central',
    resource_type: 'web_portal',
    purpose: 'Operational linehaul driver portal and company dispatch reference.',
    is_restricted: false,
    is_required: true,
    owner_approved: true,
  },
  {
    slug: 'trip-buddy',
    name: 'Trip Buddy',
    resource_type: 'web_portal',
    purpose: 'Trip creation and assignment workflow (pending owner/FedEx-approved links and training source).',
    is_restricted: true,
    is_required: false,
    owner_approved: false,
  },
  {
    slug: 'fedex-avr',
    name: 'FedEx AVR',
    resource_type: 'telephone_procedure',
    purpose: 'Telephone-based automated reporting procedure. Restricted driver-only instructions inside portal.',
    is_restricted: true,
    is_required: true,
    owner_approved: false,
  },
  {
    slug: 'gate-access',
    name: 'Terminal Gate Access Procedures',
    resource_type: 'restricted_procedure',
    purpose: 'Restricted driver-only terminal gate procedure provided inside the authenticated Driver Portal.',
    is_restricted: true,
    is_required: true,
    owner_approved: false,
  },
];

export async function getPublicTerminals(): Promise<PublicTerminal[]> {
  if (!hasSupabaseConfig()) return FALLBACK_TERMINALS;
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('terminals')
      .select('id, code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error || !data) return [];
    return data as PublicTerminal[];
  } catch {
    return [];
  }
}

export async function getPublicJobsWithStatus(): Promise<{
  jobs: PublicJob[];
  error: string | null;
  configured: boolean;
}> {
  if (!hasSupabaseConfig()) {
    return { jobs: FALLBACK_JOBS, error: null, configured: false };
  }
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) {
      return {
        jobs: [],
        error: 'Unable to initialize database client for job openings.',
        configured: true,
      };
    }
    const { data, error } = await supabase
      .from('jobs')
      .select(
        'id, slug, title, position_type, days_schedule, hours_schedule, terminal_id, terminal_location, standard_copy, summary, details_owner_approved, pay_summary, benefits_summary, qualifications_summary, status, sort_order, terminals(id, code, name, street, city, state, zip, operation_types, is_active, address_verified, map_pin_enabled, sort_order)'
      )
      .eq('status', 'published')
      .order('sort_order', { ascending: true });

    if (error) {
      return {
        jobs: [],
        error: error.message || 'Failed to load open positions from the database.',
        configured: true,
      };
    }

    const rows = (data ?? []) as PublicJob[];
    // Exclude positions tied directly to an inactive terminal
    const activeJobs = rows.filter((job) => {
      if (!job.terminal_id) return true;
      const t = Array.isArray(job.terminals) ? job.terminals[0] : job.terminals;
      return t ? t.is_active !== false : true;
    });

    return { jobs: activeJobs, error: null, configured: true };
  } catch (err) {
    return {
      jobs: [],
      error: err instanceof Error ? err.message : 'Unexpected error loading job openings.',
      configured: true,
    };
  }
}

export async function getPublicJobs(): Promise<PublicJob[]> {
  const { jobs } = await getPublicJobsWithStatus();
  return jobs;
}


export async function getPublicPageBlocks(pageSlug: string): Promise<{
  page: PublicPageRecord | null;
  blocks: Record<string, PublicContentBlock>;
}> {
  if (!hasSupabaseConfig()) return { page: null, blocks: {} };
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) return { page: null, blocks: {} };
    const [{ data: page }, { data: blockRows }] = await Promise.all([
      supabase
        .from('pages')
        .select('slug, title, meta_description, approval_state, legal_draft_notice')
        .eq('slug', pageSlug)
        .maybeSingle(),
      supabase
        .from('content_blocks')
        .select('page_slug, block_key, title, body, sort_order, approval_state')
        .eq('page_slug', pageSlug)
        .order('sort_order', { ascending: true }),
    ]);

    const blocks: Record<string, PublicContentBlock> = {};
    for (const row of (blockRows as PublicContentBlock[] | null) ?? []) {
      blocks[row.block_key] = row;
    }
    return { page: (page as PublicPageRecord | null) ?? null, blocks };
  } catch {
    return { page: null, blocks: {} };
  }
}

export async function getPublicSocialLinks(): Promise<ApprovedSocialLink[]> {
  if (!hasSupabaseConfig()) return [];
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('social_links')
      .select(
        'id, platform, label, url, accessible_label, verifier_name, verified_at, placement, campaign_code, last_check_status'
      )
      .eq('is_active', true)
      .eq('owner_approved', true)
      .eq('last_check_status', 'ok')
      .not('verifier_name', 'is', null)
      .not('verified_at', 'is', null)
      .not('placement', 'is', null)
      .order('sort_order', { ascending: true });
    if (error || !data) return [];
    return (data as Array<
      ApprovedSocialLink & {
        verifier_name?: string | null;
        verified_at?: string | null;
        placement?: string | null;
        campaign_code?: string | null;
        last_check_status?: string | null;
      }
    >).filter(
      (row) =>
        Boolean(row.verifier_name?.trim()) &&
        Boolean(row.verified_at) &&
        Boolean(row.placement?.trim()) &&
        row.last_check_status === 'ok'
    );
  } catch {
    return [];
  }
}

export async function getPublicResourcesPreview(): Promise<{
  modules: PublicModulePreview[];
  systems: PublicSystemPreview[];
  safetyTopics: PublicSafetyPreview[];
}> {
  if (!hasSupabaseConfig()) {
    return {
      modules: FALLBACK_MODULES,
      systems: FALLBACK_SYSTEMS,
      safetyTopics: FALLBACK_SAFETY_TOPICS,
    };
  }
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) {
      return {
        modules: FALLBACK_MODULES,
        systems: FALLBACK_SYSTEMS,
        safetyTopics: FALLBACK_SAFETY_TOPICS,
      };
    }

    const [{ data: mods }, { data: sys }, { data: safe }] = await Promise.all([
      supabase
        .from('modules')
        .select('slug, module_number, title, objective, is_restricted, approval_state')
        .order('sort_order', { ascending: true }),
      supabase
        .from('system_resources')
        .select('slug, name, resource_type, purpose, is_restricted, is_required, owner_approved')
        .order('sort_order', { ascending: true }),
      supabase
        .from('safety_resources')
        .select('slug, topic, source_name, summary_markdown, status, is_restricted')
        .eq('is_restricted', false)
        .order('sort_order', { ascending: true }),
    ]);

    return {
      modules: mods && mods.length >= 6 ? (mods as PublicModulePreview[]) : FALLBACK_MODULES,
      systems: sys && sys.length >= 4 ? (sys as PublicSystemPreview[]) : FALLBACK_SYSTEMS,
      safetyTopics:
        safe && safe.length > 0 ? (safe as PublicSafetyPreview[]) : FALLBACK_SAFETY_TOPICS,
    };
  } catch {
    return {
      modules: FALLBACK_MODULES,
      systems: FALLBACK_SYSTEMS,
      safetyTopics: FALLBACK_SAFETY_TOPICS,
    };
  }
}

export async function getApprovedPublicMedia(): Promise<PublicApprovedMedia[]> {
  if (!hasSupabaseConfig()) return [];
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('media_assets')
      .select(
        'id, original_filename, edited_filename, asset_set, unit_number, orientation, page_use, alt_text, desktop_focal_point, mobile_focal_point, derivatives'
      )
      .eq('approval_state', 'approved');
    const rows = (data as PublicApprovedMedia[] | null) ?? [];
    // Never present historical unit 338917 archive photos as current fleet
    return rows.filter(
      (row) => row.asset_set !== 'Set D' && !(row.unit_number || '').includes('338917')
    );
  } catch {
    return [];
  }
}

export async function getPublicSiteSettings(): Promise<PublicSiteSettings> {
  const defaults: PublicSiteSettings = {
    address: {
      street: '510 Industrial Dr. (Terminal 170 — Harrisburg) & 111 Fulling Mill Rd. (Terminal 176 — East Harrisburg)',
      city: 'Lewisberry & Middletown',
      state: 'PA',
      zip: '17339 / 17057',
      terminal: 'Terminal 170 — Harrisburg (Lewisberry, PA) & Terminal 176 — East Harrisburg (Middletown, PA)',
      map_pin_enabled: false,
      verified: false,
    },
    brandQualifier: {
      text: '52 Logistics, Inc. is an independent contracted service provider. FedEx names and marks remain the property of their respective owner.',
      verified: false,
    },
    contacts: {
      recruiting: 'recruiting@52logisticsinc.com',
      office: 'office@52logisticsinc.com',
    },
    stagingReviewControls: {
      showUnapprovedCompensationInStaging: isStaging(),
      showFlexCopyInStaging: isStaging(),
      ownerApproved: false,
    },
  };

  if (!hasSupabaseConfig()) return defaults;
  try {
    const supabase = createSupabasePublicClient();
    if (!supabase) return defaults;
    const { data } = await supabase
      .from('settings')
      .select('key, value, verified')
      .in('key', ['company_address', 'brand_qualifier', 'contact_emails', 'staging_review_controls']);

    if (!data) return defaults;
    for (const row of data) {
      const val = (row.value ?? {}) as Record<string, unknown>;
      if (row.key === 'company_address') {
        defaults.address = {
          street: String(val.street || defaults.address.street),
          city: String(val.city || defaults.address.city),
          state: String(val.state || defaults.address.state),
          zip: String(val.zip || defaults.address.zip),
          terminal: String(val.terminal || defaults.address.terminal),
          map_pin_enabled: Boolean(val.map_pin_enabled && row.verified),
          verified: Boolean(row.verified),
        };
      }
      if (row.key === 'brand_qualifier') {
        defaults.brandQualifier = {
          text: String(val.text || defaults.brandQualifier.text),
          verified: Boolean(row.verified),
        };
      }
      if (row.key === 'contact_emails') {
        defaults.contacts = {
          recruiting: String(val.recruiting || defaults.contacts.recruiting),
          office: String(val.office || defaults.contacts.office),
        };
      }
      if (row.key === 'staging_review_controls') {
        defaults.stagingReviewControls = {
          showUnapprovedCompensationInStaging:
            val.show_unapproved_compensation_in_staging !== undefined
              ? Boolean(val.show_unapproved_compensation_in_staging)
              : isStaging(),
          showFlexCopyInStaging:
            val.show_flex_copy_in_staging !== undefined
              ? Boolean(val.show_flex_copy_in_staging)
              : isStaging(),
          ownerApproved: Boolean(row.verified),
        };
      }
    }
    return defaults;
  } catch {
    return defaults;
  }
}

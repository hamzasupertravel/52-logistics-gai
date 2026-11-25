import { createSupabaseServerClient } from '@/lib/supabase/server';
import { hasSupabaseConfig } from '@/lib/env';
import type { ApprovedSocialLink } from '@/components/layout/SiteFooter';

export interface PublicJob {
  id: string;
  slug: string;
  title: string;
  position_type: string;
  days_schedule: string;
  hours_schedule: string;
  terminal_location: string;
  standard_copy: string;
  summary: string;
  details_owner_approved: boolean;
  pay_info?: string | null;
  benefits_info?: string | null;
  qualifications_info?: string | null;
  sort_order: number;
}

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

export interface PublicSiteSettings {
  address: {
    street: string;
    city: string;
    state: string;
    zip: string;
    terminal: string;
    map_pin_enabled: boolean;
    verified: boolean;
  };
  brandQualifier: {
    text: string;
    verified: boolean;
  };
  contacts: {
    recruiting: string;
    office: string;
  };
}

export const FALLBACK_JOBS: PublicJob[] = [
  {
    id: 'fallback-linehaul-sun-thu',
    slug: 'linehaul-urr-sun-thu',
    title: 'Linehaul URR',
    position_type: 'Linehaul URR',
    days_schedule: 'Sunday–Thursday',
    hours_schedule: '9:30 AM until finished',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary:
      'Linehaul unassigned relief / regional schedule operating out of FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 1,
  },
  {
    id: 'fallback-linehaul-tue-sat',
    slug: 'linehaul-urr-tue-sat',
    title: 'Linehaul URR',
    position_type: 'Linehaul URR',
    days_schedule: 'Tuesday–Saturday',
    hours_schedule: '9:30 AM until finished',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary:
      'Linehaul unassigned relief / regional schedule operating out of FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 2,
  },
  {
    id: 'fallback-pd-mon-fri',
    slug: 'pd-urr-mon-fri',
    title: 'P&D URR',
    position_type: 'P&D URR',
    days_schedule: 'Monday–Friday',
    hours_schedule: '9:30 AM until finished',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary: 'Pickup and delivery coverage operating out of FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 3,
  },
  {
    id: 'fallback-hybrid-1400',
    slug: 'hybrid-urr-mon-fri-1400',
    title: 'Hybrid URR',
    position_type: 'Hybrid URR',
    days_schedule: 'Monday–Friday',
    hours_schedule: '2:00 PM–1:00 AM',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary: 'Hybrid afternoon-to-night operation based at FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 4,
  },
  {
    id: 'fallback-hybrid-1600',
    slug: 'hybrid-urr-mon-fri-1600',
    title: 'Hybrid URR',
    position_type: 'Hybrid URR',
    days_schedule: 'Monday–Friday',
    hours_schedule: '4:00 PM–11:00 PM',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary: 'Hybrid evening operation based at FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 5,
  },
  {
    id: 'fallback-spare-fri-mon',
    slug: 'spare-urr-fri-mon',
    title: 'Spare URR',
    position_type: 'Spare URR',
    days_schedule: 'Friday–Monday',
    hours_schedule: 'Times TBD',
    terminal_location: 'FedEx – Harrisburg, Terminal 170',
    standard_copy:
      'Based at the Harrisburg operation. Schedule is subject to operational needs, weather, volume, terminal requirements, safety conditions, and management direction. “Until finished” does not promise a fixed end time.',
    summary: 'Weekend spare coverage based at FedEx – Harrisburg, Terminal 170.',
    details_owner_approved: false,
    sort_order: 6,
  },
];

export const FALLBACK_MODULES: PublicModulePreview[] = [
  {
    slug: 'welcome-to-52-logistics',
    module_number: 1,
    title: '1. Welcome to 52 Logistics',
    objective: 'Company introduction, Harrisburg Terminal 170 operation, expectations, contacts, and portal tour.',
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
    name: 'Harrisburg Terminal Gate Access',
    resource_type: 'restricted_procedure',
    purpose: 'Restricted driver-only terminal gate procedure provided inside the authenticated Driver Portal.',
    is_restricted: true,
    is_required: true,
    owner_approved: false,
  },
];

export async function getPublicJobs(): Promise<PublicJob[]> {
  if (!hasSupabaseConfig()) return FALLBACK_JOBS;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return FALLBACK_JOBS;
    const { data, error } = await supabase
      .from('jobs')
      .select(
        'id, slug, title, position_type, days_schedule, hours_schedule, terminal_location, standard_copy, summary, details_owner_approved, pay_info, benefits_info, qualifications_info, sort_order'
      )
      .eq('status', 'published')
      .order('sort_order', { ascending: true });
    if (error || !data || data.length === 0) return FALLBACK_JOBS;
    return data as PublicJob[];
  } catch {
    return FALLBACK_JOBS;
  }
}

export async function getPublicPageBlocks(pageSlug: string): Promise<{
  page: PublicPageRecord | null;
  blocks: Record<string, PublicContentBlock>;
}> {
  if (!hasSupabaseConfig()) return { page: null, blocks: {} };
  try {
    const supabase = await createSupabaseServerClient();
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
    const supabase = await createSupabaseServerClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('social_links')
      .select('id, platform, label, url, accessible_label')
      .eq('is_active', true)
      .eq('owner_approved', true)
      .order('sort_order', { ascending: true });
    return (data as ApprovedSocialLink[] | null) ?? [];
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
    const supabase = await createSupabaseServerClient();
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

    // Note: RLS hides restricted system/module rows from anon; supplement preview-only names safely from FALLBACK_MODULES/SYSTEMS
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
    const supabase = await createSupabaseServerClient();
    if (!supabase) return [];
    const { data } = await supabase
      .from('media_assets')
      .select(
        'id, original_filename, edited_filename, asset_set, unit_number, orientation, page_use, alt_text, desktop_focal_point, mobile_focal_point, derivatives'
      )
      .eq('approval_state', 'approved');
    return (data as PublicApprovedMedia[] | null) ?? [];
  } catch {
    return [];
  }
}

export async function getPublicSiteSettings(): Promise<PublicSiteSettings> {
  const defaults: PublicSiteSettings = {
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
      text: '52 Logistics, Inc. is an independent contracted service provider. FedEx names and marks remain the property of their respective owner.',
      verified: false,
    },
    contacts: {
      recruiting: 'recruiting@52logisticsinc.com',
      office: 'office@52logisticsinc.com',
    },
  };

  if (!hasSupabaseConfig()) return defaults;
  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) return defaults;
    const { data } = await supabase
      .from('settings')
      .select('key, value, verified')
      .in('key', ['company_address', 'brand_qualifier', 'contact_emails']);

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
    }
    return defaults;
  } catch {
    return defaults;
  }
}

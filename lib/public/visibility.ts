import { isStaging } from '@/lib/env';

export interface PublicTerminal {
  id: string;
  code: string;
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  operation_types: string;
  is_active: boolean;
  address_verified: boolean;
  map_pin_enabled: boolean;
  sort_order: number;
}

export interface PublicJob {
  id: string;
  slug: string;
  title: string;
  position_type: string;
  days_schedule: string;
  hours_schedule: string;
  terminal_id: string | null;
  terminal_location: string;
  standard_copy: string;
  summary: string;
  details_owner_approved: boolean;
  pay_summary?: string | null;
  benefits_summary?: string | null;
  qualifications_summary?: string | null;
  status?: string;
  sort_order: number;
  terminals?: PublicTerminal | PublicTerminal[] | null;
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
  stagingReviewControls: {
    showUnapprovedCompensationInStaging: boolean;
    showFlexCopyInStaging: boolean;
    ownerApproved: boolean;
  };
}

export const VERBATIM_FLEX_COPY =
  'Flex Driver Program — Your Schedule. Your Choice. Your Commitment. Flex drivers are not assigned to a terminal, recurring schedule, or fixed weekly commitment. Once approved, shifts will be posted in the Driver Portal so you can choose individual assignments at $300 per day worked when accepted and completed. There is no obligation to accept. Once you accept, report on time and complete the assignment safely and professionally. An active FedEx ID and applicable company/terminal authorization are required before working; otherwise complete First Advantage and FedEx approval. Work is not guaranteed.';

export function shouldShowJobCompensation(
  job: Pick<PublicJob, 'details_owner_approved' | 'pay_summary'>,
  settings: PublicSiteSettings,
  stagingMode: boolean = isStaging()
): { show: boolean; pendingConfirmation: boolean } {
  if (!job.pay_summary) return { show: false, pendingConfirmation: false };
  if (job.details_owner_approved) {
    return { show: true, pendingConfirmation: false };
  }
  if (stagingMode && settings.stagingReviewControls.showUnapprovedCompensationInStaging) {
    return { show: true, pendingConfirmation: true };
  }
  return { show: false, pendingConfirmation: false };
}

export function shouldShowFlexCopy(params: {
  blockApprovalState?: string | null;
  settings: PublicSiteSettings;
  stagingMode?: boolean;
}): { show: boolean; pendingConfirmation: boolean } {
  const stagingMode = params.stagingMode ?? isStaging();
  const isOwnerApproved =
    params.blockApprovalState === 'approved' || params.settings.stagingReviewControls.ownerApproved;
  if (isOwnerApproved) {
    return { show: true, pendingConfirmation: false };
  }
  if (stagingMode && params.settings.stagingReviewControls.showFlexCopyInStaging) {
    return { show: true, pendingConfirmation: true };
  }
  return { show: false, pendingConfirmation: false };
}

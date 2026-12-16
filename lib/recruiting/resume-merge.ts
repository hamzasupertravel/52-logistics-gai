/**
 * Pure merge helper for applying résumé autofill suggestions into the
 * application form without ever overwriting applicant-entered values.
 */

import {
  ALLOWED_ENDORSEMENTS,
  type ApplicationFormPayload,
} from '@/lib/recruiting/validation';
import type { ResumeSuggestions } from '@/lib/recruiting/resume-extract';

export interface AutofillMergeResult {
  form: ApplicationFormPayload;
  filledFields: string[];
  previousValues: Partial<ApplicationFormPayload>;
}

function normalizeEmployerPart(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildEmployerSignature(name: string, startDate: string, endDate: string, isCurrent: boolean): string {
  return `${normalizeEmployerPart(name)}|${normalizeEmployerPart(startDate)}|${
    isCurrent ? 'present' : normalizeEmployerPart(endDate)
  }`;
}

export function mergeAutofillSuggestions(
  form: ApplicationFormPayload,
  suggestions: ResumeSuggestions
): AutofillMergeResult {
  const next: ApplicationFormPayload = {
    ...form,
    endorsements: [...form.endorsements],
    additionalEmployers: form.additionalEmployers.map((emp) => ({ ...emp })),
  };
  const filledFields: string[] = [];
  const previousValues: Partial<ApplicationFormPayload> = {};

  const fillTextIfEmpty = <
    K extends
      | 'legalName'
      | 'mobilePhone'
      | 'streetAddress'
      | 'city'
      | 'zip'
      | 'cdlClass'
      | 'totalTractorTrailerYears'
  >(
    key: K,
    suggested?: { value: ApplicationFormPayload[K] }
  ) => {
    const val = typeof suggested?.value === 'string' ? suggested.value.trim() : '';
    if (!val) return;
    if (next[key].trim().length > 0) return;
    Object.assign(previousValues, { [key]: form[key] });
    Object.assign(next, { [key]: val });
    filledFields.push(key);
  };

  fillTextIfEmpty('legalName', suggestions.legalName);
  fillTextIfEmpty('mobilePhone', suggestions.mobilePhone);
  fillTextIfEmpty('streetAddress', suggestions.streetAddress);
  fillTextIfEmpty('city', suggestions.city);

  // EMPTY_APPLICATION_FORM initializes `state` to 'PA'; treat untouched default 'PA'
  // (when streetAddress, city, and zip are all empty) as fillable so out-of-state
  // résumés do not get mismatched city/zip with PA.
  const suggestedState = suggestions.state?.value?.trim().toUpperCase();
  const stateIsUntouchedDefault =
    form.state === 'PA' &&
    !form.streetAddress.trim() &&
    !form.city.trim() &&
    !form.zip.trim();
  if (
    suggestedState &&
    (form.state.trim().length === 0 || stateIsUntouchedDefault) &&
    suggestedState !== form.state
  ) {
    previousValues.state = form.state;
    next.state = suggestedState;
    filledFields.push('state');
  }

  fillTextIfEmpty('zip', suggestions.zip);
  fillTextIfEmpty('cdlClass', suggestions.cdlClass);
  fillTextIfEmpty('totalTractorTrailerYears', suggestions.totalTractorTrailerYears);

  if (
    suggestions.endorsements &&
    Array.isArray(suggestions.endorsements.value) &&
    suggestions.endorsements.value.length > 0 &&
    form.endorsements.length === 0
  ) {
    const allowSet = new Set<string>(ALLOWED_ENDORSEMENTS);
    const filtered = suggestions.endorsements.value.filter((item) => allowSet.has(item));
    if (filtered.length > 0) {
      previousValues.endorsements = [...form.endorsements];
      next.endorsements = filtered;
      filledFields.push('endorsements');
    }
  }

  const employers = suggestions.employers?.value ?? [];
  if (employers.length > 0) {
    const seenSignatures = new Set<string>();

    const currentEmployerEmpty =
      !form.currentEmployerName.trim() &&
      !form.currentEmployerRole.trim() &&
      !form.currentEmployerStart.trim() &&
      !form.currentEmployerEnd.trim();

    if (currentEmployerEmpty) {
      const first = employers[0];
      if (first.employerName.trim()) {
        previousValues.currentEmployerName = form.currentEmployerName;
        previousValues.currentEmployerRole = form.currentEmployerRole;
        previousValues.currentEmployerStart = form.currentEmployerStart;
        previousValues.currentEmployerEnd = form.currentEmployerEnd;
        previousValues.currentEmployerIsCurrent = form.currentEmployerIsCurrent;

        next.currentEmployerName = first.employerName.trim();
        filledFields.push('currentEmployerName');

        if (first.role.trim()) {
          next.currentEmployerRole = first.role.trim();
          filledFields.push('currentEmployerRole');
        }
        if (first.startDate.trim()) {
          next.currentEmployerStart = first.startDate.trim();
          filledFields.push('currentEmployerStart');
        }
        next.currentEmployerIsCurrent = first.isCurrent;
        if (!first.isCurrent && first.endDate.trim()) {
          next.currentEmployerEnd = first.endDate.trim();
          filledFields.push('currentEmployerEnd');
        } else {
          next.currentEmployerEnd = '';
        }

        seenSignatures.add(
          buildEmployerSignature(
            next.currentEmployerName,
            next.currentEmployerStart,
            next.currentEmployerEnd,
            next.currentEmployerIsCurrent
          )
        );
      }
    } else if (form.currentEmployerName.trim()) {
      seenSignatures.add(
        buildEmployerSignature(
          form.currentEmployerName,
          form.currentEmployerStart,
          form.currentEmployerEnd,
          form.currentEmployerIsCurrent
        )
      );
    }

    for (const existing of form.additionalEmployers) {
      if (existing.employerName.trim()) {
        seenSignatures.add(
          buildEmployerSignature(
            existing.employerName,
            existing.startDate,
            existing.endDate,
            existing.isCurrent
          )
        );
      }
    }

    const rest = employers.slice(1);
    let additionalMutated = false;

    for (const emp of rest) {
      if (next.additionalEmployers.length >= 5) break;
      const name = emp.employerName.trim();
      if (!name) continue;
      const start = emp.startDate.trim();
      const end = emp.isCurrent ? '' : emp.endDate.trim();
      const sig = buildEmployerSignature(name, start, end, emp.isCurrent);
      if (seenSignatures.has(sig)) continue;

      seenSignatures.add(sig);
      if (!additionalMutated) {
        previousValues.additionalEmployers = form.additionalEmployers.map((e) => ({ ...e }));
        additionalMutated = true;
      }

      const newIdx = next.additionalEmployers.length;
      next.additionalEmployers.push({
        employerName: name,
        role: emp.role.trim(),
        startDate: start,
        endDate: end,
        isCurrent: emp.isCurrent,
        commercialRelevant: false,
        reasonForLeaving: '',
      });
      filledFields.push(`additionalEmployers.${newIdx}.employerName`);
      if (emp.role.trim()) filledFields.push(`additionalEmployers.${newIdx}.role`);
      if (start) filledFields.push(`additionalEmployers.${newIdx}.startDate`);
      if (!emp.isCurrent && end) filledFields.push(`additionalEmployers.${newIdx}.endDate`);
    }
  }

  return {
    form: next,
    filledFields,
    previousValues,
  };
}

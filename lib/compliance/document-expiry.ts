import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { recordAuditEvent } from '@/lib/audit';
import { renderAndSendTemplateEmail } from '@/lib/email/mailer';
import { EMAIL_TEMPLATE_CATALOG } from '@/lib/email/templates';
import { isValidIsoDate, todayInEastern } from '@/lib/compliance/documents';
import {
  daysUntil,
  DOCUMENT_EXPIRY_EMAIL_SUBJECT,
  formatExpiryStatement,
  planReminders,
  reminderIntervalsFromSetting,
  type DocumentReminderKind,
  type ExistingDocumentReminder,
} from '@/lib/compliance/expiry';
import { normalizeReleaseStatus, type ReleaseStatus } from '@/lib/domain/release-gate';
import { setDriverReleaseGateStatus } from '@/lib/domain/release-gate-server';

type AdminClient = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

export interface DocumentExpiryRunResult {
  today: string;
  remindersCreated: number;
  remindersSkipped: number;
  emailsSent: number;
  driversRestricted: number;
  errors: number;
}

interface ExpiryDriverRow {
  id: string;
  disabled_at: string | null;
  profiles:
    | { email?: string | null; account_status?: string | null }
    | Array<{ email?: string | null; account_status?: string | null }>
    | null;
}

interface ExpiryDocTypeRow {
  id: string;
  key: string;
  name: string;
  mandatory_qualification: boolean;
  active: boolean;
}

interface ExpiryDocumentRow {
  id: string;
  driver_id: string;
  document_type_id: string;
  status: string;
  expiration_date: string | null;
}

interface ExpiryReminderRow {
  id: string;
  driver_id: string;
  document_id: string;
  interval_days: number;
  kind: DocumentReminderKind;
  email_sent_at: string | null;
}

function pickSingleRel<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Daily document expiry engine invoked by /api/cron/maintenance.
 *
 * Intentional policy choice: Drivers who have NO verified document of a
 * mandatory_qualification type are NOT restricted by this job (they show as
 * "Upload Required" in My Documents and the Expiring Documents compliance view).
 * Automatic restriction only applies when a driver's effective (verified)
 * mandatory document has expired (daysLeft < 0) AND the driver's release status
 * is currently 'released'. Restoring service stays a manual authorized-management
 * action through the existing release flow after a replacement is verified.
 *
 * Privacy rule: Never log email addresses, driver names, file contents, storage
 * paths, filenames, dates of birth, or document numbers.
 */
export async function runDocumentExpiryEngine(
  admin: AdminClient,
  options?: {
    now?: Date;
    ip?: string;
    sendTemplateEmail?: typeof renderAndSendTemplateEmail;
  }
): Promise<DocumentExpiryRunResult> {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const today = todayInEastern(now);
  const ip = options?.ip || 'cron';
  const sendEmailFn = options?.sendTemplateEmail ?? renderAndSendTemplateEmail;

  const result: DocumentExpiryRunResult = {
    today,
    remindersCreated: 0,
    remindersSkipped: 0,
    emailsSent: 0,
    driversRestricted: 0,
    errors: 0,
  };

  const [
    settingsRes,
    typesRes,
    driversRes,
    docsRes,
    remindersRes,
    gatesRes,
  ] = await Promise.all([
    admin
      .from('settings')
      .select('key, value')
      .in('key', ['document_reminder_intervals', 'document_reminder_email_enabled']),
    admin
      .from('document_types')
      .select('id, key, name, mandatory_qualification, active'),
    admin
      .from('drivers')
      .select('id, disabled_at, profiles(email, account_status)'),
    admin
      .from('driver_documents')
      .select('id, driver_id, document_type_id, status, expiration_date')
      .eq('status', 'verified')
      .not('expiration_date', 'is', null),
    admin
      .from('document_reminders')
      .select('id, driver_id, document_id, interval_days, kind, email_sent_at'),
    admin
      .from('driver_release_gates')
      .select('driver_id, status'),
  ]);

  if (settingsRes.error || typesRes.error || driversRes.error || docsRes.error || remindersRes.error || gatesRes.error) {
    throw new Error('Failed to load document expiry data.');
  }

  let intervalsSetting: unknown = null;
  let emailEnabled = false;
  for (const row of (settingsRes.data ?? []) as Array<{ key: string; value: unknown }>) {
    if (row.key === 'document_reminder_intervals') {
      intervalsSetting = row.value;
    } else if (row.key === 'document_reminder_email_enabled') {
      const val = row.value as { enabled?: unknown } | null;
      emailEnabled = Boolean(val && val.enabled === true);
    }
  }
  const intervals = reminderIntervalsFromSetting(intervalsSetting);

  const typeById = new Map<string, ExpiryDocTypeRow>();
  for (const t of (typesRes.data ?? []) as ExpiryDocTypeRow[]) {
    typeById.set(t.id, t);
  }

  // Only process active drivers; disabled drivers are skipped completely.
  const activeDrivers = new Map<string, { id: string; email: string }>();
  for (const d of (driversRes.data ?? []) as ExpiryDriverRow[]) {
    if (d.disabled_at) continue;
    const prof = pickSingleRel(d.profiles);
    if (prof?.account_status === 'inactive_disabled') continue;
    activeDrivers.set(d.id, {
      id: d.id,
      email: typeof prof?.email === 'string' ? prof.email.trim() : '',
    });
  }

  const existingByDocId = new Map<string, ExistingDocumentReminder[]>();
  for (const r of (remindersRes.data ?? []) as ExpiryReminderRow[]) {
    const list = existingByDocId.get(r.document_id) ?? [];
    list.push({ interval_days: r.interval_days, kind: r.kind });
    existingByDocId.set(r.document_id, list);
  }

  const releaseStatusByDriver = new Map<string, ReleaseStatus>();
  for (const g of (gatesRes.data ?? []) as Array<{ driver_id: string; status: string | null }>) {
    if (g.driver_id) {
      releaseStatusByDriver.set(g.driver_id, normalizeReleaseStatus(g.status));
    }
  }

  const tplDef = EMAIL_TEMPLATE_CATALOG.find((t) => t.event_key === 'document_expiry_reminder');
  const fallbackSubject = tplDef?.defaultSubject ?? DOCUMENT_EXPIRY_EMAIL_SUBJECT;
  const fallbackBody =
    tplDef?.defaultBody ??
    '{{expiry_statement}} Please upload your renewed document through the Driver Portal to avoid interruption to your driving eligibility.\n\nSAFETY FIRST';

  for (const doc of (docsRes.data ?? []) as ExpiryDocumentRow[]) {
    if (doc.status !== 'verified' || !doc.expiration_date || !isValidIsoDate(doc.expiration_date)) {
      continue;
    }

    const driver = activeDrivers.get(doc.driver_id);
    if (!driver) continue;

    const docType = typeById.get(doc.document_type_id);
    if (!docType) continue;

    const daysLeft = daysUntil(doc.expiration_date, today);
    const existingForDoc = existingByDocId.get(doc.id) ?? [];

    const planned = planReminders({
      documentId: doc.id,
      expirationDate: doc.expiration_date,
      today,
      intervals,
      existing: existingForDoc,
    });

    if (planned.length > 0) {
      const insertPayloads = planned.map((p) => ({
        driver_id: driver.id,
        document_id: p.document_id,
        interval_days: p.interval_days,
        kind: p.kind,
        due_on: p.due_on,
      }));

      const { data: insertedRows, error: insertErr } = await admin
        .from('document_reminders')
        .upsert(insertPayloads, {
          onConflict: 'document_id,interval_days,kind',
          ignoreDuplicates: true,
        })
        .select('id, driver_id, document_id, interval_days, kind, email_sent_at');

      if (insertErr) {
        result.errors += 1;
        console.error('Document expiry reminder insert failed', {
          documentId: doc.id,
          typeKey: docType.key,
        });
      } else {
        const createdRows = (insertedRows ?? []) as ExpiryReminderRow[];
        for (const row of createdRows) {
          if (row.kind === 'skipped') {
            result.remindersSkipped += 1;
            continue;
          }
          result.remindersCreated += 1;

          if (emailEnabled && !row.email_sent_at && driver.email) {
            try {
              const expiryStatement = formatExpiryStatement(docType.name, daysLeft);
              const sendRes = await sendEmailFn({
                eventKey: 'document_expiry_reminder',
                to: driver.email,
                recipientRef: driver.id,
                fallbackSubject,
                fallbackBody,
                variables: {
                  document_name: docType.name,
                  expiry_statement: expiryStatement,
                },
              });

              if (sendRes.ok) {
                const { error: sentErr } = await admin
                  .from('document_reminders')
                  .update({ email_sent_at: nowIso })
                  .eq('id', row.id);
                if (sentErr) {
                  result.errors += 1;
                  console.error('Document expiry reminder email_sent_at update failed', {
                    reminderId: row.id,
                    typeKey: docType.key,
                  });
                } else {
                  result.emailsSent += 1;
                }
              } else {
                result.errors += 1;
                console.error('Document expiry reminder email failed', {
                  reminderId: row.id,
                  typeKey: docType.key,
                  status: sendRes.status,
                });
              }
            } catch {
              result.errors += 1;
              console.error('Document expiry reminder email threw error', {
                reminderId: row.id,
                typeKey: docType.key,
              });
            }
          }
        }
      }
    }

    // Restriction rule: only expired mandatory_qualification verified docs for currently 'released' drivers.
    if (docType.mandatory_qualification && daysLeft < 0) {
      const currentStatus = releaseStatusByDriver.get(driver.id) ?? 'not_released';
      if (currentStatus === 'released') {
        const restrictRes = await setDriverReleaseGateStatus(admin, {
          driverId: driver.id,
          status: 'restricted',
          reasonCategory: 'credential',
          actorId: null,
          nowIso,
        });

        if (restrictRes.error) {
          result.errors += 1;
          console.error('Document expiry restriction failed', {
            driverId: driver.id,
            typeKey: docType.key,
          });
        } else {
          releaseStatusByDriver.set(driver.id, 'restricted');
          result.driversRestricted += 1;
          await recordAuditEvent({
            actorRole: null,
            action: 'document_expired_restriction',
            entityType: 'driver_release_gates',
            entityId: driver.id,
            metadata: {
              driverId: driver.id,
              documentTypeKey: docType.key,
              previousStatus: 'released',
              status: 'restricted',
              reasonCategory: 'credential',
            },
            ip,
          });
        }
      }
    }
  }

  return result;
}

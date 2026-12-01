'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save } from 'lucide-react';
import { toast } from 'sonner';

interface SettingsManagerClientProps {
  address: {
    street: string;
    city: string;
    state: string;
    zip: string;
    terminal: string;
    map_pin_enabled: boolean;
    verified: boolean;
  };
  brandQualifier: { text: string; legal_status: string; verified: boolean };
  emails: { recruiting: string; office: string; domain: string; verified: boolean };
  fadvConfig: {
    employer_portal_url: string;
    candidates_info_url: string;
    minimum_data_export_enabled: boolean;
    owner_confirmed: boolean;
    verified: boolean;
  };
  stagingBanner: { show_staging_notice: boolean; owner_uat_signed_off: boolean; verified: boolean };
  stagingReviewControls: {
    show_unapproved_compensation_in_staging: boolean;
    show_flex_copy_in_staging: boolean;
    verified: boolean;
  };
}

export function SettingsManagerClient({
  address,
  brandQualifier,
  emails,
  fadvConfig,
  stagingBanner,
  stagingReviewControls,
}: SettingsManagerClientProps) {
  const router = useRouter();
  const [addr, setAddr] = useState(address);
  const [brand, setBrand] = useState(brandQualifier);
  const [mailCfg, setMailCfg] = useState(emails);
  const [fadv, setFadv] = useState(fadvConfig);
  const [uat, setUat] = useState(stagingBanner);
  const [reviewCtrl, setReviewCtrl] = useState(stagingReviewControls);
  const [busy, setBusy] = useState(false);

  async function save(key: string, verified: boolean, value: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, verified, value }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Unable to save setting.');
      toast.success(`Saved ${key.replace(/_/g, ' ')}.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Primary Address */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0E0B1F]">
          Primary Dispatch Address &amp; Map Pin Verification
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">Street</label>
            <input
              type="text"
              value={addr.street}
              onChange={(e) => setAddr({ ...addr, street: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">City</label>
            <input
              type="text"
              value={addr.city}
              onChange={(e) => setAddr({ ...addr, city: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">ZIP</label>
            <input
              type="text"
              value={addr.zip}
              onChange={(e) => setAddr({ ...addr, zip: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 font-mono text-sm"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-6 text-xs font-medium text-[#0E0B1F]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={addr.verified}
              onChange={(e) => setAddr({ ...addr, verified: e.target.checked })}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Owner Verified Address</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={addr.map_pin_enabled}
              onChange={(e) => setAddr({ ...addr, map_pin_enabled: e.target.checked })}
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Enable Public Map Pin (Only After Verification)</span>
          </label>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            save('company_address', addr.verified, {
              street: addr.street,
              city: addr.city,
              state: addr.state,
              zip: addr.zip,
              terminal: addr.terminal,
              map_pin_enabled: addr.map_pin_enabled,
            })
          }
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Address Settings</span>
        </button>
      </section>

      {/* Brand Qualifier */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0E0B1F]">
          Contracted Service Provider &amp; FedEx Trademark Qualifier
        </h2>
        <textarea
          rows={2}
          value={brand.text}
          onChange={(e) => setBrand({ ...brand, text: e.target.value })}
          className="w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
        />
        <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
          <input
            type="checkbox"
            checked={brand.verified}
            onChange={(e) => setBrand({ ...brand, verified: e.target.checked })}
            className="h-4 w-4 accent-[#200C78]"
          />
          <span>Approved by Owner &amp; Legal</span>
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            save('brand_qualifier', brand.verified, {
              text: brand.text,
              legal_status: brand.verified ? 'Approved' : 'Pending owner/legal approval',
            })
          }
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Brand Qualifier</span>
        </button>
      </section>

      {/* Contact Emails & First Advantage Config */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0E0B1F]">Official 52 Logistics Emails</h2>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                Recruiting Inbox
              </label>
              <input
                type="email"
                value={mailCfg.recruiting}
                onChange={(e) => setMailCfg({ ...mailCfg, recruiting: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-[#5C586E]">
                Office Inbox
              </label>
              <input
                type="email"
                value={mailCfg.office}
                onChange={(e) => setMailCfg({ ...mailCfg, office: e.target.value })}
                className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-sm"
              />
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              save('contact_emails', true, {
                recruiting: mailCfg.recruiting,
                office: mailCfg.office,
                domain: mailCfg.domain,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save Contact Emails</span>
          </button>
        </section>

        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0E0B1F]">
            First Advantage Manual Portal &amp; Owner UAT
          </h2>
          <div>
            <label className="block text-xs font-semibold uppercase text-[#5C586E]">
              Employer Portal Reference URL (HTTPS)
            </label>
            <input
              type="url"
              value={fadv.employer_portal_url}
              onChange={(e) => setFadv({ ...fadv, employer_portal_url: e.target.value })}
              className="mt-1 min-h-[40px] w-full border border-[#DDD9CF] bg-[#F7F6F2] px-3 py-2 text-xs"
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0E0B1F]">
            <input
              type="checkbox"
              checked={fadv.verified}
              onChange={(e) =>
                setFadv({ ...fadv, verified: e.target.checked, owner_confirmed: e.target.checked })
              }
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>First Advantage Minimum-Data Manual Handoff Confirmed</span>
          </label>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              save('fadv_portal_config', fadv.verified, {
                employer_portal_url: fadv.employer_portal_url,
                candidates_info_url: fadv.candidates_info_url,
                minimum_data_export_enabled: fadv.minimum_data_export_enabled,
                owner_confirmed: fadv.owner_confirmed,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save First Advantage Config</span>
          </button>

          <div className="border-t border-[#DDD9CF] pt-4 space-y-2">
            <label className="flex items-center gap-2 text-xs font-bold text-[#0E0B1F]">
              <input
                type="checkbox"
                checked={uat.owner_uat_signed_off}
                onChange={(e) =>
                  setUat({ ...uat, owner_uat_signed_off: e.target.checked, verified: e.target.checked })
                }
                className="h-4 w-4 accent-[#200C78]"
              />
              <span>Owner UAT Sign-Off Completed</span>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                save('staging_banner', uat.owner_uat_signed_off, {
                  show_staging_notice: uat.show_staging_notice,
                  owner_uat_signed_off: uat.owner_uat_signed_off,
                })
              }
              className="inline-flex min-h-[38px] items-center gap-2 border border-[#200C78] px-3 py-1.5 text-xs font-bold uppercase text-[#200C78]"
            >
              <span>Save UAT Sign-Off</span>
            </button>
          </div>
        </section>
      </div>

      {/* Staging Review & Owner-Approval Controls (SRS v4.5 B3 & B4) */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0E0B1F]">
          Staging Review &amp; Owner-Approval Visibility Controls
        </h2>
        <p className="text-xs text-[#5C586E]">
          In staging (<code className="font-mono">APP_ENV=staging</code>), pending compensation notes
          and the verbatim Flex Driver Program copy can be shown labelled{' '}
          <strong>Pending confirmation</strong>. In production, unapproved items stay hidden until
          owner approval is recorded.
        </p>
        <div className="flex flex-col gap-2 text-xs font-medium text-[#0E0B1F]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={reviewCtrl.show_unapproved_compensation_in_staging}
              onChange={(e) =>
                setReviewCtrl({
                  ...reviewCtrl,
                  show_unapproved_compensation_in_staging: e.target.checked,
                })
              }
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Show unapproved job compensation notes in staging (labelled Pending confirmation)</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={reviewCtrl.show_flex_copy_in_staging}
              onChange={(e) =>
                setReviewCtrl({
                  ...reviewCtrl,
                  show_flex_copy_in_staging: e.target.checked,
                })
              }
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Show Flex Driver Program copy in staging (labelled Pending confirmation)</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={reviewCtrl.verified}
              onChange={(e) =>
                setReviewCtrl({
                  ...reviewCtrl,
                  verified: e.target.checked,
                })
              }
              className="h-4 w-4 accent-[#200C78]"
            />
            <span>Owner Approved Flex Driver Program Copy for Production Display</span>
          </label>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            save('staging_review_controls', reviewCtrl.verified, {
              show_unapproved_compensation_in_staging:
                reviewCtrl.show_unapproved_compensation_in_staging,
              show_flex_copy_in_staging: reviewCtrl.show_flex_copy_in_staging,
            })
          }
          className="inline-flex min-h-[40px] items-center gap-2 bg-[#200C78] px-4 py-2 text-xs font-bold uppercase text-[#F7F6F2]"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Staging &amp; Flex Visibility Controls</span>
        </button>
      </section>
    </div>
  );
}

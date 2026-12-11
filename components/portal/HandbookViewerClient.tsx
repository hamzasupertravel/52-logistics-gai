'use client';

import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Download, FileText, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { SafeProse } from '@/components/portal/SafeProse';
import {
  SignaturePadField,
  type ElectronicSignaturePayload,
} from '@/components/portal/SignaturePadField';
import { ProtectedContent } from '@/components/security/ProtectedContent';
import type { HandbookVersionRecord } from '@/lib/portal/data';

interface HandbookViewerClientProps {
  currentVersion: HandbookVersionRecord | null;
  signedAcknowledgement: {
    id: string;
    signature_name: string;
    signed_at: string;
    object_version: string;
  } | null;
  isDriverAccount: boolean;
  defaultSignerName: string;
}

export function HandbookViewerClient({
  currentVersion,
  signedAcknowledgement,
  isDriverAccount,
  defaultSignerName,
}: HandbookViewerClientProps) {
  const router = useRouter();

  if (!currentVersion) {
    return (
      <div className="border border-[#DDD9CF] bg-[#FFFFFF] p-6 text-sm text-[#5C586E]">
        No handbook version is currently loaded. Contact 52 Logistics administration.
      </div>
    );
  }

  const isApproved = currentVersion.approval_state === 'approved';
  const isSigned = Boolean(signedAcknowledgement);
  const canDownload = isApproved && isSigned;

  async function handleSign(sig: ElectronicSignaturePayload) {
    if (!currentVersion) return;
    const res = await fetch(`/api/portal/handbook/${currentVersion.id}/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sig),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Unable to sign handbook.');
    }
    toast.success('Handbook acknowledgement recorded. Download unlocked.');
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {!isApproved && (
        <div className="border border-[#B45309]/40 bg-[#FFFBEB] p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-[#0E0B1F]">
                Draft — Pending Owner Approval
              </p>
              <p className="text-sm leading-relaxed text-[#5C586E]">
                Version {currentVersion.version_label} is a staging placeholder and cannot count as final company policy, accept official driver signatures, or unlock handbook downloads until 52 Logistics uploads and approves the authoritative Driver Handbook.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Handbook Header & Server-Gated Downloads */}
      <ProtectedContent>
        <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
          <div className="flex flex-col gap-4 border-b border-[#DDD9CF] pb-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-mono text-xs uppercase text-[#5C586E] tabular-nums">
                Version {currentVersion.version_label} ·{' '}
                {isApproved ? 'Owner Approved' : 'Draft / Pending Approval'}
                {currentVersion.effective_date ? ` · Effective ${currentVersion.effective_date}` : ''}
              </p>
              <h2 className="mt-1 text-xl font-bold text-[#0E0B1F]">{currentVersion.title}</h2>
              {currentVersion.change_summary && (
                <p className="mt-2 text-sm text-[#5C586E]">{currentVersion.change_summary}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {canDownload ? (
                <>
                  <a
                    href={`/api/portal/handbook/${currentVersion.id}/download`}
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap bg-[#200C78] px-4 py-2 text-sm font-semibold text-[#F7F6F2] transition-colors hover:bg-[#2C1299]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download Handbook PDF</span>
                  </a>
                  <a
                    href={`/api/portal/handbook/${currentVersion.id}/receipt`}
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap border border-[#DDD9CF] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#0E0B1F] hover:border-[#200C78]"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    <span>Download Signed Receipt</span>
                  </a>
                </>
              ) : (
                <span className="inline-flex min-h-[44px] items-center gap-2 border border-[#DDD9CF] bg-[#F7F6F2] px-4 py-2 text-xs font-semibold text-[#5C586E]">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {!isApproved
                      ? 'Download Locked (Pending Approved Handbook)'
                      : 'Sign Below to Unlock PDF Download'}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="mt-5">
            <SafeProse markdown={currentVersion.content_markdown} />
          </div>
        </section>
      </ProtectedContent>

      {/* Electronic Signature Section */}
      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-bold text-[#0E0B1F]">
          Electronic Policy Acknowledgement
        </h2>

        {isSigned && signedAcknowledgement ? (
          <div className="mt-4 border border-[#15803D]/30 bg-[#F0FDF4] p-4">
            <p className="flex items-center gap-2 text-sm font-bold text-[#15803D]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Signed by {signedAcknowledgement.signature_name}</span>
            </p>
            <p className="mt-1 font-mono text-xs text-[#5C586E] tabular-nums">
              Version {signedAcknowledgement.object_version} · Recorded{' '}
              {new Date(signedAcknowledgement.signed_at).toLocaleString()}
            </p>
          </div>
        ) : !isApproved ? (
          <p className="mt-3 text-sm text-[#5C586E]">
            Electronic signature will be enabled once 52 Logistics administration approves and publishes the official Driver Handbook version.
          </p>
        ) : !isDriverAccount ? (
          <p className="mt-3 text-sm text-[#5C586E]">
            Staff Preview Mode: Only active driver accounts sign policy acknowledgements.
          </p>
        ) : (
          <div className="mt-4">
            <SignaturePadField
              statement={
                currentVersion.acknowledgement_statement?.trim() ||
                `I acknowledge receipt and review of ${currentVersion.title} (${currentVersion.version_label}).`
              }
              defaultName={defaultSignerName}
              submitLabel="Sign Handbook Acknowledgement"
              onSubmit={handleSign}
            />
          </div>
        )}
      </section>
    </div>
  );
}

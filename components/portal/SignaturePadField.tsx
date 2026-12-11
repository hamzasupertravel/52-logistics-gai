'use client';

import { useEffect, useId, useRef, useState } from 'react';
import SignaturePad from 'signature_pad';
import { Eraser, PenLine } from 'lucide-react';

export interface ElectronicSignaturePayload {
  signatureName: string;
  confirmedStatement: true;
  signatureData: string | null;
}

interface SignaturePadFieldProps {
  statement: string;
  defaultName?: string;
  submitLabel?: string;
  disabled?: boolean;
  onSubmit: (payload: ElectronicSignaturePayload) => Promise<void>;
}

export function SignaturePadField({
  statement,
  defaultName = '',
  submitLabel = 'Submit Electronic Signature',
  disabled = false,
  onSubmit,
}: SignaturePadFieldProps) {
  const nameInputId = useId();
  const checkboxId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<SignaturePad | null>(null);

  const [signatureName, setSignatureName] = useState(defaultName);
  const [confirmedStatement, setConfirmedStatement] = useState(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const pad = new SignaturePad(canvas, {
      penColor: '#0E0B1F',
      backgroundColor: '#FFFFFF',
    });
    padRef.current = pad;

    const handleEnd = () => {
      setHasStroke(!pad.isEmpty());
    };
    pad.addEventListener('endStroke', handleEnd);

    const resizeCanvas = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const existingData = pad.isEmpty() ? null : pad.toData();
      canvas.width = rect.width * ratio;
      canvas.height = rect.height * ratio;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(ratio, ratio);
      }
      pad.clear();
      if (existingData) {
        pad.fromData(existingData);
      }
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      pad.removeEventListener('endStroke', handleEnd);
      pad.off();
      padRef.current = null;
    };
  }, []);

  function handleClear() {
    padRef.current?.clear();
    setHasStroke(false);
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = signatureName.trim();
    if (trimmedName.length < 2) {
      setErrorMsg('Enter your full legal name to sign.');
      return;
    }
    if (!confirmedStatement) {
      setErrorMsg('Confirm the acknowledgement statement checkbox before signing.');
      return;
    }

    const pad = padRef.current;
    const signatureData = pad && !pad.isEmpty() ? pad.toDataURL('image/png') : null;

    setSubmitting(true);
    try {
      await onSubmit({
        signatureName: trimmedName,
        confirmedStatement: true,
        signatureData,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record signature.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleFormSubmit}
      data-protected-exempt="true"
      className="space-y-4 border-t border-[#DDD9CF] pt-5"
    >
      <div className="bg-[#F7F6F2] p-4 text-sm text-[#0E0B1F]">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#5C586E]">
          Acknowledgement Statement
        </p>
        <p className="mt-1.5 leading-relaxed">{statement}</p>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#0E0B1F]">
            <PenLine className="h-3.5 w-3.5 text-[#200C78]" aria-hidden="true" />
            <span>Draw Signature (Optional with Typed Legal Name)</span>
          </span>
          <button
            type="button"
            onClick={handleClear}
            disabled={disabled || submitting || !hasStroke}
            className="inline-flex min-h-[36px] items-center gap-1 border border-[#DDD9CF] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#0E0B1F] hover:border-[#200C78] disabled:opacity-50"
          >
            <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
        <div className="border border-[#DDD9CF] bg-[#FFFFFF]">
          <canvas
            ref={canvasRef}
            aria-label="Electronic signature drawing pad"
            className="h-32 w-full touch-none cursor-crosshair"
          />
        </div>
        <p className="mt-1 text-xs text-[#5C586E]">
          Keyboard and screen-reader users may complete electronic signing using the typed legal name and confirmation checkbox below.
        </p>
      </div>

      <div>
        <label htmlFor={nameInputId} className="block text-sm font-medium text-[#0E0B1F]">
          Typed Full Legal Name
        </label>
        <input
          id={nameInputId}
          type="text"
          value={signatureName}
          onChange={(e) => setSignatureName(e.target.value)}
          placeholder="First and Last Legal Name"
          required
          disabled={disabled || submitting}
          className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none disabled:bg-[#F7F6F2]"
        />
      </div>

      <label htmlFor={checkboxId} className="flex min-h-[44px] cursor-pointer items-start gap-3">
        <input
          id={checkboxId}
          type="checkbox"
          checked={confirmedStatement}
          onChange={(e) => setConfirmedStatement(e.target.checked)}
          disabled={disabled || submitting}
          className="mt-1 h-4 w-4 shrink-0 accent-[#200C78]"
        />
        <span className="text-sm leading-relaxed text-[#0E0B1F]">
          I confirm that my typed name and electronic signature carry the same intent and legal record as my handwritten signature for this 52 Logistics, Inc. policy acknowledgement.
        </span>
      </label>

      {errorMsg && (
        <div role="alert" className="border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      <button
        type="submit"
        disabled={disabled || submitting}
        className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap bg-[#F4640C] px-5 py-2.5 text-sm font-bold text-[#0E0B1F] transition-colors hover:bg-[#FF7824] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? 'Recording Signature...' : submitLabel}
      </button>
    </form>
  );
}

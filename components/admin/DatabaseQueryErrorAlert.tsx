import { AlertTriangle } from 'lucide-react';

export function DatabaseQueryErrorAlert({
  title = 'Unable to load records',
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 border border-[#B91C1C]/40 bg-[#FEE2E2] p-5 text-sm text-[#7F1D1D]"
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div>
        <p className="font-bold">{title}</p>
        <p className="mt-1 text-xs leading-relaxed">{message}</p>
      </div>
    </div>
  );
}

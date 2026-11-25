export default function Loading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[60vh] flex-col items-center justify-center bg-[#F7F6F2] px-4 text-[#0E0B1F]"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#200C78] border-t-[#F4640C]" />
      <p className="mt-4 text-sm font-medium text-[#5C586E]">Loading 52 Logistics...</p>
    </div>
  );
}

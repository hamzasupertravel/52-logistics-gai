import { parseMarkdownBlocks } from '@/lib/portal/academy';

export function SafeProse({ markdown, className = '' }: { markdown: string; className?: string }) {
  const blocks = parseMarkdownBlocks(markdown);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-4 text-sm leading-relaxed text-[#0E0B1F] ${className}`}>
      {blocks.map((block, index) => {
        if (block.type === 'h2') {
          return (
            <h3 key={index} className="pt-2 text-base font-bold text-[#200C78]">
              {block.text}
            </h3>
          );
        }
        if (block.type === 'h3') {
          return (
            <h4 key={index} className="pt-1 text-sm font-semibold text-[#0E0B1F]">
              {block.text}
            </h4>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={index} className="list-disc space-y-1.5 pl-5 text-[#0E0B1F]">
              {(block.items ?? []).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={index} className="list-decimal space-y-1.5 pl-5 text-[#0E0B1F]">
              {(block.items ?? []).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={index} className="text-sm leading-relaxed text-[#0E0B1F]">
            {block.text}
          </p>
        );
      })}
    </div>
  );
}

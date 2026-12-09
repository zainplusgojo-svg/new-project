import { Fragment } from 'react';
import { parseMarkdownBlocks, type InlineSegment } from '../lib/formatMarkdown';

function InlineContent({ segments }: { segments: InlineSegment[] }) {
  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-slate-900">
              {seg.value}
            </strong>
          );
        }
        if (seg.type === 'code') {
          return (
            <code
              key={idx}
              className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800"
            >
              {seg.value}
            </code>
          );
        }
        return <Fragment key={idx}>{seg.value}</Fragment>;
      })}
    </>
  );
}

export function FormattedText({ text }: { text: string }) {
  const blocks = parseMarkdownBlocks(text);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-800">
      {blocks.map((block, idx) => {
        if (block.type === 'hr') {
          return <hr key={idx} className="my-2 border-slate-200" />;
        }
        if (block.type === 'heading') {
          return (
            <h4 key={idx} className="pt-1 text-sm font-semibold text-slate-900">
              <InlineContent segments={block.segments} />
            </h4>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={idx} className="list-disc space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>
                  <InlineContent segments={item} />
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol key={idx} className="list-decimal space-y-1.5 pl-5">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>
                  <InlineContent segments={item} />
                </li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx}>
            <InlineContent segments={block.segments} />
          </p>
        );
      })}
    </div>
  );
}

import { Fragment, useState } from 'react';
import { Check, Code2, Copy, Download, ExternalLink, Eye, ImageIcon } from 'lucide-react';
import {
  isPreviewableHtmlCode,
  parseMarkdownBlocks,
  type InlineSegment,
} from '../lib/formatMarkdown';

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

function buildPreviewSrcDoc(language: string, code: string): string {
  const trimmed = code.trim();
  const lower = trimmed.toLowerCase();
  if (lower.includes('<!doctype') || lower.includes('<html')) {
    return code;
  }
  if (language.toLowerCase() === 'svg' || lower.startsWith('<svg')) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>html,body{margin:0;padding:16px;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#ffffff;box-sizing:border-box;}svg{width:100%;max-width:100%;max-height:90vh;height:auto;}</style></head><body>${trimmed}</body></html>`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body>${code}</body></html>`;
}

function inferImageFilename(src: string): string {
  if (src.startsWith('data:image/webp')) return 'ai-image.webp';
  if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')) return 'ai-image.jpg';
  if (src.startsWith('data:image/svg+xml')) return 'ai-image.svg';
  return 'ai-image.png';
}

function ImageBlockView({ alt, src }: { alt: string; src: string }) {
  const [loadFailed, setLoadFailed] = useState(false);
  const isHttp = /^https?:\/\//i.test(src);

  const handleDownloadImage = () => {
    try {
      const a = document.createElement('a');
      a.href = src;
      a.download = inferImageFilename(src);
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // Ignore download failure
    }
  };

  return (
    <figure className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5 text-xs">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-700">
          <ImageIcon className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
          <span className="truncate">{alt || 'Generated Image'}</span>
        </span>
        <div className="flex items-center gap-1.5">
          {!isHttp ? (
            <button
              type="button"
              onClick={handleDownloadImage}
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>Download Image</span>
            </button>
          ) : (
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              <span>Open Image</span>
            </a>
          )}
        </div>
      </div>

      {loadFailed ? (
        <div className="p-4 text-xs text-slate-600">
          Could not display external image directly in this frame.{' '}
          {isHttp && (
            <a
              href={src}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-blue-600 underline hover:text-blue-700"
            >
              Open image in new tab
            </a>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-center bg-slate-100/70 p-2">
          <img
            src={src}
            alt={alt || 'Generated AI image'}
            referrerPolicy="no-referrer"
            onError={() => setLoadFailed(true)}
            className="max-h-[420px] w-auto max-w-full rounded object-contain"
          />
        </div>
      )}
    </figure>
  );
}

function CodeBlockView({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const canPreviewHtml = isPreviewableHtmlCode(language, code);
  const isSvg = language.toLowerCase() === 'svg' || code.trim().toLowerCase().startsWith('<svg');

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownloadHtml = () => {
    try {
      const content = isSvg ? code : buildPreviewSrcDoc(language, code);
      const blob = new Blob([content], {
        type: isSvg ? 'image/svg+xml;charset=utf-8' : 'text/html;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = isSvg ? 'ai-graphic.svg' : 'ai-website.html';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch {
      // Ignore download failure
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
        <span className="font-mono font-medium uppercase tracking-wide text-slate-300">
          {language || 'code'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {canPreviewHtml && (
            <>
              <button
                type="button"
                onClick={() => setShowPreview((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-500"
              >
                {showPreview ? (
                  <>
                    <Code2 className="h-3 w-3" aria-hidden="true" />
                    <span>Show Code</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" aria-hidden="true" />
                    <span>Live Preview</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                <span>{isSvg ? 'Download .svg' : 'Download .html'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                <span className="text-emerald-300">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>Copy Code</span>
              </>
            )}
          </button>
        </div>
      </div>

      {showPreview && canPreviewHtml ? (
        <iframe
          title="Generated Website Preview"
          srcDoc={buildPreviewSrcDoc(language, code)}
          sandbox="allow-scripts"
          className="h-[340px] w-full bg-white"
        />
      ) : (
        <pre className="max-h-[340px] overflow-auto p-3 font-mono text-xs leading-relaxed text-slate-100">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function FormattedText({ text }: { text: string }) {
  const blocks = parseMarkdownBlocks(text);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-800">
      {blocks.map((block, idx) => {
        if (block.type === 'image') {
          return <ImageBlockView key={idx} alt={block.alt} src={block.src} />;
        }
        if (block.type === 'codeblock') {
          return (
            <CodeBlockView
              key={idx}
              language={block.language}
              code={block.code}
            />
          );
        }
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

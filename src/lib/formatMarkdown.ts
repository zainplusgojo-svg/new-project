export type InlineSegment =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'code'; value: string };

export type MarkdownBlock =
  | { type: 'heading'; level: number; segments: InlineSegment[] }
  | { type: 'paragraph'; segments: InlineSegment[] }
  | { type: 'ul'; items: InlineSegment[][] }
  | { type: 'ol'; items: InlineSegment[][] }
  | { type: 'codeblock'; language: string; code: string }
  | { type: 'image'; alt: string; src: string }
  | { type: 'hr' };

export function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml)(?:;[^,]*)?,[a-zA-Z0-9+/=_%.-]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function parseInlineSegments(input: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: input.slice(lastIndex, match.index),
      });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      segments.push({ type: 'bold', value: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      segments.push({ type: 'code', value: token.slice(1, -1) });
    } else {
      segments.push({ type: 'text', value: token });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', value: input.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: input }];
}

export function isPreviewableHtmlCode(language: string, code: string): boolean {
  const lang = language.trim().toLowerCase();
  const sample = code.trim().toLowerCase();
  if (!sample) return false;
  if (lang === 'html' || lang === 'htm' || lang === 'svg') {
    return /<[a-z][\s\S]*>/i.test(sample);
  }
  return (
    sample.includes('<!doctype html') ||
    sample.includes('<html') ||
    (sample.includes('<body') && sample.includes('</body>')) ||
    (sample.includes('<svg') && sample.includes('</svg>')) ||
    (sample.includes('<style') && sample.includes('</style>') && /<(div|main|section|h1|button)\b/i.test(sample))
  );
}

const IMAGE_LINE_REGEX = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)\s*$/;
const INLINE_IMAGE_REGEX = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function pushParagraphWithInlineImages(text: string, blocks: MarkdownBlock[]): void {
  INLINE_IMAGE_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let foundImage = false;

  while ((match = INLINE_IMAGE_REGEX.exec(text)) !== null) {
    const src = match[2];
    if (!isSafeImageSrc(src)) continue;
    foundImage = true;
    const before = text.slice(lastIndex, match.index).trim();
    if (before) {
      blocks.push({
        type: 'paragraph',
        segments: parseInlineSegments(before),
      });
    }
    blocks.push({
      type: 'image',
      alt: match[1].trim() || 'Generated image',
      src,
    });
    lastIndex = INLINE_IMAGE_REGEX.lastIndex;
  }

  if (!foundImage) {
    blocks.push({
      type: 'paragraph',
      segments: parseInlineSegments(text),
    });
    return;
  }

  const after = text.slice(lastIndex).trim();
  if (after) {
    blocks.push({
      type: 'paragraph',
      segments: parseInlineSegments(after),
    });
  }
}

export function parseMarkdownBlocks(rawText: string): MarkdownBlock[] {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line) {
      i += 1;
      continue;
    }

    // Standalone Markdown image (![alt](url))
    const imageMatch = IMAGE_LINE_REGEX.exec(line);
    if (imageMatch && isSafeImageSrc(imageMatch[2])) {
      blocks.push({
        type: 'image',
        alt: imageMatch[1].trim() || 'Generated image',
        src: imageMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    // Fenced code blocks (handles optional filename info string & unclosed streaming blocks)
    const fenceStart = /^```([a-zA-Z0-9_-]*)(?:\s+.*)?$/.exec(line);
    if (fenceStart) {
      const language = (fenceStart[1] || 'text').toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && /^```\s*$/.test(lines[i].trim())) {
        i += 1;
      }
      blocks.push({
        type: 'codeblock',
        language,
        code: codeLines.join('\n'),
      });
      continue;
    }

    // Raw unfenced HTML or SVG document returned directly without backticks
    if (/^<!doctype\s+html|^<html[\s>]|^<svg[\s>]/i.test(line)) {
      const isSvg = /^<svg[\s>]/i.test(line);
      const endTagRegex = isSvg ? /<\/svg>\s*$/i : /<\/html>\s*$/i;
      const htmlLines: string[] = [rawLine];
      i += 1;
      if (!endTagRegex.test(line)) {
        while (i < lines.length) {
          htmlLines.push(lines[i]);
          if (endTagRegex.test(lines[i].trim())) {
            i += 1;
            break;
          }
          i += 1;
        }
      }
      blocks.push({
        type: 'codeblock',
        language: isSvg ? 'svg' : 'html',
        code: htmlLines.join('\n'),
      });
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        segments: parseInlineSegments(headingMatch[2]),
      });
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(line)) {
      const items: InlineSegment[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*]\s+/, '');
        items.push(parseInlineSegments(itemText));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: InlineSegment[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(parseInlineSegments(itemText));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paragraphLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !IMAGE_LINE_REGEX.test(lines[i].trim()) &&
      !/^```/.test(lines[i].trim()) &&
      !/^<!doctype\s+html|^<html[\s>]|^<svg[\s>]/i.test(lines[i].trim()) &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paragraphLines.push(lines[i].trim());
      i += 1;
    }
    pushParagraphWithInlineImages(paragraphLines.join(' '), blocks);
  }

  return blocks;
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPreviewableHtmlCode,
  isSafeImageSrc,
  parseInlineSegments,
  parseMarkdownBlocks,
} from './formatMarkdown';

test('parseInlineSegments splits bold and inline code cleanly', () => {
  const segs = parseInlineSegments('Use **Solar PV** and `npm run build` now.');
  assert.deepEqual(segs, [
    { type: 'text', value: 'Use ' },
    { type: 'bold', value: 'Solar PV' },
    { type: 'text', value: ' and ' },
    { type: 'code', value: 'npm run build' },
    { type: 'text', value: ' now.' },
  ]);
});

test('parseMarkdownBlocks parses headings, unordered lists, ordered lists, horizontal rules, and paragraphs', () => {
  const blocks = parseMarkdownBlocks(
    '### Summary\n\nIntro line.\n\n---\n\n* **Point A:** Alpha\n* **Point B:** Beta\n\n1. First\n2. Second',
  );
  assert.equal(blocks.length, 5);
  assert.equal(blocks[0]?.type, 'heading');
  assert.equal(blocks[1]?.type, 'paragraph');
  assert.equal(blocks[2]?.type, 'hr');
  assert.equal(blocks[3]?.type, 'ul');
  assert.equal(blocks[4]?.type, 'ol');
});

test('parseMarkdownBlocks preserves fenced HTML code blocks (including filename info strings) and detects previewable HTML', () => {
  const raw =
    'Here is your website:\n\n```html index.html\n<!DOCTYPE html>\n<html>\n  <body><h1>Hello</h1></body>\n</html>\n```\n\nDone!';
  const blocks = parseMarkdownBlocks(raw);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[1]?.type, 'codeblock');
  if (blocks[1]?.type === 'codeblock') {
    assert.equal(blocks[1].language, 'html');
    assert.ok(blocks[1].code.includes('<h1>Hello</h1>'));
    assert.equal(isPreviewableHtmlCode(blocks[1].language, blocks[1].code), true);
  }
});

test('parseMarkdownBlocks captures unfenced raw HTML and SVG documents cleanly', () => {
  const raw =
    'Sure:\n<!DOCTYPE html>\n<html><body><p>Site</p></body></html>\n<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>\nLet me know!';
  const blocks = parseMarkdownBlocks(raw);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[1]?.type, 'codeblock');
  assert.equal(blocks[2]?.type, 'codeblock');
  if (blocks[2]?.type === 'codeblock') {
    assert.equal(blocks[2].language, 'svg');
    assert.equal(isPreviewableHtmlCode(blocks[2].language, blocks[2].code), true);
  }
});

test('parseMarkdownBlocks extracts standalone and inline safe images while blocking javascript URIs', () => {
  assert.equal(isSafeImageSrc('javascript:alert(1)'), false);
  assert.equal(isSafeImageSrc('data:text/html,<script>1</script>'), false);
  assert.equal(isSafeImageSrc('https://cdn.example.com/pic.png'), true);
  assert.equal(isSafeImageSrc('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='), true);

  const raw =
    'Here is your image: ![Sunset](https://cdn.example.com/sunset.webp)\n\n![Inline Data](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==)\n\n![Bad](javascript:alert(1))';
  const blocks = parseMarkdownBlocks(raw);
  assert.equal(blocks[0]?.type, 'paragraph');
  assert.equal(blocks[1]?.type, 'image');
  assert.equal(blocks[2]?.type, 'image');
  if (blocks[1]?.type === 'image') {
    assert.equal(blocks[1].alt, 'Sunset');
    assert.equal(blocks[1].src, 'https://cdn.example.com/sunset.webp');
  }
  assert.equal(blocks[3]?.type, 'paragraph');
});

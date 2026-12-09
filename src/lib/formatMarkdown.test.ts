import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInlineSegments, parseMarkdownBlocks } from './formatMarkdown';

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

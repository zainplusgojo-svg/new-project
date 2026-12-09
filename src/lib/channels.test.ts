import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAndValidateUrl,
  detectChannelProfile,
  parseUploadedUrlsText,
  createChannelFromUrl,
} from './channels';

test('normalizeAndValidateUrl normalizes domain-only inputs and rejects unsafe schemes', () => {
  const valid = normalizeAndValidateUrl('chatgpt.com');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.url, 'https://chatgpt.com/');
    assert.equal(valid.hostname, 'chatgpt.com');
  }

  const jsScheme = normalizeAndValidateUrl('javascript:alert(1)');
  assert.equal(jsScheme.ok, false);

  const localhost = normalizeAndValidateUrl('http://127.0.0.1:8080/api');
  assert.equal(localhost.ok, false);

  const metadata = normalizeAndValidateUrl('http://169.254.169.254/latest/meta-data');
  assert.equal(metadata.ok, false);
});

test('detectChannelProfile identifies ChatGPT, Claude AI, Meta AI, and custom AI sites as browser-bridge', () => {
  const gpt = detectChannelProfile('https://chatgpt.com/');
  assert.equal(gpt.name, 'ChatGPT');
  assert.equal(gpt.provider, 'chatgpt');
  assert.equal(gpt.mode, 'browser-bridge');

  const claude = detectChannelProfile('https://claude.ai/');
  assert.equal(claude.name, 'Claude AI');
  assert.equal(claude.provider, 'claude');

  const meta = detectChannelProfile('https://www.meta.ai/');
  assert.equal(meta.name, 'Meta AI');
  assert.equal(meta.provider, 'meta');

  const custom = detectChannelProfile('https://hf.co/chat');
  assert.equal(custom.mode, 'browser-bridge');
});

test('parseUploadedUrlsText parses txt, csv, and json formats while deduplicating', () => {
  const txtResult = parseUploadedUrlsText(`
    # My AI websites
    https://chatgpt.com
    claude.ai
    https://chatgpt.com/
    http://localhost:3000
  `);
  assert.equal(txtResult.entries.length, 2);
  assert.equal(txtResult.skipped, 1);

  const csvResult = parseUploadedUrlsText(
    'Meta AI,https://www.meta.ai\nPerplexity,https://www.perplexity.ai',
  );
  assert.equal(csvResult.entries.length, 2);
  assert.equal(csvResult.entries[0]?.name, 'Meta AI');
  assert.equal(csvResult.entries[1]?.name, 'Perplexity');

  const jsonResult = parseUploadedUrlsText(
    JSON.stringify([
      'https://grok.com',
      { name: 'Custom Chat', url: 'https://chat.example.com' },
    ]),
  );
  assert.equal(jsonResult.entries.length, 2);
  assert.equal(jsonResult.entries[1]?.name, 'Custom Chat');
});

test('createChannelFromUrl constructs channel with custom mode override', () => {
  const created = createChannelFromUrl('https://www.meta.ai', 'Meta AI', 'embedded-frame');
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.channel.name, 'Meta AI');
    assert.equal(created.channel.mode, 'embedded-frame');
    assert.equal(created.channel.enabled, true);
  }
});

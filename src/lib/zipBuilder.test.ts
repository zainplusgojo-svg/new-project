import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildStoreZip, isValidZipBytes } from './zipBuilder';
import {
  createExtensionZipBytes,
  EXTENSION_BACKGROUND_JS,
  EXTENSION_BRIDGE_JS,
  EXTENSION_MANIFEST_JSON,
  EXTENSION_README_TXT,
} from './extensionBundle';

test('buildStoreZip creates valid PKZIP archive with STORE entries and EOCD signature', () => {
  const zip = buildStoreZip([
    { name: 'promptbridge-extension/', content: '' },
    { name: 'promptbridge-extension/manifest.json', content: '{"manifest_version":3}' },
  ]);

  assert.equal(isValidZipBytes(zip), true);
  const buf = Buffer.from(zip);
  assert.ok(buf.includes(Buffer.from('promptbridge-extension/manifest.json', 'utf8')));
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);
});

test('client extension bundle stays byte-for-byte identical to /extension files', async () => {
  const extDir = path.resolve(process.cwd(), 'extension');
  const [diskManifest, diskBridge, diskBg, diskReadme] = await Promise.all([
    fs.readFile(path.join(extDir, 'manifest.json'), 'utf8'),
    fs.readFile(path.join(extDir, 'bridge.js'), 'utf8'),
    fs.readFile(path.join(extDir, 'background.js'), 'utf8'),
    fs.readFile(path.join(extDir, 'README.txt'), 'utf8'),
  ]);

  assert.equal(EXTENSION_MANIFEST_JSON, diskManifest);
  assert.equal(EXTENSION_BRIDGE_JS, diskBridge);
  assert.equal(EXTENSION_BACKGROUND_JS, diskBg);
  assert.equal(EXTENSION_README_TXT, diskReadme);

  const parsedManifest = JSON.parse(diskManifest) as {
    content_scripts: Array<{ matches: string[] }>;
  };
  for (const matchPattern of parsedManifest.content_scripts[0].matches) {
    assert.equal(
      matchPattern.includes(':*'),
      false,
      'Chrome MV3 match patterns must not contain port wildcards (e.g. localhost:*)',
    );
  }

  const zipBytes = createExtensionZipBytes();
  assert.equal(isValidZipBytes(zipBytes), true);
  const zipBuf = Buffer.from(zipBytes);
  assert.ok(zipBuf.includes(Buffer.from('manifest.json', 'utf8')));
  assert.equal(
    zipBuf.includes(Buffer.from('promptbridge-extension/manifest.json', 'utf8')),
    false,
    'manifest.json must be at ZIP root so extracting into any folder never double-nests',
  );
});

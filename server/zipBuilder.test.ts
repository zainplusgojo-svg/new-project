import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateIp } from './ssrf.ts';
import { buildZipBuffer } from './zipBuilder.ts';

test('isPrivateIp blocks loopback, private RFC1918, and metadata IPs while allowing public IPs', () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('10.0.0.5'), true);
  assert.equal(isPrivateIp('172.16.4.1'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
});

test('buildZipBuffer produces valid PKZIP archive with local and central directory signatures', () => {
  const zip = buildZipBuffer([
    { name: 'manifest.json', content: '{"name":"Test"}' },
    { name: 'bridge.js', content: 'console.log("ok");' },
  ]);
  assert.equal(zip.subarray(0, 4).toString('hex'), '504b0304');
  assert.ok(zip.includes(Buffer.from('manifest.json', 'utf8')));
  assert.ok(zip.includes(Buffer.from('bridge.js', 'utf8')));
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
});

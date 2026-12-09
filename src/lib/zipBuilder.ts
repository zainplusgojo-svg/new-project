export interface ZipEntryBytes {
  name: string;
  content: Uint8Array | string;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUInt16LE(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeUInt32LE(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value >>> 0, true);
}

/**
 * Pure-TypeScript PKZIP builder using STORE (method 0) for universal
 * compatibility across WinRAR, Windows Explorer, 7-Zip, and macOS Archive Utility,
 * usable directly inside the browser (Blob) as well as Node.js.
 */
export function buildStoreZip(entries: ZipEntryBytes[]): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  // Fixed valid MS-DOS timestamp (2026-01-01 12:00:00)
  const dosTime = (12 << 11) | (0 << 5) | 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanName);
    const isDir = cleanName.endsWith('/');
    const rawBytes = isDir
      ? new Uint8Array(0)
      : typeof entry.content === 'string'
        ? encoder.encode(entry.content)
        : entry.content;
    const crc = crc32Bytes(rawBytes);

    // Local file header (30 bytes + filename)
    const localBuf = new Uint8Array(30);
    const localView = new DataView(localBuf.buffer);
    writeUInt32LE(localView, 0, 0x04034b50); // local header signature
    writeUInt16LE(localView, 4, 20); // version needed to extract (2.0)
    writeUInt16LE(localView, 6, 0x0800); // UTF-8 filename flag
    writeUInt16LE(localView, 8, 0); // compression method: 0 (STORE)
    writeUInt16LE(localView, 10, dosTime);
    writeUInt16LE(localView, 12, dosDate);
    writeUInt32LE(localView, 14, crc);
    writeUInt32LE(localView, 18, rawBytes.length);
    writeUInt32LE(localView, 22, rawBytes.length);
    writeUInt16LE(localView, 26, nameBytes.length);
    writeUInt16LE(localView, 28, 0); // extra field length

    localChunks.push(localBuf, nameBytes, rawBytes);

    // Central directory header (46 bytes + filename)
    const centralBuf = new Uint8Array(46);
    const centralView = new DataView(centralBuf.buffer);
    writeUInt32LE(centralView, 0, 0x02014b50); // central dir signature
    writeUInt16LE(centralView, 4, 20); // version made by (MS-DOS)
    writeUInt16LE(centralView, 6, 20); // version needed
    writeUInt16LE(centralView, 8, 0x0800); // UTF-8 filename flag
    writeUInt16LE(centralView, 10, 0); // STORE
    writeUInt16LE(centralView, 12, dosTime);
    writeUInt16LE(centralView, 14, dosDate);
    writeUInt32LE(centralView, 16, crc);
    writeUInt32LE(centralView, 20, rawBytes.length);
    writeUInt32LE(centralView, 24, rawBytes.length);
    writeUInt16LE(centralView, 28, nameBytes.length);
    writeUInt16LE(centralView, 30, 0); // extra length
    writeUInt16LE(centralView, 32, 0); // comment length
    writeUInt16LE(centralView, 34, 0); // disk start
    writeUInt16LE(centralView, 36, 0); // internal attrs
    writeUInt32LE(centralView, 38, isDir ? 0x10 : 0x20); // DOS attrs (dir/archive)
    writeUInt32LE(centralView, 42, offset); // relative offset of local header

    centralChunks.push(centralBuf, nameBytes);
    offset += localBuf.length + nameBytes.length + rawBytes.length;
  }

  let centralDirSize = 0;
  for (const chunk of centralChunks) {
    centralDirSize += chunk.length;
  }

  // End of central directory record (22 bytes)
  const eocdBuf = new Uint8Array(22);
  const eocdView = new DataView(eocdBuf.buffer);
  writeUInt32LE(eocdView, 0, 0x06054b50);
  writeUInt16LE(eocdView, 4, 0);
  writeUInt16LE(eocdView, 6, 0);
  writeUInt16LE(eocdView, 8, entries.length);
  writeUInt16LE(eocdView, 10, entries.length);
  writeUInt32LE(eocdView, 12, centralDirSize);
  writeUInt32LE(eocdView, 16, offset);
  writeUInt16LE(eocdView, 20, 0);

  const totalLength = offset + centralDirSize + eocdBuf.length;
  const output = new Uint8Array(totalLength);
  let cursor = 0;

  for (const chunk of localChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  for (const chunk of centralChunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  output.set(eocdBuf, cursor);

  return output;
}

export function isValidZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 22 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

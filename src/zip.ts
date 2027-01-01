/** Reading and writing zip archives with no library: the container of .xlsx, .docx, .pptx and .epub files. */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip archive with the files stored uncompressed. Same input, same bytes. */
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  return writeZip(files);
}

/** `packed` is the DEFLATE form of `data`; an entry without it is stored. */
function writeZip(files: { name: string; data: Uint8Array; packed?: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: DataView, at: number, n: number) => v.setUint16(at, n, true);
  const u32 = (v: DataView, at: number, n: number) => v.setUint32(at, n >>> 0, true);
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const body = f.packed ?? f.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, f.packed ? 8 : 0); u16(lv, 10, 0); u16(lv, 12, 0x21);
    u32(lv, 14, crc); u32(lv, 18, body.length); u32(lv, 22, f.data.length); u16(lv, 26, name.length); u16(lv, 28, 0);
    local.set(name, 30);
    const dir = new Uint8Array(46 + name.length);
    const dv = new DataView(dir.buffer);
    u32(dv, 0, 0x02014b50); u16(dv, 4, 20); u16(dv, 6, 20); u16(dv, 8, 0x0800); u16(dv, 10, f.packed ? 8 : 0); u16(dv, 12, 0); u16(dv, 14, 0x21);
    u32(dv, 16, crc); u32(dv, 20, body.length); u32(dv, 24, f.data.length); u16(dv, 28, name.length);
    u32(dv, 42, offset);
    dir.set(name, 46);
    parts.push(local, body);
    central.push(dir);
    offset += local.length + body.length;
  }
  const size = central.reduce((n, d) => n + d.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 8, files.length); u16(ev, 10, files.length); u32(ev, 12, size); u32(ev, 16, offset);
  const out = new Uint8Array(offset + size + 22);
  let at = 0;
  for (const p of [...parts, ...central, end]) { out.set(p, at); at += p.length; }
  return out;
}

/** Raw DEFLATE with the browser's own compressor, or null where it has none (Node 18, old browsers). */
async function deflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    return await pump(new CompressionStream('deflate-raw'), data, Infinity);
  } catch {
    return null;
  }
}

export interface ZipFile { name: string; data: Uint8Array; /** Keep this entry uncompressed (the `mimetype` of an EPUB must be). */ store?: boolean }

/** A zip archive, compressed where that makes an entry smaller and the browser can do it. */
export async function zipDeflate(files: ZipFile[]): Promise<Uint8Array> {
  const packed = await Promise.all(files.map(async (f) => {
    const small = f.store ? null : await deflateRaw(f.data);
    return small && small.length < f.data.length ? { ...f, packed: small } : f;
  }));
  return writeZip(packed);
}

/** An entry whose compressed data cannot be unpacked. Engines throw different errors for it, so they are turned into this one. */
export class DamagedZipError extends Error {
  constructor() { super('The file is damaged.'); this.name = 'DamagedZipError'; }
}

/** Run bytes through a (de)compression stream, giving up as soon as the result is larger than `limit`. */
async function pump(stream: CompressionStream | DecompressionStream, data: Uint8Array, limit: number): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  writer.write(data as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new DamagedZipError(); });
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new Error('The file is too large to open.'); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

const MAX_UNZIPPED = 64 * 1024 * 1024;

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream('deflate-raw');
  } catch { // no DecompressionStream at all, or one that does not know this format (Chrome 80 to 102, Node 18)
    throw new Error('This browser cannot unpack compressed files.');
  }
  return pump(stream, data, limit);
}

/** Reads the entries of a zip archive. Entries are unpacked on demand, and each one is size-checked. */
export interface ZipLimits { maxTotal: number; maxEntries: number; maxRatio: number; message: string }
export function openZip(bytes: Uint8Array, strict?: ZipLimits): { names: string[]; read(name: string): Promise<string | null>; readBytes(name: string): Promise<Uint8Array | null>; size(name: string): number | null } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('This is not a spreadsheet file.');
  const count = v.getUint16(end + 10, true);
  if (strict && count > strict.maxEntries) throw new Error(strict.message);
  let at = v.getUint32(end + 16, true);
  const entries = new Map<string, { method: number; csize: number; usize: number; offset: number }>();
  let total = 0;
  for (let i = 0; i < count && at + 46 <= bytes.length; i++) {
    if (v.getUint32(at, true) !== 0x02014b50) break;
    const method = v.getUint16(at + 10, true), csize = v.getUint32(at + 20, true), usize = v.getUint32(at + 24, true);
    const nl = v.getUint16(at + 28, true), el = v.getUint16(at + 30, true), cl = v.getUint16(at + 32, true), offset = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nl));
    total += usize;
    if (strict) {
      if (/(^|[\\/])\.\.([\\/]|$)|^[\\/]/.test(name) || name.includes('\0')) throw new Error(strict.message);
      if (total > strict.maxTotal || (usize > 1024 * 1024 && usize > Math.max(1, csize) * strict.maxRatio)) throw new Error(strict.message);
    }
    if (usize > MAX_UNZIPPED && !strict) throw new Error('The file is too large to open.');
    if (total > MAX_UNZIPPED * 2 && !strict) throw new Error('The file is too large to open.');
    entries.set(name, { method, csize, usize, offset });
    at += 46 + nl + el + cl;
  }
  return {
    names: [...entries.keys()],
    size: (name) => entries.get(name)?.usize ?? null,
    async read(name) {
      const d = await this.readBytes(name);
      return d ? new TextDecoder().decode(d) : null;
    },
    async readBytes(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.offset + 30 > bytes.length || v.getUint32(e.offset, true) !== 0x04034b50) throw new Error('This is not a valid zip file.');
      const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
      const raw = bytes.subarray(start, start + e.csize);
      const data = e.method === 0 ? raw : e.method === 8 ? await inflateRaw(raw, Math.min(strict ? strict.maxTotal : MAX_UNZIPPED, e.usize + 1024)) : null;
      if (!data) throw new Error('This file uses a compression method that is not supported.');
      return data;
    },
  };
}

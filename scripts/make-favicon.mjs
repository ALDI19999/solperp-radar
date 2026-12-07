// Generate public/favicon.ico (32x32, PNG embedded in ICO) — Node builtins only.
import zlib from 'node:zlib';
import fs from 'node:fs';

const W = 32, H = 32;
// Dark navy bg #0b1220, green radar: ring + sweep dot + center dot.
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter none
  for (let x = 0; x < W; x++) {
    const o = y * (1 + W * 4) + 1 + x * 4;
    const dx = x - 15.5, dy = y - 15.5, d = Math.sqrt(dx * dx + dy * dy);
    let r = 0x0b, g = 0x12, b = 0x20, a = 255; // bg
    if (d < 13.5 && d > 11.5) { r = 0x22; g = 0xc5; b = 0x5e; } // ring
    if (d < 9.5 && d > 7.5) { r = 0x16; g = 0x65; b = 0x2d; } // inner ring (dimmer)
    if (d <= 3.5) { r = 0x4a; g = 0xe8; b = 0x7a; } // center dot (bright green)
    // sweep dot at 45deg on the ring
    const sx = 15.5 + 12.5 * Math.SQRT1_2, sy = 15.5 - 12.5 * Math.SQRT1_2;
    if (Math.hypot(x - sx, y - sy) <= 2.2) { r = 0x86; g = 0xef; b = 0xac; }
    raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
  }
}
// CRC32
const table = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  table[n] = c;
}
const crc = (buf) => {
  let c = 0xffffffff;
  for (const byte of buf) c = table[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, crcBuf]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
// ICO wrapper
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
const entry = Buffer.alloc(16);
entry[0] = 32; entry[1] = 32; entry[2] = 0; entry[3] = 0;
entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(png.length, 8); entry.writeUInt32LE(22, 12);
const ico = Buffer.concat([header, entry, png]);
fs.mkdirSync(new URL('../public', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../public/favicon.ico', import.meta.url), ico);
console.log('favicon.ico bytes:', ico.length, '| png bytes:', png.length);

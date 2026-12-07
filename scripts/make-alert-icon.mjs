// Generate public/alert-icon.png — a 512x512 radar brand mark, pure Node
// builtins only (no image tools, no fonts). Dark background, concentric
// radar rings, a sweep wedge, a bright blip. Run: node scripts/make-alert-icon.mjs
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const SIZE = 512;
const CX = SIZE / 2;
const CY = SIZE / 2;

// ---- CRC32 (PNG chunk checksums) ----
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

// ---- Pixels: RGBA, dark navy bg, green radar rings + sweep + blip ----
const px = Buffer.alloc(SIZE * SIZE * 4);
function set(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  // simple alpha blend over existing pixel
  const oa = a / 255;
  px[i] = Math.round(r * oa + px[i] * (1 - oa));
  px[i + 1] = Math.round(g * oa + px[i + 1] * (1 - oa));
  px[i + 2] = Math.round(b * oa + px[i + 2] * (1 - oa));
  px[i + 3] = 255;
}
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    set(x, y, 10, 15, 30);
  }
}
const RINGS = [64, 128, 192, 240];
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dx = x - CX;
    const dy = y - CY;
    const d = Math.sqrt(dx * dx + dy * dy);
    const ang = Math.atan2(dy, dx); // -PI..PI
    // rings
    for (const r of RINGS) {
      if (Math.abs(d - r) < 1.6) set(x, y, 74, 222, 128, 200);
    }
    // crosshair
    if ((Math.abs(dx) < 1.5 && d < 244) || (Math.abs(dy) < 1.5 && d < 244)) {
      set(x, y, 74, 222, 128, 90);
    }
    // sweep wedge: trailing glow behind angle -0.6 rad
    let rel = -0.6 - ang;
    while (rel < 0) rel += Math.PI * 2;
    if (d < 240 && rel < 1.1) {
      const glow = Math.round(120 * (1 - rel / 1.1));
      set(x, y, 74, 222, 128, glow);
    }
    // sweep leading edge
    if (d < 240 && Math.abs(ang - -0.6) < 0.02) set(x, y, 134, 239, 172, 255);
  }
}
// blip: bright dot at 200px, angle -0.6, with halo
const bx = Math.round(CX + 200 * Math.cos(-0.6));
const by = Math.round(CY + 200 * Math.sin(-0.6));
for (let y = by - 14; y <= by + 14; y++) {
  for (let x = bx - 14; x <= bx + 14; x++) {
    const d = Math.sqrt((x - bx) ** 2 + (y - by) ** 2);
    if (d <= 14) set(x, y, 74, 222, 128, Math.round(220 * (1 - d / 16)));
  }
}
for (let y = by - 5; y <= by + 5; y++) {
  for (let x = bx - 5; x <= bx + 5; x++) {
    if (Math.sqrt((x - bx) ** 2 + (y - by) ** 2) <= 5) set(x, y, 220, 252, 231, 255);
  }
}

// ---- PNG encode: 8-bit RGBA, filter 0 per row ----
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  raw[y * (1 + SIZE * 4)] = 0;
  px.copy(raw, y * (1 + SIZE * 4) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "alert-icon.png");
writeFileSync(out, png);
console.log("wrote", out, png.length, "bytes");

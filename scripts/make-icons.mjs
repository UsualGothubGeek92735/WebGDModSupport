/**
 * Generates the extension icons (a violet diamond on a dark rounded square)
 * without any dependencies: shapes are rasterized at 4x and box-downsampled,
 * then encoded as PNG using node:zlib.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'extension', 'icons');
const SUPERSAMPLE = 4;
const SIZES = [16, 32, 48, 128];

const BG = { r: 20, g: 10, b: 36 };
const BORDER = { r: 124, g: 58, b: 237 };
const DIAMOND_A = { r: 216, g: 180, b: 254 };
const DIAMOND_B = { r: 124, g: 58, b: 237 };
const DOT = { r: 245, g: 237, b: 255 };

// ---------- PNG encoding ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Rasterizing ----------

function insideRoundRect(x, y, size, radius, inset = 0) {
  const min = inset;
  const max = size - inset;
  if (x < min || x > max || y < min || y > max) return false;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius;
}

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const mix = (a, b, t) => a + (b - a) * t;
const mixColor = (a, b, t) => ({
  r: mix(a.r, b.r, t),
  g: mix(a.g, b.g, t),
  b: mix(a.b, b.b, t),
});

function renderIcon(size) {
  const hi = size * SUPERSAMPLE;
  const pixels = new Float32Array(hi * hi * 4); // straight RGBA

  const radius = hi * 0.22;
  const border = Math.max(1, hi * 0.028);
  const center = hi / 2;
  const diamondHalf = hi * 0.3;
  const holeHalf = hi * 0.13;
  const dotRadius = hi * 0.045;

  for (let y = 0; y < hi; y += 1) {
    for (let x = 0; x < hi; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      let color = null;
      let alpha = 0;

      if (insideRoundRect(px, py, hi, radius)) {
        color = insideRoundRect(px, py, hi, radius - border, border) ? BG : BORDER;
        alpha = 1;
      }

      const diamond = Math.abs(px - center) / diamondHalf + Math.abs(py - center) / diamondHalf;
      if (diamond <= 1) {
        const t = clamp01((px - center + (py - center)) / (2 * diamondHalf) + 0.5);
        color = mixColor(DIAMOND_A, DIAMOND_B, t);
        alpha = 1;
        const hole = Math.abs(px - center) / holeHalf + Math.abs(py - center) / holeHalf;
        if (hole <= 1) {
          color = BG;
          if ((px - center) ** 2 + (py - center) ** 2 <= dotRadius * dotRadius) color = DOT;
        }
      }

      if (alpha > 0) {
        const offset = (y * hi + x) * 4;
        pixels[offset] = color.r;
        pixels[offset + 1] = color.g;
        pixels[offset + 2] = color.b;
        pixels[offset + 3] = alpha;
      }
    }
  }

  // Box-filter down to the target size (premultiplied, so edges stay clean).
  const out = Buffer.alloc(size * size * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
        for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
          const offset = ((y * SUPERSAMPLE + sy) * hi + (x * SUPERSAMPLE + sx)) * 4;
          const alpha = pixels[offset + 3];
          r += pixels[offset] * alpha;
          g += pixels[offset + 1] * alpha;
          b += pixels[offset + 2] * alpha;
          a += alpha;
        }
      }
      const outOffset = (y * size + x) * 4;
      if (a > 0) {
        out[outOffset] = Math.round(r / a);
        out[outOffset + 1] = Math.round(g / a);
        out[outOffset + 2] = Math.round(b / a);
      }
      out[outOffset + 3] = Math.round((a / samples) * 255);
    }
  }

  return encodePng(size, size, out);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const file = path.join(OUT_DIR, `icon${size}.png`);
  writeFileSync(file, renderIcon(size));
  console.log(`wrote ${path.relative(ROOT, file)}`);
}

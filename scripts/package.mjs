/**
 * Packages the extension into installable zips under dist/:
 *   - webgdmodsupport-v<version>-chrome.zip  (Chrome / Edge / Brave)
 *   - webgdmodsupport-v<version>-firefox.zip (Firefox, with gecko settings)
 *
 * Uses a tiny built-in zip writer so the repo stays dependency-free.
 */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTENSION_DIR = path.join(ROOT, 'extension');
const DIST_DIR = path.join(ROOT, 'dist');

// ---------- Minimal zip writer ----------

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

// Fixed DOS timestamp (2026-01-01) keeps builds byte-for-byte reproducible.
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const DOS_TIME = 0;

function collectFiles(dir, base = dir) {
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) files.push(...collectFiles(full, base));
    else files.push({ name: path.relative(base, full).split(path.sep).join('/'), data: readFileSync(full) });
  }
  return files;
}

function zipDirectory(dir) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of collectFiles(dir)) {
    const name = Buffer.from(file.name, 'utf8');
    const compressed = deflateRawSync(file.data, { level: 9 });
    const crc = crc32(file.data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 file names
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory header
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central directory
  end.writeUInt16LE(centralParts.length / 2, 8);
  end.writeUInt16LE(centralParts.length / 2, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

// ---------- Packaging ----------

const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });

const chromeZip = path.join(DIST_DIR, `webgdmodsupport-v${version}-chrome.zip`);
writeFileSync(chromeZip, zipDirectory(EXTENSION_DIR));
console.log(`wrote ${path.relative(ROOT, chromeZip)}`);

// Firefox build: same files, plus the gecko settings Firefox needs.
const firefoxStage = path.join(DIST_DIR, 'firefox-stage');
cpSync(EXTENSION_DIR, firefoxStage, { recursive: true });
const manifestPath = path.join(firefoxStage, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.browser_specific_settings = {
  gecko: {
    id: 'webgdmodsupport@example.invalid',
    strict_min_version: '121.0',
  },
};
// Firefox MV3 has no service workers; the same bridge runs as an event page.
manifest.background = { scripts: ['background/github-bridge.js'] };
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const firefoxZip = path.join(DIST_DIR, `webgdmodsupport-v${version}-firefox.zip`);
writeFileSync(firefoxZip, zipDirectory(firefoxStage));
rmSync(firefoxStage, { recursive: true, force: true });
console.log(`wrote ${path.relative(ROOT, firefoxZip)}`);

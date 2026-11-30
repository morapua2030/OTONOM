import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import { requireProductByModel } from '../src/lib/products.ts';

/**
 * R8 (owner 2026-11-30): the 4R and 6R photos were swapped. They now live under new -v2 names so no image cache can
 * serve the old pictures: the 4R shows the wide board (terminals down one long side), the 6R the slim board.
 */
const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicFile = (src: string) => path.join(webRoot, 'public', src.replace(/^\//, ''));

// The bytes were copied (not re-encoded) from the previous files, so their digests are pinned.
const EXPECTED = {
  '4r': { src: '/products/otonom-4r-v2.png', sha256: 'a11c28959661923b7c7206c09d18e1104d8182a7d0e4bf29f6300cdb03a8a4b5' },
  '6r': { src: '/products/otonom-6r-v2.png', sha256: '5a3cfa45017b951907b4618d15a1ec605e3cbd3276bd537a725feb281ded15bb' },
} as const;
// Built from parts so this file does not match its own search below.
const RETIRED = ['4r', '6r'].map((model) => ['otonom', `${model}.png`].join('-'));

type Png = { width: number; height: number; rgba: Buffer };

function pngSize(bytes: Buffer) {
  assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG', 'PNG signature');
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR', 'IHDR is the first chunk');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Minimal decoder for the product photos' format: 8-bit RGBA, not interlaced. */
function decodePng(bytes: Buffer): Png {
  const { width, height } = pngSize(bytes);
  assert.deepEqual([bytes[24], bytes[25], bytes[28]], [8, 6, 0], 'expected 8-bit RGBA, not interlaced');
  const idat: Buffer[] = [];
  for (let offset = 8; offset < bytes.length; ) {
    const length = bytes.readUInt32BE(offset);
    if (bytes.toString('ascii', offset + 4, offset + 8) === 'IDAT') idat.push(bytes.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= bpp ? rgba[y * stride + x - bpp] : 0;
      const up = y > 0 ? rgba[(y - 1) * stride + x] : 0;
      const upLeft = x >= bpp && y > 0 ? rgba[(y - 1) * stride + x - bpp] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      rgba[y * stride + x] = (line[x] + predictor) & 255;
    }
  }
  return { width, height, rgba };
}

/** Width/height of the opaque product on the transparent canvas (the canvas itself is square for every model). */
function boardAspect({ width, height, rgba }: Png) {
  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < 128) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  assert.ok(maxX >= minX && maxY >= minY, 'photo has opaque pixels');
  return (maxX - minX + 1) / (maxY - minY + 1);
}

function textFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name.startsWith('.') ? [] : textFiles(full);
    return /\.(ts|tsx|mts|js|mjs|json|css|md)$/.test(entry.name) ? [full] : [];
  });
}

test('the 4R and 6R registry entries use the new -v2 photo files', () => {
  for (const model of ['4r', '6r'] as const) {
    assert.equal(requireProductByModel(model).image, EXPECTED[model].src);
    assert.ok(existsSync(publicFile(EXPECTED[model].src)), `missing ${EXPECTED[model].src}`);
  }
  assert.equal(requireProductByModel('16r').image, '/products/otonom-16r.png');
});

test('the -v2 files are byte copies of the swapped photos', () => {
  for (const model of ['4r', '6r'] as const) {
    const digest = createHash('sha256').update(readFileSync(publicFile(EXPECTED[model].src))).digest('hex');
    assert.equal(digest, EXPECTED[model].sha256, `${EXPECTED[model].src} bytes`);
  }
});

test('the 4R photo shows the wide board and the 6R photo the slim board', () => {
  const r4 = decodePng(readFileSync(publicFile(EXPECTED['4r'].src)));
  const r6 = decodePng(readFileSync(publicFile(EXPECTED['6r'].src)));
  // Components render every product photo with width={1254} height={1254}; the canvas must keep matching that.
  for (const png of [r4, r6]) assert.deepEqual([png.width, png.height], [1254, 1254]);
  const wide = boardAspect(r4);
  const slim = boardAspect(r6);
  assert.ok(wide > slim + 0.15, `4R board aspect ${wide.toFixed(3)} must be wider than 6R ${slim.toFixed(3)}`);
  assert.ok(wide > 0.6 && slim < 0.55, `unexpected board aspects 4R=${wide.toFixed(3)} 6R=${slim.toFixed(3)}`);
});

test('the retired 4R/6R file names are gone and referenced nowhere', () => {
  for (const name of RETIRED) assert.equal(existsSync(path.join(webRoot, 'public', 'products', name)), false, `${name} still on disk`);
  const offenders = [path.join(webRoot, 'src'), path.join(webRoot, 'test'), path.join(webRoot, 'scripts')]
    .filter((dir) => existsSync(dir))
    .flatMap(textFiles)
    .filter((file) => {
      const text = readFileSync(file, 'utf8');
      return RETIRED.some((name) => text.includes(`/products/${name}`));
    })
    .map((file) => path.relative(webRoot, file));
  assert.deepEqual(offenders, []);
});

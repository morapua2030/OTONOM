/**
 * R9 link previews: one 1200x630 share image per controller (the product photo on white, with the product name),
 * written to public/products/share/. Run from app/web after a product photo or name changes:
 *   node --import tsx scripts/product-share-images.ts
 * No network: the photos and the official OTONOM logo (primary_light.png, unmodified, on a light surface) are read
 * from public/ and embedded as data URLs; the text uses the renderer's built-in Latin font (the name is Latin only).
 * Static files instead of a per-request opengraph-image route: no runtime rendering, no file tracing of public/ into
 * the serverless bundle, and the result is reviewable in the repository.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { ImageResponse } from 'next/og';
import { PRODUCTS } from '../src/lib/products.ts';
import { productShareImage, SHARE_IMAGE_SIZE } from '../src/lib/seo.ts';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const dataUrl = (publicPath: string) => `data:image/png;base64,${readFileSync(path.join(PUBLIC, publicPath)).toString('base64')}`;
const NAVY = '#0F2238';
// official logo asset, aspect ratio 2048:542 kept
const LOGO_W = 300;
const LOGO_H = Math.round((LOGO_W * 542) / 2048);

async function main() {
  const logo = dataUrl('/brand/otonom/assets/png/primary_light.png');
  for (const product of PRODUCTS) {
    const name = product.name.replace(/^OTONOM\s+/, '');
    const image = new ImageResponse(
      h('div', { style: { width: '100%', height: '100%', display: 'flex', alignItems: 'center', background: '#FFFFFF', padding: '0 72px', gap: 48 } },
        h('img', { src: dataUrl(product.image), width: 520, height: 520, style: { objectFit: 'contain' } }),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 28, flex: 1 } },
          h('img', { src: logo, width: LOGO_W, height: LOGO_H }),
          h('div', { style: { display: 'flex', fontSize: 60, fontWeight: 700, lineHeight: 1.1, color: NAVY } }, name),
        ),
      ),
      { ...SHARE_IMAGE_SIZE },
    );
    const out = path.join(PUBLIC, productShareImage(product.model));
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(await image.arrayBuffer()));
    console.log(`${productShareImage(product.model)} written`);
  }
}

await main();

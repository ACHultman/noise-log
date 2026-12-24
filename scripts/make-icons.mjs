// Renders the PNG icons from public/icons/icon.svg with Playwright's Chromium.
// Run by hand when the icon changes: node scripts/make-icons.mjs
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
const out = (name) => new URL(`../public/icons/${name}`, import.meta.url).pathname;
const browser = await chromium.launch();
async function render(name, size, { pad = 0, square = false } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = size - 2 * pad;
  const art = square ? svg.replace('rx="96"', 'rx="0"') : svg;
  await page.setContent(
    `<body style="margin:0;background:${square ? '#0f1217' : 'transparent'};display:grid;place-items:center;width:${size}px;height:${size}px"><div style="width:${inner}px;height:${inner}px">${art}</div></body>`,
  );
  await page.screenshot({ path: out(name), omitBackground: !square });
  await page.close();
}
await render('icon-192.png', 192);
await render('icon-512.png', 512);
await render('icon-maskable-512.png', 512, { pad: 52, square: true });
await render('apple-touch-icon.png', 180, { square: true });
await browser.close();

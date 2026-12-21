// Makes the images in docs/ from the real page, with API answers replayed from the recorded fixtures.
// Run inside the Playwright image after `node scripts/build-site.mjs` and with `node scripts/serve.mjs` running.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const base = process.env.BASE || 'http://localhost:4173/';
const load = (name) => JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url), 'utf8')).calls;
const calls = [...load('collect-claniel-token.json'), ...load('check-postsafe-3.json')];
const avatar = readFileSync(new URL('../site/favicon.svg', import.meta.url), 'utf8');

async function mock(page) {
  await page.route(/^https:\/\/api\.github\.com\//, (route) => {
    const req = route.request();
    const body = req.postData();
    const hit = calls.find((c) => c.method === req.method() && c.url === req.url() && (!body || JSON.stringify(c.request) === body));
    if (!hit) return route.fulfill({ status: 404, body: '{}', headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: hit.status, contentType: 'application/json', body: JSON.stringify(hit.body), headers: { ...hit.headers, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Resource' } });
  });
  await page.route(/^https:\/\/avatars\.githubusercontent\.com\//, (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: avatar }));
}

const browser = await chromium.launch();
for (const scheme of ['light']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, colorScheme: scheme });
  await mock(page);
  await page.goto(`${base}?user=Claniel`);
  await page.waitForSelector('.case > li');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `docs/screenshot-progress-${scheme}.png`, fullPage: false, clip: { x: 0, y: 0, width: 1280, height: 1250 } }).catch(async () => page.screenshot({ path: `docs/screenshot-progress-${scheme}.png`, fullPage: true }));
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  await mock(page);
  await page.goto(`${base}?check=${encodeURIComponent('https://github.com/Claniel/PostSafe/pull/3')}&as=Claniel`);
  await page.waitForSelector('.verdict');
  await page.evaluate(() => document.fonts.ready);
  const box = await page.locator('#checker').boundingBox();
  await page.screenshot({ path: 'docs/screenshot-checker.png', clip: { x: 0, y: box.y - 20, width: 1280, height: Math.min(1400, box.height + 40) } });
  await page.close();
}
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const html = readFileSync(new URL('./social-preview.html', import.meta.url), 'utf8');
  await page.route(`${base}social-preview-template.html`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await page.goto(`${base}social-preview-template.html`);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'docs/social-preview.png' });
  await page.close();
}
await browser.close();
console.log('Screenshots written to docs/');

// The web page with every GitHub API call answered from recorded fixtures.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

const load = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8')).calls;
const calls = [...load('collect-claniel-anonymous.json'), ...load('check-postsafe-3.json')];

async function mockGitHub(page, seen = []) {
  await page.route(/^https:\/\/api\.github\.com\//, async (route) => {
    const req = route.request();
    seen.push({ url: req.url(), auth: req.headers().authorization || null });
    const hit = calls.find((c) => c.method === req.method() && c.url === req.url());
    if (!hit) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'Not Found' }), headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: hit.status, contentType: 'application/json', body: JSON.stringify(hit.body), headers: { ...hit.headers, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Resource' } });
  });
  // Nothing else may leave the page.
  await page.route(/^https?:\/\/(?!localhost|api\.github\.com|avatars\.githubusercontent\.com)/, (route) => {
    seen.push({ url: route.request().url(), blocked: true });
    return route.abort();
  });
  await page.route(/^https:\/\/avatars\.githubusercontent\.com\//, (route) => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#888"/></svg>' }));
}

test('shows estimated progress for every achievement', async ({ page }) => {
  await mockGitHub(page);
  await page.goto('/');
  await expect(page).toHaveTitle(/GitHub Achievements Tracker/);
  await page.getByLabel('GitHub username').fill('@Claniel');
  await page.getByRole('button', { name: 'Show progress' }).click();
  const rows = page.locator('.case > li');
  await expect(rows).toHaveCount(7);
  await expect(page.locator('.who h2')).toHaveText('@Claniel');
  await expect(page.locator('.who .total')).toContainText('5 of 19');
  await expect(page.locator('[data-slug="pull-shark"] .count')).toHaveText('46 / 128');
  await expect(page.locator('[data-slug="pull-shark"] .step')).toContainText('82 more merged pull requests to x3 Silver');
  await expect(page.locator('[data-slug="starstruck"] .step a')).toHaveText('Claniel/chibi-desktop-assistant');
  await expect(page.locator('[data-slug="galaxy-brain"] .count')).toHaveText('Needs a token');
  await expect(page.locator('.estimate')).toContainText('estimated from public counts');
  await expect(page).toHaveURL(/\?user=Claniel$/);
});

test('explains why a pull request does not count for Pair Extraordinaire', async ({ page }) => {
  await mockGitHub(page);
  await page.goto('/#checker');
  await page.getByLabel('Link').fill('https://github.com/Claniel/PostSafe/pull/3');
  await page.getByLabel(/Whose badge/).fill('Claniel');
  await page.getByRole('button', { name: 'Check this link' }).click();
  const pair = page.locator('.verdict[data-slug="pair-extraordinaire"]');
  await expect(pair).toHaveAttribute('data-verdict', 'fail');
  await expect(pair.locator('[data-check="role"]')).toContainText('two different people');
  await expect(page.locator('.verdict[data-slug="yolo"]')).toHaveAttribute('data-verdict', 'pass');
  await expect(page.locator('.verdict[data-slug="quickdraw"]')).toHaveAttribute('data-verdict', 'pass');
  await expect(page.locator('.check-result .meta').first()).toContainText('squash and merge');
});

test('a shared link runs the check on load', async ({ page }) => {
  await mockGitHub(page);
  await page.goto('/?check=https%3A%2F%2Fgithub.com%2FClaniel%2FPostSafe%2Fpull%2F3&as=Claniel');
  await expect(page.locator('.verdict')).toHaveCount(4);
});

test('the token goes only to api.github.com and is not saved unless asked', async ({ page }) => {
  const seen = [];
  await mockGitHub(page, seen);
  await page.goto('/');
  await page.locator('#token-box summary').click();
  await page.getByLabel('Token', { exact: true }).fill('github_pat_test_value');
  await page.getByLabel('GitHub username').fill('Claniel');
  await page.getByRole('button', { name: 'Show progress' }).click();
  await expect(page.locator('.case > li')).toHaveCount(7);
  const withAuth = seen.filter((s) => s.auth);
  expect(withAuth.length).toBeGreaterThan(0);
  for (const s of withAuth) expect(s.url.startsWith('https://api.github.com/')).toBe(true);
  expect(seen.filter((s) => s.blocked)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('gat-token'))).toBeNull();
  await page.getByLabel('Remember on this device').check();
  expect(await page.evaluate(() => localStorage.getItem('gat-token'))).toBe('github_pat_test_value');
  await page.getByRole('button', { name: 'Forget token' }).click();
  expect(await page.evaluate(() => localStorage.getItem('gat-token'))).toBeNull();
});

test('bad input gets a clear message', async ({ page }) => {
  await mockGitHub(page);
  await page.goto('/');
  await page.getByLabel('GitHub username').fill('not a name!');
  await page.getByRole('button', { name: 'Show progress' }).click();
  await expect(page.locator('#result .error')).toContainText('not a valid GitHub username');
  await page.getByLabel('Link').fill('https://gitlab.com/a/b/pull/1');
  await page.getByRole('button', { name: 'Check this link' }).click();
  await expect(page.locator('#check-result .error')).toContainText('Paste a link');
});

test('nothing overflows sideways and the FAQ opens', async ({ page }) => {
  await mockGitHub(page);
  await page.goto('/?user=Claniel');
  await expect(page.locator('.case > li')).toHaveCount(7);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const q = page.locator('.faq summary', { hasText: 'Why is Pair Extraordinaire not showing?' });
  await q.click();
  await expect(page.locator('.faq details[open]')).toContainText('Co-authored-by');
});

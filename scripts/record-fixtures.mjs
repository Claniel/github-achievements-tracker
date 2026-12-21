// Records real GitHub API answers into tests/fixtures so the unit tests can replay them offline.
// Usage: GITHUB_TOKEN=... node scripts/record-fixtures.mjs
// Names of accounts that are not part of the scenario are replaced, so fixtures hold no third party data.

import { writeFileSync, mkdirSync } from 'node:fs';
import { createClient } from '../src/github.mjs';
import { collectStats } from '../src/collect.mjs';
import { checkUrl } from '../src/checks.mjs';

const OUT = new URL('../tests/fixtures/', import.meta.url);
mkdirSync(OUT, { recursive: true });
const KEEP = new Set(['url', 'html_url', 'avatar_url', 'repository_url']);

function trim(value) {
  if (Array.isArray(value)) return value.map(trim);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'blog' || k === 'bio' || k === 'company' || k === 'location' || k === 'twitter_username' || k === 'homepage' || k === 'description' || k === '_links' || k === 'body' || k === 'patch' || k === 'files' || k === 'reactions' || k === 'text_matches') continue;
      if (k.endsWith('_url') && !KEEP.has(k)) continue;
      out[k] = trim(v);
    }
    return out;
  }
  return value;
}

const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && k in o).map((k) => [k, o[k]]));

/** Keeps only the fields the code reads, so fixtures stay small and hold nothing extra. */
function slim(url, body) {
  if (url.includes('/search/issues') && body.items) {
    return { ...body, items: body.items.map((i) => ({ ...pick(i, ['url', 'html_url', 'number', 'title', 'state', 'created_at', 'closed_at', 'pull_request']), user: pick(i.user, ['login', 'id']) })) };
  }
  if (url.includes('/search/commits') && body.items) {
    return { ...body, items: body.items.filter((i) => !i.repository.private).map((i) => ({ sha: i.sha, html_url: i.html_url, commit: { message: i.commit.message, author: i.commit.author }, author: i.author ? pick(i.author, ['login', 'id']) : null, repository: pick(i.repository, ['full_name', 'fork', 'private', 'html_url']) })) };
  }
  if (/\/users\/[^/]+\/repos/.test(url) && Array.isArray(body)) {
    return body.filter((r) => !r.private).map((r) => pick(r, ['full_name', 'name', 'html_url', 'fork', 'private', 'stargazers_count']));
  }
  return body;
}

function recorder() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const res = await fetch(url, init);
    const text = await res.text();
    const headers = {};
    for (const h of ['x-ratelimit-resource', 'x-ratelimit-remaining', 'x-ratelimit-limit', 'x-ratelimit-reset', 'link', 'content-type']) {
      const v = res.headers.get(h);
      if (v != null) headers[h] = v;
    }
    let body;
    try {
      body = slim(url, trim(JSON.parse(text)));
    } catch {
      body = text;
    }
    calls.push({ method: init.method || 'GET', url, request: init.body ? JSON.parse(init.body) : undefined, status: res.status, headers, body });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: res.status, headers });
  };
  return { calls, fetchImpl };
}

function save(name, calls, result, replace = {}) {
  let json = JSON.stringify({ recordedAt: new Date().toISOString().slice(0, 10), calls, result }, null, 1);
  for (const [from, to] of Object.entries(replace)) json = json.split(from).join(to);
  writeFileSync(new URL(name, OUT), `${json}\n`);
  console.log(`${name}: ${calls.length} calls`);
}

const token = process.env.GITHUB_TOKEN || '';
const anon = (process.env.ANON || '').split(',').filter(Boolean).map((pair) => pair.split('='));
const replace = Object.fromEntries(anon);

{
  const r = recorder();
  const client = createClient({ fetchImpl: r.fetchImpl });
  const stats = await collectStats(client, 'Claniel', { maxPrLookups: 12, now: new Date('2026-12-21T12:00:00Z') });
  save('collect-claniel-anonymous.json', r.calls, stats, replace);
}
if (token) {
  const r = recorder();
  const client = createClient({ token, fetchImpl: r.fetchImpl });
  const stats = await collectStats(client, 'Claniel', { maxPrLookups: 12, now: new Date('2026-12-21T12:00:00Z') });
  save('collect-claniel-token.json', r.calls, stats, replace);
}
{
  const r = recorder();
  const client = createClient({ fetchImpl: r.fetchImpl });
  const result = await checkUrl(client, 'https://github.com/Claniel/PostSafe/pull/3', { login: 'Claniel', now: new Date('2026-12-21T12:00:00Z') });
  save('check-postsafe-3.json', r.calls, result, replace);
}

// Pure helpers: parsing and rules. No network, no Node APIs, so the browser page,
// the CLI and the Action all share exactly the same logic.

import { ACHIEVEMENTS, TOTAL_TIERS } from './achievements.mjs';

/** How many tiers a count reaches, 0 when it reaches none. */
export function tierFor(count, tiers) {
  if (count == null || Number.isNaN(count)) return 0;
  let tier = 0;
  for (const need of tiers) if (count >= need) tier += 1;
  return tier;
}

const TIER_BY_WORD = { default: 1, bronze: 2, silver: 3, gold: 4 };

/**
 * Reads earned achievements from a GitHub profile page (any tab).
 * Returns { found, earned: { slug: tier } }. `found` is false when the page has no achievements block at all,
 * which happens when someone has none, hid them, or GitHub changed the page.
 */
export function parseProfileAchievements(html) {
  const earned = {};
  const bump = (slug, tier) => {
    if (!slug) return;
    earned[slug] = Math.max(earned[slug] || 0, tier || 1);
  };
  const tierIn = (chunk) => {
    const label = /achievement-tier-label--(bronze|silver|gold)/.exec(chunk);
    if (label) return TIER_BY_WORD[label[1]];
    const x = /achievement-tier-label[^>]*>\s*x(\d)\s*</.exec(chunk);
    if (x) return Number(x[1]);
    const img = /\/assets\/[a-z0-9-]+?-(default|bronze|silver|gold)-[0-9a-f]+\.png/.exec(chunk);
    if (img) return TIER_BY_WORD[img[1]];
    return 1;
  };

  // The Achievements tab: one <details data-achievement-slug="..."> card per badge.
  const cards = [...html.matchAll(/data-achievement-slug="([a-z0-9-]+)"/g)];
  cards.forEach((m, i) => {
    const end = i + 1 < cards.length ? cards[i + 1].index : Math.min(html.length, m.index + 4000);
    bump(m[1], tierIn(html.slice(m.index, end)));
  });

  // The sidebar on every profile tab: <a href="/user?achievement=slug&amp;tab=achievements"> ... </a>
  for (const m of html.matchAll(/<a href="\/[^"?]+\?achievement=([a-z0-9-]+)&amp;tab=achievements"[^>]*>([\s\S]*?)<\/a>/g)) {
    bump(m[1], tierIn(m[2]));
  }

  const found = Object.keys(earned).length > 0 || /Earned achievements|achievement-badge/.test(html);
  return { found, earned };
}

/**
 * Splits a commit message into its trailers the way Git does (simplified): trailers live in the
 * last paragraph, after a blank line, one "Key: value" per line.
 *
 * GitHub itself is more forgiving than Git when it looks for co-authors. Checked against real commits
 * (GraphQL Commit.authors): a correct "Co-authored-by: Name <email>" line is linked even when it sits in
 * an earlier paragraph or next to other text, but a misspelled key such as "Coauthored-by:" is not.
 * So each co-author line gets `valid` (GitHub reads it), `problem` (why GitHub ignores it) and
 * `note` (layout that works on GitHub but not in Git tools, or that is not confirmed).
 */
export function parseTrailers(message) {
  const text = String(message || '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const lines = text.split('\n');
  const result = { trailers: [], coAuthors: [], problems: [] };

  // Find the last paragraph.
  let start = lines.length;
  while (start > 0 && lines[start - 1].trim() !== '') start -= 1;
  const hasBlankLineBefore = start > 0;
  const block = lines.slice(start);
  const isTrailer = (l) => /^[A-Za-z0-9][A-Za-z0-9-]*:\s*\S/.test(l);
  const isContinuation = (l) => /^[ \t]+\S/.test(l);
  const trailerLines = block.filter(isTrailer);
  const allTrailers = block.length > 0 && block.every((l) => isTrailer(l) || isContinuation(l));
  const gitGenerated = block.some((l) => /^(Signed-off-by:|\(cherry picked from commit )/i.test(l));
  const blockIsTrailers = hasBlankLineBefore && block.length > 0 &&
    (allTrailers || (gitGenerated && trailerLines.length * 4 >= block.length));

  if (blockIsTrailers) {
    for (const l of block) {
      if (!isTrailer(l)) continue;
      const i = l.indexOf(':');
      result.trailers.push({ key: l.slice(0, i).trim(), value: l.slice(i + 1).trim(), line: l });
    }
  }

  // Look at every line that tries to be a co-author line, valid or not.
  lines.forEach((raw, index) => {
    const l = raw.trim();
    if (!/co[\s_-]*authou?red[\s_-]*by/i.test(l)) return;
    const inBlock = blockIsTrailers && index >= start;
    const exactKey = /^Co-authored-by:/i.test(raw);
    const parsed = /^Co-authored-by:\s*(.*?)\s*<(\s*)([^<>\s]+@[^<>\s]+)(\s*)>\s*$/i.exec(raw);
    const entry = { line: raw, name: parsed ? parsed[1] : '', email: parsed ? parsed[3] : '', valid: false, problem: null, note: null };
    if (!exactKey) {
      entry.problem = /^\s*(?:[-*+>•]\s*|\d+[.)]\s*)?Co-authored-by:/i.test(raw) ? 'not-at-line-start' : 'misspelled-key';
    } else if (!parsed) {
      entry.problem = /<[^>]*>/.test(raw) ? 'bad-email' : 'no-angle-brackets';
    } else if (!parsed[1]) {
      entry.problem = 'no-name';
    } else if (index === 0) {
      entry.problem = 'in-subject';
    } else {
      entry.valid = true;
      if (parsed[2] || parsed[4]) entry.note = 'spaces-in-brackets';
      else if (!hasBlankLineBefore) entry.note = 'no-blank-line';
      else if (index < start) entry.note = 'not-in-last-paragraph';
      else if (!inBlock) entry.note = 'mixed-with-text';
    }
    result.coAuthors.push(entry);
    if (entry.problem) result.problems.push({ line: raw, problem: entry.problem });
  });
  return result;
}

export const TRAILER_PROBLEMS = {
  'misspelled-key': 'The key must be spelled exactly "Co-authored-by:" (any letter case), with the colon right after it. GitHub ignores look-alikes such as "Coauthored-by:" or "Co-authored by:".',
  'not-at-line-start': 'The line must start with "Co-authored-by:", with nothing before it, not even a space or a list dash.',
  'no-angle-brackets': 'The email must be inside angle brackets, like Name <id+login@users.noreply.github.com>.',
  'bad-email': 'The part inside the angle brackets is not a single email address.',
  'no-name': 'There is no name before the email.',
  'in-subject': 'It is in the first line (the subject). Put it at the very end of the message, after a blank line.',
};

// Layouts GitHub still reads (or may read), but that are worth fixing.
export const TRAILER_NOTES = {
  'spaces-in-brackets': 'There are spaces inside the angle brackets. GitHub did not link every such line we tested; write <email> with no spaces.',
  'no-blank-line': 'There is no blank line before it. GitHub may still read it, but this layout is not confirmed; put a blank line before the trailers.',
  'not-in-last-paragraph': 'It is not in the last paragraph. GitHub still reads it, but Git tools only see trailers at the very end.',
  'mixed-with-text': 'The last paragraph mixes it with normal text. GitHub still reads it, but Git tools only see a paragraph of trailers alone.',
};

/** Splits a GitHub noreply address. Returns null for other addresses. */
export function parseNoreply(email) {
  const m = /^(?:(\d+)\+)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\[bot\])?)@users\.noreply\.github\.com$/i.exec(String(email || '').trim());
  if (!m) return null;
  return { id: m[1] ? Number(m[1]) : null, login: m[2], legacy: !m[1] };
}

/**
 * Does this co-author line point at this user?
 * user: { login, id, name?, email?, created_at? } from the REST users API.
 * Returns { status, reason } where status is
 *   'yes'      linked (matching noreply address, or the public email on the profile),
 *   'maybe'    could be linked but the browser cannot see private emails,
 *   'broken'   meant for this user but GitHub cannot link it,
 *   'no'       someone else.
 */
export function matchCoAuthor(coAuthor, user) {
  const login = String(user.login || '').toLowerCase();
  const email = String(coAuthor.email || '').trim().toLowerCase();
  const name = String(coAuthor.name || '').trim().toLowerCase();
  const noreply = parseNoreply(email);
  if (noreply) {
    const sameLogin = noreply.login.toLowerCase() === login;
    if (noreply.id != null) {
      if (noreply.id === Number(user.id)) return { status: 'yes', reason: sameLogin ? 'noreply-id' : 'noreply-id-renamed' };
      if (sameLogin) return { status: 'broken', reason: 'noreply-wrong-id' };
      return { status: 'no', reason: 'other-noreply' };
    }
    if (!sameLogin) return { status: 'no', reason: 'other-noreply' };
    // GitHub's docs only hand out this form to accounts from before July 18, 2017, but GitHub still links it
    // for newer accounts too (checked on real commits). It stops working after a username change.
    return { status: 'yes', reason: 'noreply-legacy' };
  }
  if (user.email && email === String(user.email).toLowerCase()) return { status: 'yes', reason: 'public-email' };
  const names = [login, String(user.name || '').trim().toLowerCase()].filter(Boolean);
  if (names.includes(name)) return { status: 'maybe', reason: 'name-only' };
  return { status: 'no', reason: 'other' };
}

export const MATCH_REASONS = {
  'noreply-id': 'The noreply address carries this account\'s ID, so GitHub links it.',
  'noreply-id-renamed': 'The noreply ID matches this account (the username part is old, which is fine: GitHub links by ID).',
  'noreply-wrong-id': 'The username is right but the number before the + is not this account\'s ID, so GitHub cannot link it.',
  'noreply-legacy': 'This is the old style noreply address without the ID. GitHub still links it, but it breaks after a username change, so the ID+username form is safer.',
  'public-email': 'The email is the public email on this profile.',
  'name-only': 'The name matches, but the email is not this account\'s noreply address. It links only if the email is verified on the account, which the browser cannot see.',
  'other-noreply': 'This is someone else\'s noreply address.',
  other: 'This email and name do not belong to this account as far as public data shows.',
};

/** The noreply address GitHub uses for an account. */
export function noreplyFor(user) {
  return `${user.id}+${user.login}@users.noreply.github.com`;
}

/** Understands github.com links and owner/repo#123 shorthands. */
export function parseGitHubUrl(input) {
  const s = String(input || '').trim();
  const short = /^([\w.-]+)\/([\w.-]+)#(\d+)$/.exec(s);
  if (short) return { kind: 'issue-or-pull', owner: short[1], repo: short[2], number: Number(short[3]) };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
  const p = url.pathname.split('/').filter(Boolean);
  if (p[0] === 'orgs' && p[2] === 'discussions' && /^\d+$/.test(p[3] || '')) {
    // Organization discussions live in the org's discussion repository; GitHub's Community uses community/community.
    return { kind: 'discussion', owner: p[1], repo: p[1] === 'community' ? 'community' : '.github', number: Number(p[3]) };
  }
  if (p.length < 4) return null;
  const [owner, repo, type, id] = p;
  if (type === 'pull' && /^\d+$/.test(id)) return { kind: 'pull', owner, repo, number: Number(id) };
  if (type === 'issues' && /^\d+$/.test(id)) return { kind: 'issue', owner, repo, number: Number(id) };
  if (type === 'discussions' && /^\d+$/.test(id)) return { kind: 'discussion', owner, repo, number: Number(id) };
  if (type === 'commit' && /^[0-9a-f]{7,40}$/i.test(id)) return { kind: 'commit', owner, repo, sha: id.toLowerCase() };
  return null;
}

/** Normalizes what people type as a username: "@Name", profile links, spaces. */
export function cleanLogin(input) {
  let s = String(input || '').trim();
  const fromUrl = /github\.com\/([A-Za-z0-9-]+)/i.exec(s);
  if (fromUrl) s = fromUrl[1];
  s = s.replace(/^@/, '');
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(s) ? s : null;
}

/**
 * Combines collected numbers with what the profile shows into one row per achievement.
 * stats.counts: { pullShark, starstruck, pair, galaxyBrain } numbers or null when unknown,
 *               { quickdraw, yolo, publicSponsor } as 'likely' | 'none' | null.
 * earned: { slug: tier } from the profile, or null when it could not be read (the browser).
 */
export function buildReport(stats, earned) {
  const counts = (stats && stats.counts) || {};
  const rows = ACHIEVEMENTS.map((a) => {
    const raw = counts[a.metric];
    const single = a.tiers.length === 1;
    const count = single ? null : (typeof raw === 'number' ? raw : null);
    const countTier = single ? (raw === 'likely' ? 1 : raw === 'none' ? 0 : null) : (count == null ? null : tierFor(count, a.tiers));
    const shownTier = earned ? Math.min(a.tiers.length, earned[a.slug] || 0) : null;
    const tier = shownTier != null ? shownTier : (countTier || 0);
    const estimated = shownTier == null;
    const maxed = tier >= a.tiers.length;
    const waiting = shownTier != null && countTier != null && countTier > shownTier;
    const ahead = shownTier != null && countTier != null && shownTier > countTier;
    const nextTier = waiting ? shownTier : tier;
    const next = nextTier < a.tiers.length ? a.tiers[nextTier] : null;
    const prev = nextTier > 0 ? a.tiers[nextTier - 1] : 0;
    let share;
    if (maxed) share = 1;
    else if (count == null) share = 0;
    else share = Math.max(0, Math.min(1, (count - prev) / (next - prev)));
    let status;
    if (maxed) status = 'maxed';
    else if (waiting) status = 'waiting';
    else if (single) status = raw == null && !tier && estimated ? 'unknown' : 'not-yet';
    else if (count == null) status = 'unknown';
    else status = 'progress';
    // One time badges are read from the profile when it is available, so no token is needed then.
    const needsToken = Boolean(stats?.needsToken?.includes(a.metric)) && (!single || estimated);
    return { ...a, count, countTier, shownTier, tier, estimated, maxed, waiting, ahead, next, share, status, needsToken, evidence: stats?.evidence?.[a.metric] || null };
  });
  const tiersDone = rows.reduce((n, r) => n + r.tier, 0);
  const extras = earned ? Object.keys(earned).filter((slug) => !ACHIEVEMENTS.some((a) => a.slug === slug)) : [];
  return { login: stats?.login, rows, tiersDone, totalTiers: TOTAL_TIERS, estimated: !earned, extras };
}

/** Short human text for the next step of a row. */
export function nextStep(row) {
  if (row.maxed) return row.tiers.length === 1 ? 'Done' : 'Maxed out';
  if (row.waiting) return 'Reached. Waiting for GitHub to show it';
  if (row.tiers.length === 1) {
    if (row.needsToken) return 'Add a token to check';
    return row.todo || 'Not yet';
  }
  if (row.count == null) return row.needsToken ? 'Add a token to count' : 'Count not available';
  const left = row.next - row.count;
  const unit = left === 1 && row.one ? row.one : row.unit;
  const label = row.tier === 0 ? 'to unlock' : `to x${row.tier + 1} ${['', '', 'Bronze', 'Silver', 'Gold'][row.tier + 1] || ''}`.trim();
  return `${left} more ${unit} ${label}`;
}

export function tierLabel(row) {
  if (!row.tier) return 'Not yet';
  if (row.tiers.length === 1) return 'Earned';
  if (row.tier === 1) return 'Default';
  return `x${row.tier} ${['', '', 'Bronze', 'Silver', 'Gold'][row.tier]}`;
}

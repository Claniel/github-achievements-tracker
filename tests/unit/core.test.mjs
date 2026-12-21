import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tierFor, parseProfileAchievements, parseTrailers, parseNoreply, matchCoAuthor, parseGitHubUrl, cleanLogin, buildReport, nextStep, tierLabel, noreplyFor } from '../../src/core.mjs';
import { ACHIEVEMENTS, TOTAL_TIERS } from '../../src/achievements.mjs';
import { fixture } from '../helpers.mjs';

test('tier thresholds match the community lists', () => {
  const t = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.slug, a.tiers]));
  assert.deepEqual(t['pull-shark'], [2, 16, 128, 1024]);
  assert.deepEqual(t['galaxy-brain'], [2, 8, 16, 32]);
  assert.deepEqual(t.starstruck, [16, 128, 512, 4096]);
  assert.deepEqual(t['pair-extraordinaire'], [1, 10, 24, 48]);
  assert.deepEqual(t.quickdraw, [1]);
  assert.deepEqual(t.yolo, [1]);
  assert.deepEqual(t['public-sponsor'], [1]);
  assert.equal(TOTAL_TIERS, 19);
});

test('tierFor counts reached tiers', () => {
  assert.equal(tierFor(0, [2, 16, 128, 1024]), 0);
  assert.equal(tierFor(1, [2, 16, 128, 1024]), 0);
  assert.equal(tierFor(2, [2, 16, 128, 1024]), 1);
  assert.equal(tierFor(16, [2, 16, 128, 1024]), 2);
  assert.equal(tierFor(5000, [2, 16, 128, 1024]), 4);
  assert.equal(tierFor(null, [1]), 0);
});

test('reads tiers from a recorded profile page (bronze Pull Shark, three one time badges)', () => {
  const { found, earned } = parseProfileAchievements(fixture('profile-claniel.html'));
  assert.equal(found, true);
  assert.deepEqual(earned, { 'pull-shark': 2, 'public-sponsor': 1, quickdraw: 1, yolo: 1 });
});

test('reads gold and bronze tiers and retired badges', () => {
  const tv = parseProfileAchievements(fixture('profile-torvalds.html')).earned;
  assert.equal(tv['pair-extraordinaire'], 4);
  assert.equal(tv.starstruck, 4);
  assert.equal(tv['pull-shark'], 2);
  assert.equal(tv['mars-2020-contributor'], 1);
  assert.equal(tv['arctic-code-vault-contributor'], 1);
  const oc = parseProfileAchievements(fixture('profile-octocat.html')).earned;
  assert.equal(oc.starstruck, 4);
  assert.equal(oc['pair-extraordinaire'], 4);
});

test('a page without achievements is reported as not found', () => {
  assert.deepEqual(parseProfileAchievements('<html><body><h1>someone</h1></body></html>'), { found: false, earned: {} });
});

test('falls back to the badge image name when there is no tier label', () => {
  const html = '<details data-achievement-slug="galaxy-brain"><img src="https://github.githubassets.com/assets/galaxy-brain-silver-abc123.png"></details>';
  assert.deepEqual(parseProfileAchievements(html).earned, { 'galaxy-brain': 3 });
});

test('a proper trailer after a blank line is valid', () => {
  const r = parseTrailers('Fix the parser\n\nLonger text.\n\nCo-authored-by: Mona <1+mona@users.noreply.github.com>\nSigned-off-by: Hubot <hubot@example.com>\n');
  assert.equal(r.coAuthors.length, 1);
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].note, null);
  assert.equal(r.coAuthors[0].name, 'Mona');
  assert.equal(r.coAuthors[0].email, '1+mona@users.noreply.github.com');
  assert.deepEqual(r.trailers.map((t) => t.key), ['Co-authored-by', 'Signed-off-by']);
});

test('the key is case insensitive (Co-Authored-By works)', () => {
  const r = parseTrailers('Subject\n\nCo-Authored-By: Mona <mona@example.com>');
  assert.equal(r.coAuthors[0].valid, true);
});

test('GitHub still reads a trailer in an earlier paragraph, but it gets a note', () => {
  // A squash message: the co-author line sits between commit summaries.
  const r = parseTrailers('Big change (#12)\n\n* first part\n\nCo-authored-by: Mona <mona@example.com>\n\n* second part');
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].note, 'not-in-last-paragraph');
});

test('a trailer mixed with text is read by GitHub, with a note', () => {
  const r = parseTrailers('Subject\n\nSome text here\nCo-authored-by: Mona <mona@example.com>');
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].note, 'mixed-with-text');
});

test('no blank line before the trailer is flagged', () => {
  const r = parseTrailers('Subject\nCo-authored-by: Mona <mona@example.com>');
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].note, 'no-blank-line');
});

test('broken co-author lines are explained', () => {
  const cases = {
    'Subject\n\nCoauthored-by: Mona <mona@example.com>': 'misspelled-key',
    'Subject\n\nCo-authored by: Mona <mona@example.com>': 'misspelled-key',
    'Subject\n\n- Co-authored-by: Mona <mona@example.com>': 'not-at-line-start',
    'Subject\n\n  Co-authored-by: Mona <mona@example.com>': 'not-at-line-start',
    'Subject\n\nCo-authored-by: Mona mona@example.com': 'no-angle-brackets',
    'Subject\n\nCo-authored-by: Mona <mona>': 'bad-email',
    'Subject\n\nCo-authored-by: <mona@example.com>': 'no-name',
    'Co-authored-by: Mona <mona@example.com>': 'in-subject',
  };
  for (const [msg, problem] of Object.entries(cases)) {
    const r = parseTrailers(msg);
    assert.equal(r.coAuthors.length, 1, msg);
    assert.equal(r.coAuthors[0].valid, false, msg);
    assert.equal(r.coAuthors[0].problem, problem, msg);
    assert.equal(r.problems[0].problem, problem, msg);
  }
});

test('spaces inside the angle brackets get a warning note', () => {
  const r = parseTrailers('Subject\n\nCo-authored-by: Mona < mona@example.com >');
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].email, 'mona@example.com');
  assert.equal(r.coAuthors[0].note, 'spaces-in-brackets');
});

test('CRLF messages parse the same', () => {
  const r = parseTrailers('Subject\r\n\r\nCo-authored-by: Mona <mona@example.com>\r\n');
  assert.equal(r.coAuthors[0].valid, true);
  assert.equal(r.coAuthors[0].note, null);
});

test('parseNoreply understands both noreply forms', () => {
  assert.deepEqual(parseNoreply('63687337+Claniel@users.noreply.github.com'), { id: 63687337, login: 'Claniel', legacy: false });
  assert.deepEqual(parseNoreply('Claniel@users.noreply.github.com'), { id: null, login: 'Claniel', legacy: true });
  assert.deepEqual(parseNoreply('41898282+github-actions[bot]@users.noreply.github.com'), { id: 41898282, login: 'github-actions[bot]', legacy: false });
  assert.equal(parseNoreply('mona@example.com'), null);
});

test('matchCoAuthor links by noreply ID, even after a rename', () => {
  const u = { login: 'mona', id: 42, name: 'Mona Lisa', email: null };
  assert.equal(matchCoAuthor({ name: 'x', email: '42+mona@users.noreply.github.com' }, u).status, 'yes');
  assert.deepEqual(matchCoAuthor({ name: 'x', email: '42+oldname@users.noreply.github.com' }, u), { status: 'yes', reason: 'noreply-id-renamed' });
  assert.deepEqual(matchCoAuthor({ name: 'x', email: '41+mona@users.noreply.github.com' }, u), { status: 'broken', reason: 'noreply-wrong-id' });
  assert.equal(matchCoAuthor({ name: 'x', email: '41+someone@users.noreply.github.com' }, u).status, 'no');
  assert.deepEqual(matchCoAuthor({ name: 'x', email: 'mona@users.noreply.github.com' }, u), { status: 'yes', reason: 'noreply-legacy' });
});

test('matchCoAuthor uses the public email, and is honest about name only matches', () => {
  const u = { login: 'mona', id: 42, name: 'Mona Lisa', email: 'mona@example.com' };
  assert.deepEqual(matchCoAuthor({ name: 'whoever', email: 'MONA@example.com' }, u), { status: 'yes', reason: 'public-email' });
  assert.deepEqual(matchCoAuthor({ name: 'Mona Lisa', email: 'work@corp.example' }, u), { status: 'maybe', reason: 'name-only' });
  assert.deepEqual(matchCoAuthor({ name: 'Hubot', email: 'hubot@example.com' }, u), { status: 'no', reason: 'other' });
});

test('noreplyFor builds the ID form', () => {
  assert.equal(noreplyFor({ login: 'mona', id: 42 }), '42+mona@users.noreply.github.com');
});

test('parseGitHubUrl understands the links people paste', () => {
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/widgets/pull/7'), { kind: 'pull', owner: 'acme', repo: 'widgets', number: 7 });
  assert.deepEqual(parseGitHubUrl('github.com/acme/widgets/pull/7/files'), { kind: 'pull', owner: 'acme', repo: 'widgets', number: 7 });
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/widgets/issues/3#issuecomment-1'), { kind: 'issue', owner: 'acme', repo: 'widgets', number: 3 });
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/widgets/discussions/9'), { kind: 'discussion', owner: 'acme', repo: 'widgets', number: 9 });
  assert.deepEqual(parseGitHubUrl('https://github.com/orgs/community/discussions/106536'), { kind: 'discussion', owner: 'community', repo: 'community', number: 106536 });
  assert.deepEqual(parseGitHubUrl('https://github.com/acme/widgets/commit/ABCDEF1'), { kind: 'commit', owner: 'acme', repo: 'widgets', sha: 'abcdef1' });
  assert.deepEqual(parseGitHubUrl('acme/widgets#12'), { kind: 'issue-or-pull', owner: 'acme', repo: 'widgets', number: 12 });
  assert.equal(parseGitHubUrl('https://gitlab.com/acme/widgets/pull/7'), null);
  assert.equal(parseGitHubUrl('not a link'), null);
});

test('cleanLogin accepts @names and profile links, rejects junk', () => {
  assert.equal(cleanLogin('@Claniel'), 'Claniel');
  assert.equal(cleanLogin(' https://github.com/Claniel?tab=achievements '), 'Claniel');
  assert.equal(cleanLogin('a-b-c'), 'a-b-c');
  assert.equal(cleanLogin('-bad'), null);
  assert.equal(cleanLogin('bad--name'), null);
  assert.equal(cleanLogin('<script>'), null);
});

test('buildReport: profile tiers win, reached tiers wait, private work shows as ahead', () => {
  const stats = { login: 'mona', counts: { pullShark: 20, starstruck: 3, pair: 12, galaxyBrain: 1, quickdraw: 'likely', yolo: null, publicSponsor: null } };
  const earned = { 'pull-shark': 1, 'pair-extraordinaire': 3, quickdraw: 1, 'arctic-code-vault-contributor': 1 };
  const r = buildReport(stats, earned);
  const row = (slug) => r.rows.find((x) => x.slug === slug);
  assert.equal(r.estimated, false);
  assert.equal(row('pull-shark').tier, 1);
  assert.equal(row('pull-shark').waiting, true);
  assert.equal(row('pull-shark').status, 'waiting');
  assert.equal(nextStep(row('pull-shark')), 'Reached. Waiting for GitHub to show it');
  assert.equal(row('pair-extraordinaire').tier, 3);
  assert.equal(row('pair-extraordinaire').ahead, true);
  assert.equal(row('pair-extraordinaire').next, 48);
  assert.equal(row('starstruck').status, 'progress');
  assert.equal(nextStep(row('starstruck')), '13 more stars on one repository to unlock');
  assert.equal(row('quickdraw').status, 'maxed');
  assert.equal(r.tiersDone, 1 + 3 + 1);
  assert.deepEqual(r.extras, ['arctic-code-vault-contributor']);
});

test('buildReport without a profile estimates from counts', () => {
  const r = buildReport({ login: 'mona', counts: { pullShark: 130, starstruck: 0, pair: null, galaxyBrain: null, quickdraw: 'likely' }, needsToken: ['galaxyBrain', 'publicSponsor'] }, null);
  const row = (slug) => r.rows.find((x) => x.slug === slug);
  assert.equal(r.estimated, true);
  assert.equal(row('pull-shark').tier, 3);
  assert.equal(tierLabel(row('pull-shark')), 'x3 Silver');
  assert.equal(nextStep(row('pull-shark')), '894 more merged pull requests to x4 Gold');
  assert.equal(row('galaxy-brain').status, 'unknown');
  assert.equal(nextStep(row('galaxy-brain')), 'Add a token to count');
  assert.equal(nextStep(row('public-sponsor')), 'Add a token to check');
  assert.equal(row('quickdraw').tier, 1);
  assert.equal(nextStep(row('pair-extraordinaire')), 'Count not available');
});

test('with the profile known, a missing one time badge is "not yet", not "unknown"', () => {
  const r = buildReport({ login: 'm', counts: { quickdraw: null, publicSponsor: null }, needsToken: ['galaxyBrain', 'publicSponsor'] }, { starstruck: 4 });
  const row = (slug) => r.rows.find((x) => x.slug === slug);
  assert.equal(row('quickdraw').status, 'not-yet');
  assert.equal(nextStep(row('quickdraw')), 'Close an issue or pull request within 5 minutes of opening it');
  assert.equal(row('public-sponsor').needsToken, false);
  assert.equal(nextStep(row('public-sponsor')), 'Sponsor someone in public with GitHub Sponsors');
  assert.equal(nextStep(row('galaxy-brain')), 'Add a token to count');
});

test('progress share sits between the previous and the next tier', () => {
  const r = buildReport({ login: 'm', counts: { pullShark: 72 } }, { 'pull-shark': 2 });
  const ps = r.rows[0];
  assert.equal(ps.next, 128);
  assert.equal(ps.share, (72 - 16) / (128 - 16));
});

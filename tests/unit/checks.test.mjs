import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '../../src/github.mjs';
import { checkUrl, landedCommits } from '../../src/checks.mjs';
import { fixtureJson, replayFetch, routeFetch, user, pull, commit } from '../helpers.mjs';

const NOW = new Date('2026-12-21T12:00:00Z');
const sec = (result, slug) => result.sections.find((s) => s.slug === slug);
const chk = (result, slug, id) => sec(result, slug).checks.find((c) => c.id === id);

test('recorded: a self co-authored squash merge does not count, but YOLO, Pull Shark and Quickdraw do', async () => {
  const rec = fixtureJson('check-postsafe-3.json');
  const result = await checkUrl(createClient({ fetchImpl: replayFetch(rec.calls) }), 'https://github.com/Claniel/PostSafe/pull/3', { login: 'Claniel', now: NOW });
  const shape = (r) => r.sections.map((s) => [s.slug, s.verdict, s.checks.map((c) => [c.id, c.status])]);
  assert.deepEqual(shape(result), shape(rec.result));
  assert.deepEqual(result.meta, rec.result.meta);
  assert.equal(sec(result, 'pair-extraordinaire').verdict, 'fail');
  assert.equal(chk(result, 'pair-extraordinaire', 'role').status, 'fail');
  assert.match(chk(result, 'pair-extraordinaire', 'role').detail, /two different people/);
  assert.equal(result.meta.method, 'squash');
  assert.equal(sec(result, 'yolo').verdict, 'pass');
  assert.equal(sec(result, 'pull-shark').verdict, 'pass');
  assert.equal(sec(result, 'quickdraw').verdict, 'pass');
});

// A small fake repository for synthetic cases.
function scenario({ pr = {}, prCommits, mergeCommit, reviews = [], events = [], issue = {}, users = {} } = {}) {
  const p = pull(pr);
  const base = `/repos/${p.base.repo.full_name}`;
  const routes = {
    'GET /users/mona': user('mona', 42, { name: 'Mona Lisa' }),
    'GET /users/hubot': user('hubot', 7),
    ...users,
    [`GET ${base}/pulls/${p.number}`]: p,
    [`GET ${base}/pulls/${p.number}/commits`]: prCommits,
    [`GET ${base}/pulls/${p.number}/reviews`]: reviews,
    [`GET ${base}/issues/${p.number}/events`]: events,
    [`GET ${base}/issues/${p.number}`]: { title: p.title, html_url: p.html_url, created_at: p.created_at, closed_at: p.closed_at, closed_by: p.merged_by, pull_request: {}, ...issue },
  };
  if (mergeCommit) routes[`GET ${base}/commits/${p.merge_commit_sha}`] = mergeCommit;
  return { url: p.html_url, fetchImpl: routeFetch(routes) };
}

const trailer = 'Co-authored-by: Mona Lisa <42+mona@users.noreply.github.com>';

test('squash merge that kept the trailer: the co-author qualifies', async () => {
  const s = scenario({
    pr: { author: 'hubot', mergedBy: 'hubot' },
    prCommits: [commit('c1', `Add widget\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), `Add a widget (#7)\n\n* Add widget\n\n${trailer}`, { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  assert.equal(r.meta.method, 'squash');
  assert.equal(sec(r, 'pair-extraordinaire').verdict, 'pass');
  assert.equal(chk(r, 'pair-extraordinaire', 'linked').status, 'pass');
  assert.equal(chk(r, 'pair-extraordinaire', 'role').status, 'pass');
  assert.equal(sec(r, 'pull-shark').verdict, 'fail'); // mona did not open it
  assert.equal(sec(r, 'yolo').verdict, 'fail'); // mona did not merge it
});

test('squash merge that dropped the trailer is caught', async () => {
  const s = scenario({
    prCommits: [commit('c1', `Add widget\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), 'Add a widget (#7)', { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  assert.equal(chk(r, 'pair-extraordinaire', 'merge-method').status, 'fail');
  assert.match(chk(r, 'pair-extraordinaire', 'merge-method').detail, /lost/);
  assert.equal(sec(r, 'pair-extraordinaire').verdict, 'fail');
});

test('merge commits keep the pull request commits and their trailers', async () => {
  const s = scenario({
    prCommits: [commit('c1', 'Step one', { author: 'hubot' }), commit('c2', `Step two\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), 'Merge pull request #7 from hubot/widget', { author: 'hubot', parents: 2 }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  assert.equal(r.meta.method, 'merge');
  assert.equal(sec(r, 'pair-extraordinaire').verdict, 'pass');
});

test('landedCommits tells rebase from squash', () => {
  const prCommits = [commit('c1', 'One'), commit('c2', `Two\n\n${trailer}`)];
  assert.equal(landedCommits(commit('r2', `Two\n\n${trailer}`), prCommits).method, 'rebase');
  assert.equal(landedCommits(commit('s1', 'Title (#7)\n\n* One\n* Two'), prCommits).method, 'squash');
  assert.equal(landedCommits(commit('mm', 'Merge', { parents: 2 }), prCommits).landed.length, 3);
  assert.equal(landedCommits(null, prCommits).method, null);
});

test('not merged into the default branch fails with the branch names', async () => {
  const s = scenario({
    pr: { base: 'develop', defaultBranch: 'main' },
    prCommits: [commit('c1', `Add\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), `Add (#7)\n\n${trailer}`, { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  const c = chk(r, 'pair-extraordinaire', 'default-branch');
  assert.equal(c.status, 'fail');
  assert.match(c.detail, /"develop".*"main"/);
});

test('a wrong noreply ID is explained and the right address is suggested', async () => {
  const bad = 'Co-authored-by: Mona Lisa <41+mona@users.noreply.github.com>';
  const s = scenario({
    prCommits: [commit('c1', `Add\n\n${bad}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), `Add (#7)\n\n${bad}`, { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  const c = chk(r, 'pair-extraordinaire', 'linked');
  assert.equal(c.status, 'fail');
  assert.match(c.detail, /not this account's ID/);
  assert.match(c.detail, /42\+mona@users\.noreply\.github\.com/);
});

test('a misspelled trailer is pointed out', async () => {
  const s = scenario({
    prCommits: [commit('c1', 'Add\n\nCoauthored-by: Mona Lisa <42+mona@users.noreply.github.com>', { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), 'Add (#7)\n\nCoauthored-by: Mona Lisa <42+mona@users.noreply.github.com>', { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  const c = chk(r, 'pair-extraordinaire', 'trailer');
  assert.equal(c.status, 'fail');
  assert.match(c.detail, /Coauthored-by/);
});

test('the main author is told the credit goes to the co-author', async () => {
  const s = scenario({
    pr: { author: 'mona', mergedBy: 'mona' },
    prCommits: [commit('c1', 'Add\n\nCo-authored-by: Hubot <7+hubot@users.noreply.github.com>', { author: 'mona' })],
    mergeCommit: commit('m'.repeat(40), 'Add (#7)\n\nCo-authored-by: Hubot <7+hubot@users.noreply.github.com>', { author: 'mona' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  assert.equal(chk(r, 'pair-extraordinaire', 'role').status, 'warn');
  assert.match(chk(r, 'pair-extraordinaire', 'role').detail, /Hubot/);
  assert.equal(sec(r, 'yolo').verdict, 'pass');
  assert.equal(sec(r, 'pull-shark').verdict, 'pass');
});

test('YOLO fails when a review came before the merge, and notes a requested review', async () => {
  const s = scenario({
    pr: { author: 'mona', mergedBy: 'mona' },
    prCommits: [commit('c1', 'Add', { author: 'mona' })],
    mergeCommit: commit('m'.repeat(40), 'Add (#7)', { author: 'mona' }),
    reviews: [{ state: 'APPROVED', submitted_at: '2026-12-01T09:00:00Z', user: { login: 'hubot' } }],
    events: [{ event: 'review_requested' }],
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  assert.equal(chk(r, 'yolo', 'no-review').status, 'fail');
  assert.match(chk(r, 'yolo', 'review-requested').detail, /Yes/);
});

test('without a username the checker lists who gets the credit', async () => {
  const s = scenario({
    prCommits: [commit('c1', `Add\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), `Add (#7)\n\n${trailer}`, { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { now: NOW });
  assert.equal(r.user, null);
  assert.match(chk(r, 'pair-extraordinaire', 'role').detail, /@mona \(ID 42\)/);
});

test('a recent merge mentions the known delays', async () => {
  const s = scenario({
    pr: { mergedAt: '2026-12-20T12:00:00Z' },
    prCommits: [commit('c1', `Add\n\n${trailer}`, { author: 'hubot' })],
    mergeCommit: commit('m'.repeat(40), `Add (#7)\n\n${trailer}`, { author: 'hubot' }),
  });
  const r = await checkUrl(createClient({ fetchImpl: s.fetchImpl }), s.url, { login: 'mona', now: NOW });
  const c = chk(r, 'pair-extraordinaire', 'delay');
  assert.equal(c.status, 'info');
  assert.match(c.link, /203416/);
});

test('Quickdraw on an issue: closed in time by the person', async () => {
  const fetchImpl = routeFetch({
    'GET /users/mona': user('mona', 42),
    'GET /repos/acme/widgets/issues/3': { title: 'Oops', html_url: 'https://github.com/acme/widgets/issues/3', created_at: '2026-12-01T10:00:00Z', closed_at: '2026-12-01T10:04:10Z', closed_by: { login: 'mona' } },
    'GET /repos/acme/widgets/issues/4': { title: 'Slow', html_url: 'https://github.com/acme/widgets/issues/4', created_at: '2026-12-01T10:00:00Z', closed_at: '2026-12-01T10:06:00Z', closed_by: { login: 'mona' } },
  });
  const fast = await checkUrl(createClient({ fetchImpl }), 'https://github.com/acme/widgets/issues/3', { login: 'mona', now: NOW });
  assert.equal(fast.sections.length, 1);
  assert.equal(sec(fast, 'quickdraw').verdict, 'pass');
  assert.match(chk(fast, 'quickdraw', 'fast').detail, /4 min 10 s/);
  const slow = await checkUrl(createClient({ fetchImpl }), 'https://github.com/acme/widgets/issues/4', { login: 'mona', now: NOW });
  assert.equal(sec(slow, 'quickdraw').verdict, 'fail');
});

test('discussions need a token, and Community answers after the change do not count', async () => {
  const noToken = await checkUrl(createClient({ fetchImpl: routeFetch({}) }), 'https://github.com/orgs/community/discussions/5');
  assert.equal(sec(noToken, 'galaxy-brain').verdict, 'unknown');
  assert.equal(chk(noToken, 'galaxy-brain', 'community').status, 'fail');

  const discussion = (repo, chosenAt, answerAuthor = 'mona', chosenBy = 'hubot', isAnswerable = true) => [['discussion(number', { repository: { nameWithOwner: repo, isPrivate: false, discussion: { title: 'Q', url: 'u', author: { login: 'hubot' }, answerChosenAt: chosenAt, answerChosenBy: { login: chosenBy }, answer: { author: { login: answerAuthor }, url: 'a' }, category: { name: 'Q&A', isAnswerable } } } }]];
  const routes = { 'GET /users/mona': user('mona', 42) };
  const late = await checkUrl(createClient({ token: 't', fetchImpl: routeFetch(routes, discussion('community/community', '2024-05-01T00:00:00Z')) }), 'https://github.com/orgs/community/discussions/5', { login: 'mona' });
  assert.equal(sec(late, 'galaxy-brain').verdict, 'fail');
  const early = await checkUrl(createClient({ token: 't', fetchImpl: routeFetch(routes, discussion('community/community', '2023-05-01T00:00:00Z')) }), 'https://github.com/orgs/community/discussions/5', { login: 'mona' });
  assert.equal(sec(early, 'galaxy-brain').verdict, 'pass');
  const elsewhere = await checkUrl(createClient({ token: 't', fetchImpl: routeFetch(routes, discussion('acme/widgets', '2025-05-01T00:00:00Z', 'mona', 'mona')) }), 'https://github.com/acme/widgets/discussions/5', { login: 'mona' });
  assert.equal(sec(elsewhere, 'galaxy-brain').verdict, 'warn');
  const notQa = await checkUrl(createClient({ token: 't', fetchImpl: routeFetch(routes, discussion('acme/widgets', null, 'mona', 'hubot', false)) }), 'https://github.com/acme/widgets/discussions/5', { login: 'mona' });
  assert.equal(chk(notQa, 'galaxy-brain', 'answerable').status, 'fail');
});

test('unknown users and private or missing links give clear errors', async () => {
  const fetchImpl = routeFetch({ 'GET /users/mona': user('mona', 42) });
  await assert.rejects(checkUrl(createClient({ fetchImpl }), 'https://github.com/acme/secret/pull/1', { login: 'mona' }), /does not exist.*private/);
  await assert.rejects(checkUrl(createClient({ fetchImpl }), 'https://github.com/acme/secret/pull/1', { login: 'nobody-here' }), /no GitHub account called "nobody-here"/);
  await assert.rejects(checkUrl(createClient({ fetchImpl }), 'https://example.com/x'), /Paste a link/);
});

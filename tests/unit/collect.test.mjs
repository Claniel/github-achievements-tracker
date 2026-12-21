import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, ApiError } from '../../src/github.mjs';
import { collectStats, pairExtraordinaire, galaxyBrain } from '../../src/collect.mjs';
import { fixtureJson, replayFetch, routeFetch, user } from '../helpers.mjs';

const NOW = new Date('2026-12-21T12:00:00Z');

test('collects the recorded public numbers without a token', async () => {
  const rec = fixtureJson('collect-claniel-anonymous.json');
  const fetchImpl = replayFetch(rec.calls);
  const stats = await collectStats(createClient({ fetchImpl }), 'Claniel', { maxPrLookups: 12, now: NOW });
  assert.deepEqual(stats.counts, rec.result.counts);
  assert.deepEqual(stats.evidence, rec.result.evidence);
  assert.equal(stats.counts.pullShark, 46);
  assert.equal(stats.counts.starstruck, 2);
  assert.equal(stats.counts.pair, 1);
  assert.equal(stats.counts.quickdraw, 'likely');
  assert.equal(stats.counts.galaxyBrain, null);
  assert.match(stats.errors.galaxyBrain, /needs a token/);
  assert.deepEqual(stats.needsToken, ['galaxyBrain', 'publicSponsor']);
  for (const call of fetchImpl.seen) assert.equal(call.headers.Authorization, undefined);
});

test('with a token it also counts accepted answers and sponsorships', async () => {
  const rec = fixtureJson('collect-claniel-token.json');
  const fetchImpl = replayFetch(rec.calls);
  const stats = await collectStats(createClient({ token: 'test-token', fetchImpl }), 'Claniel', { maxPrLookups: 12, now: NOW });
  assert.deepEqual(stats.counts, rec.result.counts);
  assert.equal(stats.counts.galaxyBrain, 1);
  assert.equal(stats.counts.publicSponsor, 'likely');
  for (const call of fetchImpl.seen) {
    assert.ok(call.url.startsWith('https://api.github.com/'));
    assert.equal(call.headers.Authorization, 'Bearer test-token');
  }
});

test('the client refuses to send anything outside api.github.com', async () => {
  const client = createClient({ token: 'secret', fetchImpl: async () => { throw new Error('should not be called'); } });
  await assert.rejects(client.rest('https://example.com/steal'), /Only api.github.com/);
});

test('rate limits become a clear message', async () => {
  const fetchImpl = routeFetch({ 'GET /users/mona': { __status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' } } });
  const err = await createClient({ fetchImpl }).rest('/users/mona').catch((e) => e);
  assert.ok(err instanceof ApiError);
  assert.equal(err.rateLimited, true);
  assert.match(err.message, /rate limit reached.*Add a token/);
});

test('Pair Extraordinaire counts merged pull requests where the user is a linked co-author', async () => {
  const mona = user('mona', 42, { name: 'Mona Lisa' });
  const item = (sha, repo, message, { author = 'hubot', fork = false } = {}) => ({ sha, commit: { message }, author: author ? { login: author } : null, repository: { full_name: repo, fork, private: false } });
  const ok = 'Fix\n\nCo-authored-by: Mona Lisa <42+mona@users.noreply.github.com>';
  const items = [
    item('a1', 'acme/one', ok),
    item('a1', 'someone/one-fork', ok, { fork: true }), // same commit in a fork
    item('a2', 'acme/one', ok), // second commit of the same pull request
    item('a3', 'acme/two', ok), // pushed straight to main, no pull request
    item('a4', 'acme/three', 'Fix\n\nCo-authored-by: Mona Lisa <41+mona@users.noreply.github.com>'), // wrong ID
    item('a5', 'acme/four', 'Fix\n\nCo-authored-by: Mona Lisa <mona@corp.example>'), // name only
    item('a6', 'mona/own', 'Fix\n\nCo-authored-by: Hubot <1+hubot@users.noreply.github.com>', { author: 'mona' }), // mona is the author
  ];
  const routes = {
    'GET /repos/acme/one/commits/a1/pulls': [{ number: 5, merged_at: '2026-12-01T00:00:00Z', html_url: 'https://github.com/acme/one/pull/5' }],
    'GET /repos/acme/one/commits/a2/pulls': [{ number: 5, merged_at: '2026-12-01T00:00:00Z', html_url: 'https://github.com/acme/one/pull/5' }],
    'GET /repos/acme/two/commits/a3/pulls': [],
  };
  const search = (q) => `GET /search/commits?${new URLSearchParams({ q, per_page: '100', sort: 'committer-date', order: 'desc' })}`;
  routes[search('"mona@users.noreply.github.com"')] = { total_count: items.length, items };
  routes[search('"co-authored-by: Mona Lisa"')] = { total_count: 0, items: [] };
  const r = await pairExtraordinaire(createClient({ fetchImpl: routeFetch(routes) }), mona, 10);
  assert.equal(r.linkedCommits, 3);
  assert.equal(r.verifiedPullRequests, 1);
  assert.equal(r.pushedWithoutPullRequest, 1);
  assert.equal(r.count, 1);
  assert.equal(r.broken, 1);
  assert.equal(r.possible, 1);
  assert.equal(r.asAuthor, 1);

  const capped = await pairExtraordinaire(createClient({ fetchImpl: routeFetch(routes) }), mona, 1);
  assert.equal(capped.notChecked, 2);
  assert.equal(capped.count, 1 + 2);
});

test('Galaxy Brain skips Community answers chosen after the change and takes the larger source', async () => {
  const node = (repo, chosen) => ({ discussion: { answerChosenAt: chosen, repository: { nameWithOwner: repo } } });
  const graphql = [
    ['repositoryDiscussionComments', { user: { repositoryDiscussionComments: { totalCount: 4, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [
      node('community/community', '2023-05-01T00:00:00Z'),
      node('community/community', '2024-06-01T00:00:00Z'),
      node('acme/widgets', '2025-01-01T00:00:00Z'),
      node('acme/widgets', '2025-02-01T00:00:00Z'),
    ] } } }],
    ['search(type:DISCUSSION', { search: { discussionCount: 2 } }],
  ];
  const g = await galaxyBrain(createClient({ token: 't', fetchImpl: routeFetch({}, graphql) }), 'mona');
  assert.equal(g.fromAnswerList, 3);
  assert.equal(g.community, 2);
  assert.equal(g.communityAfterCutoff, 1);
  assert.equal(g.count, 3);

  graphql[1][1] = { search: { discussionCount: 9 } };
  const g2 = await galaxyBrain(createClient({ token: 't', fetchImpl: routeFetch({}, graphql) }), 'mona');
  assert.equal(g2.count, 9);
});

test('one failing source does not stop the others', async () => {
  const fetchImpl = routeFetch({
    'GET /users/mona': user('mona', 42),
    'GET /users/mona/repos': [{ full_name: 'mona/a', html_url: 'x', fork: false, stargazers_count: 20 }, { full_name: 'mona/b', html_url: 'y', fork: true, stargazers_count: 99 }],
  });
  const stats = await collectStats(createClient({ fetchImpl }), 'mona', { now: NOW });
  assert.equal(stats.counts.starstruck, 20);
  assert.equal(stats.evidence.starstruck.repo, 'mona/a');
  assert.equal(stats.counts.pullShark, null);
  assert.ok(stats.errors.pullShark);
});

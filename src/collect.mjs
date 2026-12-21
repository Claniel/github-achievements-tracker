// Collects the public numbers behind each achievement for one account.
// Every part is independent: if one source fails (rate limit, no token), the others still count,
// and the failed part is reported in `errors` instead of guessing.

import { COMMUNITY_REPO, COMMUNITY_CUTOFF, QUICKDRAW_SECONDS } from './achievements.mjs';
import { parseTrailers, matchCoAuthor } from './core.mjs';

const seconds = (a, b) => (Date.parse(b) - Date.parse(a)) / 1000;

export async function collectStats(client, login, { maxPrLookups, now = new Date() } = {}) {
  const user = await client.rest(`/users/${encodeURIComponent(login)}`);
  const stats = {
    login: user.login,
    user: { login: user.login, id: user.id, name: user.name || null, email: user.email || null, created_at: user.created_at, avatar_url: user.avatar_url, type: user.type },
    fetchedAt: now.toISOString(),
    counts: {},
    evidence: {},
    errors: {},
  };
  const lookups = maxPrLookups ?? (client.hasToken ? 60 : 12);

  const part = async (name, fn) => {
    try {
      await fn();
    } catch (error) {
      stats.counts[name] = null;
      stats.errors[name] = error.message;
    }
  };

  // Searches have their own small rate limit (10 a minute without a token), so they run one by one.
  await part('pullShark', async () => {
    const r = await client.search('issues', `type:pr author:${user.login} is:merged is:public`, { per_page: 1 });
    stats.counts.pullShark = r.total_count;
    stats.evidence.pullShark = { publicOnly: true, link: `https://github.com/search?q=${encodeURIComponent(`type:pr author:${user.login} is:merged is:public`)}&type=pullrequests` };
  });

  await part('starstruck', async () => {
    const repos = await client.restAll(`/users/${encodeURIComponent(user.login)}/repos?type=owner&per_page=100`, 10);
    const own = repos.filter((r) => !r.fork).sort((a, b) => b.stargazers_count - a.stargazers_count);
    stats.counts.starstruck = own.length ? own[0].stargazers_count : 0;
    stats.evidence.starstruck = own.length ? { repo: own[0].full_name, link: own[0].html_url } : { repo: null };
  });

  await part('pair', async () => {
    const found = await pairExtraordinaire(client, stats.user, lookups);
    stats.counts.pair = found.count;
    stats.evidence.pair = found;
  });

  await part('quickdraw', async () => {
    const r = await client.search('issues', `author:${user.login} is:closed is:public`, { per_page: 100, sort: 'created', order: 'desc' });
    const fast = (r.items || []).filter((i) => i.closed_at && seconds(i.created_at, i.closed_at) <= QUICKDRAW_SECONDS);
    stats.counts.quickdraw = fast.length ? 'likely' : null;
    stats.evidence.quickdraw = fast.length
      ? { link: fast[0].html_url, title: fast[0].title, seconds: Math.round(seconds(fast[0].created_at, fast[0].closed_at)) }
      : { checked: (r.items || []).length };
  });

  await part('yolo', async () => {
    const r = await client.search('issues', `type:pr author:${user.login} is:merged review:none is:public`, { per_page: 5 });
    let hit = null;
    for (const item of (r.items || []).slice(0, 3)) {
      const m = /repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(item.url || '');
      if (!m) continue;
      const pr = await client.rest(`/repos/${m[1]}/pulls/${m[2]}`);
      if (pr.merged_by && pr.merged_by.login.toLowerCase() === user.login.toLowerCase()) {
        hit = { link: pr.html_url, title: pr.title };
        break;
      }
    }
    stats.counts.yolo = hit ? 'likely' : null;
    stats.evidence.yolo = hit || { checked: (r.items || []).length };
  });

  if (client.hasToken) {
    await part('galaxyBrain', async () => {
      const g = await galaxyBrain(client, user.login);
      stats.counts.galaxyBrain = g.count;
      stats.evidence.galaxyBrain = g;
    });
    await part('publicSponsor', async () => {
      const d = await client.graphql('query($login:String!){ user(login:$login){ sponsoring(first:1){ totalCount } } }', { login: user.login });
      const n = d.user?.sponsoring?.totalCount || 0;
      stats.counts.publicSponsor = n > 0 ? 'likely' : null;
      stats.evidence.publicSponsor = { sponsoring: n };
    });
  } else {
    stats.needsToken = ['galaxyBrain', 'publicSponsor'];
    stats.counts.galaxyBrain = null;
    stats.errors.galaxyBrain = 'Counting accepted answers needs a token (GitHub only offers Discussions through GraphQL).';
    stats.counts.publicSponsor = null;
    stats.errors.publicSponsor = 'Reading sponsorships needs a token.';
  }

  stats.rate = JSON.parse(JSON.stringify(client.rate));
  return stats;
}

/**
 * Accepted answers that count for Galaxy Brain: every accepted answer, except answers chosen in
 * GitHub's Community forum after achievements were turned off there.
 */
export async function galaxyBrain(client, login, maxPages = 10) {
  let after = null;
  let total = 0;
  let community = 0;
  let communityLate = 0;
  let pages = 0;
  let totalCount = 0;
  const repos = new Map();
  do {
    const d = await client.graphql(`query($login:String!,$after:String){ user(login:$login){
      repositoryDiscussionComments(onlyAnswers:true, first:100, after:$after){
        totalCount pageInfo{ hasNextPage endCursor }
        nodes{ discussion{ answerChosenAt repository{ nameWithOwner } } } } } }`, { login, after });
    const conn = d.user.repositoryDiscussionComments;
    totalCount = conn.totalCount;
    for (const n of conn.nodes) {
      const repo = n.discussion?.repository?.nameWithOwner || '';
      const chosen = n.discussion?.answerChosenAt;
      if (repo.toLowerCase() === COMMUNITY_REPO) {
        community += 1;
        if (chosen && Date.parse(chosen) >= Date.parse(COMMUNITY_CUTOFF)) {
          communityLate += 1;
          continue;
        }
      }
      total += 1;
      repos.set(repo, (repos.get(repo) || 0) + 1);
    }
    after = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
    pages += 1;
  } while (after && pages < maxPages);
  // The list above misses some older answers on some accounts, while discussion search leaves out
  // GitHub's Community forum. Each one undercounts in its own way, so the larger number wins.
  let searched = null;
  try {
    const s = await client.graphql('query($q:String!){ search(type:DISCUSSION, query:$q, first:1){ discussionCount } }', { q: `answered-by:${login} -repo:${COMMUNITY_REPO}` });
    searched = s.search.discussionCount;
  } catch {
    searched = null;
  }
  return {
    count: Math.max(total, searched || 0),
    fromAnswerList: total,
    fromSearch: searched,
    totalAnswers: totalCount,
    community,
    communityAfterCutoff: communityLate,
    partial: Boolean(after),
    topRepos: [...repos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([repo, n]) => ({ repo, n })),
  };
}

/**
 * Merged pull requests where this user is a linked co-author.
 * Finds commits on default branches whose trailers name the user, then maps them to merged pull requests.
 */
export async function pairExtraordinaire(client, user, maxLookups = 12) {
  const queries = [`"${user.login}@users.noreply.github.com"`];
  if (user.email) queries.push(`"${user.email}"`);
  if (user.name && user.name.toLowerCase() !== user.login.toLowerCase()) queries.push(`"co-authored-by: ${user.name}"`);

  const bySha = new Map();
  for (const q of queries) {
    const r = await client.search('commits', q, { per_page: 100, sort: 'committer-date', order: 'desc' });
    for (const item of r.items || []) {
      const prev = bySha.get(item.sha);
      // The same commit shows up in forks; keep the original repository.
      if (!prev || (prev.repository.fork && !item.repository.fork)) bySha.set(item.sha, item);
    }
  }

  const me = user.login.toLowerCase();
  const linked = [];
  let possible = 0;
  let broken = 0;
  let asAuthor = 0;
  for (const item of bySha.values()) {
    if (item.repository.fork || item.repository.private) continue;
    const authorLogin = (item.author?.login || '').toLowerCase();
    const { coAuthors } = parseTrailers(item.commit.message);
    const mine = coAuthors.filter((c) => c.valid).map((c) => matchCoAuthor(c, user));
    if (authorLogin === me) {
      asAuthor += 1;
      continue;
    }
    if (mine.some((m) => m.status === 'yes')) linked.push(item);
    else if (mine.some((m) => m.status === 'maybe')) possible += 1;
    else if (mine.some((m) => m.status === 'broken') || coAuthors.some((c) => !c.valid && c.line.toLowerCase().includes(me))) broken += 1;
  }

  const prs = new Map();
  let lookedUp = 0;
  let direct = 0;
  for (const item of linked) {
    if (lookedUp >= maxLookups) break;
    lookedUp += 1;
    const pulls = await client.rest(`/repos/${item.repository.full_name}/commits/${item.sha}/pulls`);
    const merged = (pulls || []).find((p) => p.merged_at);
    if (merged) prs.set(`${item.repository.full_name}#${merged.number}`, { repo: item.repository.full_name, number: merged.number, link: merged.html_url, mergedAt: merged.merged_at });
    else direct += 1;
  }
  const notChecked = linked.length - lookedUp;
  return {
    count: prs.size + notChecked,
    verifiedPullRequests: prs.size,
    notChecked,
    linkedCommits: linked.length,
    pushedWithoutPullRequest: direct,
    possible,
    broken,
    asAuthor,
    samples: [...prs.values()].slice(0, 5),
  };
}

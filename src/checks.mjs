// "Why didn't I get it?" Explains, for one pull request, issue, commit or discussion,
// which achievement conditions are met and which are not, using only public API data.

import { COMMUNITY_REPO, COMMUNITY_CUTOFF, QUICKDRAW_SECONDS, DOCS } from './achievements.mjs';
import { parseGitHubUrl, parseTrailers, matchCoAuthor, parseNoreply, TRAILER_PROBLEMS, TRAILER_NOTES, MATCH_REASONS, noreplyFor } from './core.mjs';
import { ApiError } from './github.mjs';

const PASS = 'pass';
const FAIL = 'fail';
const WARN = 'warn';
const INFO = 'info';
const UNKNOWN = 'unknown';

const seconds = (a, b) => (Date.parse(b) - Date.parse(a)) / 1000;
const same = (a, b) => Boolean(a && b && String(a).toLowerCase() === String(b).toLowerCase());
const at = (login) => (login ? `@${login}` : 'nobody');

function verdict(checks) {
  if (checks.some((c) => c.status === FAIL)) return FAIL;
  if (checks.some((c) => c.status === UNKNOWN)) return UNKNOWN;
  if (checks.some((c) => c.status === WARN)) return WARN;
  return PASS;
}

function section(slug, name, checks, summaries) {
  const v = verdict(checks);
  return { slug, name, verdict: v, summary: summaries[v], checks };
}

async function optionalUser(client, login) {
  if (!login) return null;
  try {
    return await client.rest(`/users/${encodeURIComponent(login)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) throw new Error(`There is no GitHub account called "${login}".`);
    throw e;
  }
}

export async function checkUrl(client, input, { login = '', now = new Date() } = {}) {
  const target = parseGitHubUrl(input);
  if (!target) throw new Error('Paste a link to a pull request, issue, commit or discussion on github.com.');
  const user = await optionalUser(client, login);
  const ctx = { client, target, user, now };
  try {
    if (target.kind === 'pull') return await checkPull(ctx);
    if (target.kind === 'issue') return await checkIssue(ctx);
    if (target.kind === 'issue-or-pull') {
      const issue = await client.rest(`/repos/${target.owner}/${target.repo}/issues/${target.number}`);
      ctx.issue = issue;
      return issue.pull_request ? await checkPull({ ...ctx, target: { ...target, kind: 'pull' } }) : await checkIssue(ctx);
    }
    if (target.kind === 'commit') return await checkCommit(ctx);
    if (target.kind === 'discussion') return await checkDiscussion(ctx);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      throw new Error(client.hasToken
        ? 'GitHub says this does not exist, or your token cannot see it.'
        : 'GitHub says this does not exist. If the repository is private, it cannot be checked here, and private work only counts when you show private contributions on your profile.');
    }
    throw e;
  }
  throw new Error('This kind of link is not supported.');
}

// ---------- pull requests ----------

/** Works out how a pull request was merged and which commit messages ended up on the base branch. */
export function landedCommits(mergeCommit, prCommits) {
  if (!mergeCommit) return { method: null, landed: [] };
  if ((mergeCommit.parents || []).length > 1) return { method: 'merge', landed: [...prCommits, mergeCommit] };
  const last = prCommits[prCommits.length - 1];
  const msg = (c) => String(c?.commit?.message || '').trim();
  if (last && msg(mergeCommit) === msg(last) && (prCommits.length > 1 || !/\(#\d+\)\s*$/.test(msg(mergeCommit).split('\n')[0]))) {
    return { method: 'rebase', landed: prCommits };
  }
  return { method: 'squash', landed: [mergeCommit] };
}

async function commitAuthors(client, owner, repo, shas) {
  // Asks GitHub which accounts it links to each commit's authors and co-authors (needs a token).
  if (!client.hasToken || !shas.length) return null;
  const parts = shas.slice(0, 20).map((sha, i) => `c${i}: object(oid:"${sha}"){ ... on Commit { oid authors(first:20){ nodes{ name email user{ login } } } } }`);
  const d = await client.graphql(`query($o:String!,$r:String!){ repository(owner:$o,name:$r){ ${parts.join(' ')} } }`, { o: owner, r: repo });
  const out = new Map();
  for (const v of Object.values(d.repository || {})) if (v && v.oid) out.set(v.oid, v.authors.nodes);
  return out;
}

async function checkPull({ client, target, user, now, issue }) {
  const base = `/repos/${target.owner}/${target.repo}`;
  const pr = await client.rest(`${base}/pulls/${target.number}`);
  const repo = pr.base.repo;
  const merged = Boolean(pr.merged_at);
  const prCommits = await client.restAll(`${base}/pulls/${target.number}/commits?per_page=100`, 3);
  let mergeCommit = null;
  if (merged && pr.merge_commit_sha) {
    try {
      mergeCommit = await client.rest(`${base}/commits/${pr.merge_commit_sha}`);
    } catch {
      mergeCommit = null;
    }
  }
  const { method, landed } = landedCommits(mergeCommit, prCommits);
  const sections = [];

  sections.push(await pairSection({ client, target, user, now, pr, repo, merged, prCommits, method, landed }));
  sections.push(await yoloSection({ client, base, pr, user, merged }));
  sections.push(pullSharkSection({ pr, user, merged, repo }));
  const iss = issue || await client.rest(`${base}/issues/${target.number}`);
  sections.push(quickdrawSection({ item: iss, user, isPull: true }));

  return {
    kind: 'pull',
    title: pr.title,
    link: pr.html_url,
    meta: { repo: repo.full_name, author: pr.user?.login, mergedBy: pr.merged_by?.login || null, mergedAt: pr.merged_at, method, base: pr.base.ref, defaultBranch: repo.default_branch },
    user: user ? user.login : null,
    sections,
  };
}

async function pairSection({ client, target, user, now, pr, repo, merged, prCommits, method, landed }) {
  const checks = [];
  checks.push({ id: 'merged', label: 'The pull request is merged', status: merged ? PASS : FAIL, detail: merged ? `Merged on ${pr.merged_at.slice(0, 10)}.` : 'It was closed without merging, or is still open. Only merged pull requests count.' });
  const onDefault = pr.base.ref === repo.default_branch;
  checks.push({ id: 'default-branch', label: 'It was merged into the default branch', status: onDefault ? PASS : FAIL, detail: onDefault ? `Merged into ${repo.default_branch}.` : `It targets "${pr.base.ref}", but the default branch is "${repo.default_branch}". Commits only count once they reach the default branch.`, link: DOCS.missingContributions });
  checks.push({ id: 'public', label: 'The repository is public', status: repo.private ? WARN : PASS, detail: repo.private ? 'This repository is private. It can only count if the person shows private contributions on their profile.' : 'Public repository.', link: repo.private ? DOCS.privateContributions : undefined });
  if (repo.fork) checks.push({ id: 'fork', label: 'The repository is not a fork', status: WARN, detail: 'This repository is a fork. GitHub does not count commits made in forks as contributions; send the work to the parent repository.', link: DOCS.missingContributions });

  const methodText = { merge: 'a merge commit', squash: 'squash and merge', rebase: 'rebase and merge' }[method] || 'an unknown method';
  const withTrailers = (list) => list.map((c) => ({ c, parsed: parseTrailers(c.commit?.message || '') }));
  const landedParsed = withTrailers(landed);
  const prParsed = withTrailers(prCommits);
  const landedValid = landedParsed.flatMap(({ c, parsed }) => parsed.coAuthors.filter((x) => x.valid).map((x) => ({ ...x, sha: c.sha, author: c.author?.login || null })));
  const landedBad = landedParsed.flatMap(({ parsed }) => parsed.coAuthors.filter((x) => !x.valid));
  const key = (x) => x.email.toLowerCase();
  const landedKeys = new Set(landedValid.map(key));
  const lost = prParsed.flatMap(({ parsed }) => parsed.coAuthors.filter((x) => x.valid)).filter((x) => !landedKeys.has(key(x)));

  if (merged) {
    if (lost.length && method === 'squash') {
      checks.push({ id: 'merge-method', label: 'The merge kept the Co-authored-by trailer', status: FAIL, detail: `It was merged with squash and merge, and the final commit message lost ${[...new Set(lost.map((x) => x.line.trim()))].join(', ')}. When squashing, the trailers must stay at the end of the message in the merge box.`, link: DOCS.mergeMethods });
    } else {
      checks.push({ id: 'merge-method', label: 'The merge kept the Co-authored-by trailer', status: landedValid.length ? PASS : INFO, detail: `Merged with ${methodText}.${landedValid.length ? ' The trailer is on the commit that reached the base branch.' : ''}`, link: DOCS.mergeMethods });
    }
  }

  if (!landedValid.length) {
    const detail = landedBad.length
      ? `Found ${landedBad.length === 1 ? 'a line' : 'lines'} that GitHub ignores: ${landedBad.map((b) => `"${b.line.trim()}" (${TRAILER_PROBLEMS[b.problem]})`).join(' ')}`
      : 'No commit that reached the base branch has a Co-authored-by trailer. Add one at the end of the commit message, after a blank line.';
    checks.push({ id: 'trailer', label: 'A valid Co-authored-by trailer is on the merged commit', status: merged ? FAIL : UNKNOWN, detail, link: DOCS.coAuthors });
  } else {
    const extra = landedBad.length ? ` ${landedBad.length} other line${landedBad.length === 1 ? ' is' : 's are'} ignored: ${landedBad.map((b) => `"${b.line.trim()}" (${TRAILER_PROBLEMS[b.problem]})`).join(' ')}` : '';
    const notes = [...new Set(landedValid.map((x) => x.note).filter(Boolean))];
    const risky = notes.some((n) => n === 'no-blank-line' || n === 'spaces-in-brackets');
    const noteText = notes.length ? ` ${notes.map((n) => TRAILER_NOTES[n]).join(' ')}` : '';
    checks.push({ id: 'trailer', label: 'A valid Co-authored-by trailer is on the merged commit', status: landedBad.length || risky ? WARN : PASS, detail: `Found ${[...new Set(landedValid.map((x) => `${x.name} <${x.email}>`))].join(', ')}.${noteText}${extra}`, link: DOCS.coAuthors });
  }

  // Who does GitHub link each trailer to?
  let resolved = null;
  try {
    resolved = await commitAuthors(client, target.owner, target.repo, [...new Set(landedValid.map((x) => x.sha))]);
  } catch {
    resolved = null;
  }
  const linkedLogins = new Set();
  if (resolved) for (const nodes of resolved.values()) for (const n of nodes) if (n.user?.login) linkedLogins.add(n.user.login.toLowerCase());
  const author = pr.user?.login || '';

  if (user) {
    const mine = landedValid.map((x) => ({ x, m: matchCoAuthor(x, user) })).filter(({ m }) => m.status !== 'no');
    const linkedByGitHub = linkedLogins.has(user.login.toLowerCase());
    const commitAuthorsLogins = new Set(landed.map((c) => (c.author?.login || '').toLowerCase()).filter(Boolean));
    const isAuthor = same(author, user.login) || commitAuthorsLogins.has(user.login.toLowerCase());

    if (mine.length) {
      const best = mine.find(({ m }) => m.status === 'yes') || mine.find(({ m }) => m.status === 'maybe') || mine[0];
      let status = best.m.status === 'yes' ? PASS : best.m.status === 'maybe' ? UNKNOWN : FAIL;
      let detail = `${best.x.email}: ${MATCH_REASONS[best.m.reason]}`;
      if (resolved) {
        if (linkedByGitHub) {
          status = PASS;
          detail = `GitHub links ${best.x.email} to @${user.login}.`;
        } else {
          status = FAIL;
          detail = `GitHub does not link ${best.x.email} to @${user.login}. ${MATCH_REASONS[best.m.reason]}`;
        }
      }
      if (status !== PASS) detail += ` The safest address is ${noreplyFor(user)}.`;
      checks.push({ id: 'linked', label: `The trailer's email belongs to @${user.login}`, status, detail, link: DOCS.emails });
    } else if (!isAuthor) {
      checks.push({ id: 'linked', label: `@${user.login} is named in a Co-authored-by trailer`, status: FAIL, detail: `None of the trailers on the merged commits point to @${user.login}. A trailer for this account looks like: Co-authored-by: ${user.name || user.login} <${noreplyFor(user)}>`, link: DOCS.coAuthors });
    }

    if (mine.length) {
      const selfOnly = mine.every(({ x }) => same(x.author, user.login));
      checks.push({ id: 'role', label: 'The badge goes to the co-author', status: selfOnly ? FAIL : PASS, detail: selfOnly ? `@${user.login} wrote the commit and also listed themself as co-author. Pairing needs two different people.` : `@${user.login} is a co-author here, which is the role Pair Extraordinaire is given for.` });
    } else if (isAuthor && landedValid.length) {
      checks.push({ id: 'role', label: 'The badge goes to the co-author', status: WARN, detail: `@${user.login} is the author here. The credit goes to the people named in the Co-authored-by trailer (${[...new Set(landedValid.map((x) => x.name))].join(', ')}). Reports differ on whether the main author gets it too, so do not count on it.` });
    }
  } else if (landedValid.length) {
    const lines = [...new Map(landedValid.map((x) => [key(x), x])).values()].map((x) => {
      const nr = parseNoreply(x.email);
      const who = nr ? `@${nr.login}${nr.id ? ` (ID ${nr.id})` : ' (old style address)'}` : 'an account with this verified email, if any';
      return `${x.name} <${x.email}> points to ${who}`;
    });
    checks.push({ id: 'role', label: 'Who gets the badge', status: INFO, detail: `The credit goes to the co-authors: ${lines.join('; ')}.${resolved ? ` GitHub links: ${[...linkedLogins].map(at).join(', ') || 'nobody'}.` : ''} Enter a username to check one person.` });
  }

  if (merged) {
    const days = (now - Date.parse(pr.merged_at)) / 86400000;
    if (days < 7) checks.push({ id: 'delay', label: 'Time to show up', status: INFO, detail: `Merged ${days < 1 ? 'less than a day' : `${Math.floor(days)} day${Math.floor(days) === 1 ? '' : 's'}`} ago. Achievements can take hours or days to appear; GitHub has an open incident about delays.`, link: DOCS.delays });
  }

  return section('pair-extraordinaire', 'Pair Extraordinaire', checks, {
    pass: 'Everything Pair Extraordinaire needs is here.',
    warn: 'Probably counts, with a caveat below.',
    fail: 'This one does not count for Pair Extraordinaire. The failed check below says why.',
    unknown: 'Some conditions cannot be seen from public data.',
  });
}

async function yoloSection({ client, base, pr, user, merged }) {
  const checks = [];
  checks.push({ id: 'merged', label: 'The pull request is merged', status: merged ? PASS : FAIL, detail: merged ? `Merged by ${at(pr.merged_by?.login)}.` : 'Not merged.' });
  if (merged) {
    const reviews = await client.restAll(`${base}/pulls/${pr.number}/reviews?per_page=100`, 3);
    const before = reviews.filter((r) => r.state !== 'PENDING' && r.submitted_at && Date.parse(r.submitted_at) <= Date.parse(pr.merged_at));
    checks.push({ id: 'no-review', label: 'Merged without a review', status: before.length ? FAIL : PASS, detail: before.length ? `It had ${before.length} review${before.length === 1 ? '' : 's'} before the merge (first by ${at(before[0].user?.login)}).` : 'No review was submitted before the merge.' });
    let requested = false;
    try {
      const events = await client.restAll(`${base}/issues/${pr.number}/events?per_page=100`, 3);
      requested = events.some((e) => e.event === 'review_requested');
    } catch {
      requested = (pr.requested_reviewers || []).length > 0;
    }
    checks.push({ id: 'review-requested', label: 'A review was requested', status: INFO, detail: requested ? 'Yes, a review was requested and the merge went ahead anyway.' : 'No review was requested. Early on that seemed to be required; since mid 2022 people report getting YOLO without it.' });
    if (user) {
      const mine = same(pr.merged_by?.login, user.login);
      checks.push({ id: 'merger', label: `@${user.login} merged it`, status: mine ? PASS : FAIL, detail: mine ? 'YOLO goes to the person who presses merge.' : `It was merged by ${at(pr.merged_by?.login)}. YOLO goes to the person who presses merge.` });
    }
  }
  return section('yolo', 'YOLO', checks, {
    pass: 'This merge matches YOLO.',
    warn: 'Probably counts.',
    fail: 'This merge does not match YOLO.',
    unknown: 'Cannot tell from public data.',
  });
}

function pullSharkSection({ pr, user, merged, repo }) {
  const checks = [];
  checks.push({ id: 'merged', label: 'The pull request is merged', status: merged ? PASS : FAIL, detail: merged ? 'Merged pull requests count, closed ones do not.' : 'Only merged pull requests count.' });
  if (user) {
    const mine = same(pr.user?.login, user.login);
    checks.push({ id: 'opener', label: `@${user.login} opened it`, status: mine ? PASS : FAIL, detail: mine ? 'Pull Shark counts pull requests you opened.' : `It was opened by ${at(pr.user?.login)}. Pull Shark counts pull requests you opened, not ones you reviewed, merged or co-authored.` });
  } else {
    checks.push({ id: 'opener', label: 'Who it counts for', status: INFO, detail: `It counts for ${at(pr.user?.login)}, who opened it.` });
  }
  if (repo.private) checks.push({ id: 'public', label: 'Public repository', status: WARN, detail: 'Private pull requests only count when private contributions are shown on the profile.', link: DOCS.privateContributions });
  return section('pull-shark', 'Pull Shark', checks, {
    pass: 'This pull request counts toward Pull Shark.',
    warn: 'Counts with a caveat.',
    fail: 'This one does not count toward Pull Shark for this person.',
    unknown: 'Cannot tell from public data.',
  });
}

function quickdrawSection({ item, user, isPull }) {
  const checks = [];
  const closed = Boolean(item.closed_at);
  const secs = closed ? seconds(item.created_at, item.closed_at) : null;
  checks.push({ id: 'closed', label: `The ${isPull ? 'pull request' : 'issue'} is closed`, status: closed ? PASS : FAIL, detail: closed ? `Closed by ${at(item.closed_by?.login)}.` : 'It is still open.' });
  if (closed) {
    const fast = secs <= QUICKDRAW_SECONDS;
    const mins = Math.floor(secs / 60);
    const rest = Math.round(secs % 60);
    checks.push({ id: 'fast', label: 'Closed within 5 minutes of opening', status: fast ? PASS : FAIL, detail: `It was closed ${mins ? `${mins} min ` : ''}${rest} s after it was opened.` });
    if (user && item.closed_by) {
      const mine = same(item.closed_by.login, user.login);
      checks.push({ id: 'closer', label: `@${user.login} closed it`, status: mine ? PASS : WARN, detail: mine ? 'Quickdraw goes to the person who closes it.' : `It was closed by ${at(item.closed_by.login)}, who is the one Quickdraw is expected to go to.` });
    }
  }
  return section('quickdraw', 'Quickdraw', checks, {
    pass: 'This matches Quickdraw.',
    warn: 'Probably counts, but see the note.',
    fail: 'This does not match Quickdraw.',
    unknown: 'Cannot tell from public data.',
  });
}

async function checkIssue({ client, target, user, issue }) {
  const item = issue || await client.rest(`/repos/${target.owner}/${target.repo}/issues/${target.number}`);
  return {
    kind: 'issue',
    title: item.title,
    link: item.html_url,
    meta: { repo: `${target.owner}/${target.repo}`, author: item.user?.login },
    user: user ? user.login : null,
    sections: [quickdrawSection({ item, user, isPull: false })],
  };
}

// ---------- commits ----------

async function checkCommit({ client, target, user, now }) {
  const base = `/repos/${target.owner}/${target.repo}`;
  const pulls = await client.rest(`${base}/commits/${target.sha}/pulls`);
  const merged = (pulls || []).find((p) => p.merged_at);
  if (merged) {
    const result = await checkPull({ client, target: { ...target, kind: 'pull', number: merged.number }, user, now });
    result.note = `This commit belongs to pull request #${merged.number}, so the whole pull request was checked.`;
    return result;
  }
  const commit = await client.rest(`${base}/commits/${target.sha}`);
  const repo = await client.rest(base);
  const parsed = parseTrailers(commit.commit.message);
  const valid = parsed.coAuthors.filter((c) => c.valid);
  const checks = [];
  checks.push({ id: 'pull', label: 'It is part of a merged pull request', status: FAIL, detail: (pulls || []).length ? 'Its pull request was not merged.' : 'It was pushed straight to a branch, not merged through a pull request. Pair Extraordinaire counts merged pull requests.' });
  checks.push({ id: 'trailer', label: 'A valid Co-authored-by trailer', status: valid.length ? PASS : FAIL, detail: valid.length ? `Found ${valid.map((x) => `${x.name} <${x.email}>`).join(', ')}.` : parsed.problems.length ? parsed.problems.map((p) => `"${p.line.trim()}": ${TRAILER_PROBLEMS[p.problem]}`).join(' ') : 'No Co-authored-by trailer.', link: DOCS.coAuthors });
  if (user && valid.length) {
    const ms = valid.map((x) => ({ x, m: matchCoAuthor(x, user) })).filter(({ m }) => m.status !== 'no');
    if (ms.length) checks.push({ id: 'linked', label: `The trailer's email belongs to @${user.login}`, status: ms[0].m.status === 'yes' ? PASS : ms[0].m.status === 'maybe' ? UNKNOWN : FAIL, detail: `${ms[0].x.email}: ${MATCH_REASONS[ms[0].m.reason]}`, link: DOCS.emails });
    else checks.push({ id: 'linked', label: `@${user.login} is named in a trailer`, status: FAIL, detail: `No trailer points to @${user.login}.` });
  }
  return {
    kind: 'commit',
    title: commit.commit.message.split('\n')[0],
    link: commit.html_url,
    meta: { repo: repo.full_name, defaultBranch: repo.default_branch },
    user: user ? user.login : null,
    sections: [section('pair-extraordinaire', 'Pair Extraordinaire', checks, {
      pass: 'Looks right.',
      warn: 'Probably counts.',
      fail: 'This commit on its own does not count for Pair Extraordinaire.',
      unknown: 'Cannot tell from public data.',
    })],
  };
}

// ---------- discussions ----------

async function checkDiscussion({ client, target, user }) {
  if (!client.hasToken) {
    return {
      kind: 'discussion',
      title: `Discussion #${target.number}`,
      link: `https://github.com/${target.owner}/${target.repo}/discussions/${target.number}`,
      meta: { repo: `${target.owner}/${target.repo}` },
      user: user ? user.login : null,
      sections: [{ slug: 'galaxy-brain', name: 'Galaxy Brain', verdict: UNKNOWN, summary: 'Checking a discussion needs a token, because GitHub only offers Discussions through its GraphQL API.', checks: communityCheck(target) }],
    };
  }
  const d = await client.graphql(`query($o:String!,$r:String!,$n:Int!){ repository(owner:$o,name:$r){ nameWithOwner isPrivate
    discussion(number:$n){ title url author{login} answerChosenAt answerChosenBy{login} answer{ author{login} url } category{ name isAnswerable } } } }`,
  { o: target.owner, r: target.repo, n: target.number });
  const repo = d.repository;
  const disc = repo?.discussion;
  if (!disc) throw new ApiError('Not found', { status: 404 });
  const checks = [];
  checks.push({ id: 'answerable', label: 'The category accepts answers', status: disc.category.isAnswerable ? PASS : FAIL, detail: disc.category.isAnswerable ? `"${disc.category.name}" is a question and answer category.` : `"${disc.category.name}" is not a question and answer category, so nothing in it can be marked as the answer.` });
  checks.push({ id: 'chosen', label: 'An answer was marked', status: disc.answer ? PASS : FAIL, detail: disc.answer ? `Marked on ${String(disc.answerChosenAt).slice(0, 10)} by ${at(disc.answerChosenBy?.login)}.` : 'No reply is marked as the answer yet. Only the person who asked, or a maintainer, can mark it.' });
  checks.push(...communityCheck(target, disc.answerChosenAt));
  if (disc.answer) {
    const author = disc.answer.author?.login;
    if (user) checks.push({ id: 'author', label: `@${user.login} wrote the marked answer`, status: same(author, user.login) ? PASS : FAIL, detail: `The marked answer was written by ${at(author)}.` });
    else checks.push({ id: 'author', label: 'Who it counts for', status: INFO, detail: `It counts for ${at(author)}, who wrote the marked answer.` });
    if (same(author, disc.answerChosenBy?.login)) checks.push({ id: 'self', label: 'Someone else marked it', status: WARN, detail: 'The answer was marked by the person who wrote it. Reports suggest marking your own answer may not count.' });
  }
  if (repo.isPrivate) checks.push({ id: 'public', label: 'Public repository', status: WARN, detail: 'Private repositories only count when private contributions are shown on the profile.', link: DOCS.privateContributions });
  return {
    kind: 'discussion',
    title: disc.title,
    link: disc.url,
    meta: { repo: repo.nameWithOwner },
    user: user ? user.login : null,
    sections: [section('galaxy-brain', 'Galaxy Brain', checks, {
      pass: 'This accepted answer counts toward Galaxy Brain.',
      warn: 'Probably counts, see the note.',
      fail: 'This one does not count toward Galaxy Brain.',
      unknown: 'Cannot tell from public data.',
    })],
  };
}

function communityCheck(target, chosenAt) {
  const isCommunity = `${target.owner}/${target.repo}`.toLowerCase() === COMMUNITY_REPO;
  if (!isCommunity) return [{ id: 'community', label: 'Not in GitHub\'s Community forum', status: PASS, detail: 'Answers in project repositories still count.', link: DOCS.communityChange }];
  const before = chosenAt && Date.parse(chosenAt) < Date.parse(COMMUNITY_CUTOFF);
  return [{ id: 'community', label: 'Not in GitHub\'s Community forum', status: before ? PASS : FAIL, detail: before ? 'This is GitHub\'s Community forum, but the answer was marked before February 6, 2024, so it still counts.' : 'Since February 6, 2024, answers in GitHub\'s own Community forum (github.com/orgs/community) no longer count for any achievement. Answers in other repositories\' Discussions still do.', link: DOCS.communityChange }];
}

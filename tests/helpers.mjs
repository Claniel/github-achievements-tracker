// Test helpers: a fetch that answers from recorded fixtures, and small builders for synthetic API answers.
import { readFileSync } from 'node:fs';

export const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
export const fixtureJson = (name) => JSON.parse(fixture(name));

/** A fetch that replays recorded calls. Unknown URLs fail loudly so tests never touch the network. */
export function replayFetch(calls) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const hit = calls.find((c) => c.method === method && c.url === url && (method !== 'POST' || JSON.stringify(c.request) === JSON.stringify(body)));
    if (!hit) throw new Error(`No recorded answer for ${method} ${url}`);
    seen.push({ method, url, headers: init.headers || {} });
    const text = typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body);
    return new Response(text, { status: hit.status, headers: hit.headers || {} });
  };
  fetchImpl.seen = seen;
  return fetchImpl;
}

/** A fetch backed by a plain route table: { 'GET /repos/a/b/pulls/1': body }. GraphQL routes match on a query substring. */
export function routeFetch(routes, graphql = []) {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || 'GET';
    seen.push({ method, url, headers: init.headers || {} });
    if (method === 'POST' && url.endsWith('/graphql')) {
      const q = JSON.parse(init.body).query;
      const hit = graphql.find(([needle]) => q.includes(needle));
      if (!hit) throw new Error(`No GraphQL route for ${q.slice(0, 80)}`);
      return new Response(JSON.stringify({ data: hit[1] }), { status: 200 });
    }
    const path = url.replace('https://api.github.com', '');
    const key = `${method} ${path}`;
    const pathOnly = `${method} ${path.split('?')[0]}`;
    const body = key in routes ? routes[key] : routes[pathOnly];
    if (body === undefined) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    if (body && body.__status) return new Response(JSON.stringify(body.body || {}), { status: body.__status, headers: body.headers || {} });
    return new Response(JSON.stringify(body), { status: 200 });
  };
  fetchImpl.seen = seen;
  return fetchImpl;
}

export const user = (login, id, extra = {}) => ({ login, id, name: null, email: null, created_at: '2020-01-01T00:00:00Z', type: 'User', avatar_url: '', ...extra });

export function pull({ owner = 'acme', repo = 'widgets', number = 7, author = 'mona', mergedBy = 'hubot', mergedAt = '2026-12-01T10:00:00Z', createdAt = '2026-11-30T10:00:00Z', base = 'main', defaultBranch = 'main', isPrivate = false, fork = false, mergeSha = 'm'.repeat(40) } = {}) {
  return {
    number,
    title: 'Add a widget',
    html_url: `https://github.com/${owner}/${repo}/pull/${number}`,
    user: { login: author },
    created_at: createdAt,
    closed_at: mergedAt,
    merged_at: mergedAt,
    merged_by: mergedBy ? { login: mergedBy } : null,
    merge_commit_sha: mergedAt ? mergeSha : null,
    requested_reviewers: [],
    base: { ref: base, repo: { full_name: `${owner}/${repo}`, default_branch: defaultBranch, private: isPrivate, fork } },
  };
}

export const commit = (sha, message, { author = 'mona', parents = 1 } = {}) => ({
  sha,
  commit: { message },
  author: author ? { login: author } : null,
  parents: Array.from({ length: parents }, (_, i) => ({ sha: `p${i}` })),
});

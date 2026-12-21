// A tiny GitHub API client that works the same in the browser and in Node 18+.
// The token, when given, is only ever sent to api.github.com.

export const API = 'https://api.github.com';

export class ApiError extends Error {
  constructor(message, { status, path, rateLimited = false, resetAt = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.path = path;
    this.rateLimited = rateLimited;
    this.resetAt = resetAt;
  }
}

export function createClient({ token = '', fetchImpl, userAgent = 'github-achievements-tracker' } = {}) {
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
  const rate = { core: null, search: null, graphql: null };

  const headers = (extra = {}) => {
    const h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...extra };
    // Browsers refuse to set User-Agent; Node needs one for the API.
    if (typeof window === 'undefined') h['User-Agent'] = userAgent;
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  };

  async function request(path, init = {}) {
    const url = path.startsWith('http') ? path : `${API}${path}`;
    if (!url.startsWith(`${API}/`)) throw new Error('Only api.github.com is allowed');
    const res = await doFetch(url, { ...init, headers: headers(init.headers) });
    const resource = res.headers.get('x-ratelimit-resource');
    if (resource && res.headers.get('x-ratelimit-remaining') != null) {
      rate[resource] = {
        limit: Number(res.headers.get('x-ratelimit-limit')),
        remaining: Number(res.headers.get('x-ratelimit-remaining')),
        reset: Number(res.headers.get('x-ratelimit-reset')) * 1000,
      };
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.json()).message || '';
      } catch {
        // not JSON
      }
      const remaining = res.headers.get('x-ratelimit-remaining');
      const rateLimited = (res.status === 403 || res.status === 429) && (remaining === '0' || /rate limit/i.test(detail));
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000 || null;
      const msg = rateLimited
        ? `GitHub rate limit reached${reset ? `, it resets at ${new Date(reset).toISOString().slice(11, 16)} UTC` : ''}. Add a token to get a higher limit.`
        : `${res.status} ${detail || res.statusText || 'error'} (${path})`;
      throw new ApiError(msg, { status: res.status, path, rateLimited, resetAt: reset });
    }
    return { data: res.status === 204 ? null : await res.json(), res };
  }

  return {
    rate,
    hasToken: Boolean(token),
    async rest(path) {
      return (await request(path)).data;
    },
    /** Follows Link: rel="next" up to maxPages pages and concatenates array results. */
    async restAll(path, maxPages = 10) {
      const out = [];
      let next = path;
      for (let page = 0; next && page < maxPages; page += 1) {
        const { data, res } = await request(next);
        out.push(...(Array.isArray(data) ? data : []));
        const link = res.headers.get('link') || '';
        const m = /<([^>]+)>;\s*rel="next"/.exec(link);
        next = m ? m[1] : null;
      }
      return out;
    },
    async search(kind, q, params = {}) {
      const qs = new URLSearchParams({ q, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
      return (await request(`/search/${kind}?${qs}`)).data;
    },
    async graphql(query, variables = {}) {
      if (!token) throw new ApiError('GitHub\'s GraphQL API needs a token.', { status: 401, path: '/graphql' });
      const { data } = await request('/graphql', {
        method: 'POST',
        body: JSON.stringify({ query, variables }),
        headers: { 'Content-Type': 'application/json' },
      });
      if (data.errors && data.errors.length) {
        throw new ApiError(data.errors.map((e) => e.message).join('; '), { status: 200, path: '/graphql' });
      }
      return data.data;
    },
  };
}

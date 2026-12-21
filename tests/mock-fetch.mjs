// Preloaded with --import in tests: answers fetch() from recorded fixtures instead of the network.
import { readFileSync } from 'node:fs';

const calls = JSON.parse(readFileSync(process.env.MOCK_FIXTURE, 'utf8')).calls;
const profile = readFileSync(process.env.MOCK_PROFILE, 'utf8');

globalThis.fetch = async (url, init = {}) => {
  if (url.startsWith('https://github.com/')) return new Response(profile, { status: 200, headers: { 'content-type': 'text/html' } });
  const method = init.method || 'GET';
  const body = init.body ? JSON.parse(init.body) : undefined;
  const hit = calls.find((c) => c.method === method && c.url === url && (method !== 'POST' || JSON.stringify(c.request) === JSON.stringify(body)));
  if (!hit) return new Response(JSON.stringify({ message: `not recorded: ${url}` }), { status: 500 });
  return new Response(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body), { status: hit.status, headers: hit.headers });
};

// Reads the public profile page, which is the only place that shows the tiers GitHub really awarded.
// Node only: browsers cannot read github.com pages from another site (CORS).

import { parseProfileAchievements } from './core.mjs';

export async function fetchEarned(login, { fetchImpl } = {}) {
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; github-achievements-tracker)', Accept: 'text/html' };
  const res = await doFetch(`https://github.com/${encodeURIComponent(login)}?tab=achievements`, { headers });
  if (res.status === 404) {
    // GitHub answers 404 on the tab when there is nothing to show. Make sure the account exists.
    const home = await doFetch(`https://github.com/${encodeURIComponent(login)}`, { headers });
    if (!home.ok) throw new Error(`profile: HTTP ${home.status}`);
    const parsed = parseProfileAchievements(await home.text());
    return { ...parsed, hiddenOrNone: !parsed.found };
  }
  if (!res.ok) throw new Error(`profile: HTTP ${res.status}`);
  const parsed = parseProfileAchievements(await res.text());
  return { ...parsed, hiddenOrNone: !parsed.found };
}

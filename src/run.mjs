// One call that does everything the Action and the CLI need: numbers, profile tiers, report and notes.

import { createClient } from './github.mjs';
import { collectStats } from './collect.mjs';
import { fetchEarned } from './profile.mjs';
import { buildReport } from './core.mjs';
import { reportNotes } from './render.mjs';

export async function runReport(login, { token = '', fetchImpl, previous = null, maxPrLookups } = {}) {
  const client = createClient({ token, fetchImpl });
  const stats = await collectStats(client, login, { maxPrLookups });

  // A failed source keeps its last known value, so one bad day never wipes progress.
  if (previous && previous.counts) {
    for (const [k, v] of Object.entries(stats.counts)) {
      if (v == null && stats.errors[k] && previous.counts[k] != null) {
        stats.counts[k] = previous.counts[k];
        stats.errors[k] = `${stats.errors[k]} Kept the last known value.`;
      }
    }
  }

  let earned = null;
  let profileError = null;
  try {
    const profile = await fetchEarned(stats.login, { fetchImpl });
    earned = profile.earned;
    stats.profileHiddenOrNone = profile.hiddenOrNone;
  } catch (e) {
    profileError = e.message;
    if (previous && previous.earned) earned = previous.earned;
  }
  stats.earned = earned;
  if (profileError) stats.errors.profile = profileError;
  const report = buildReport(stats, earned);
  const notes = reportNotes(stats, report);
  const stableNotes = reportNotes(stats, report, { includeErrors: false });
  if (profileError) notes.unshift(earned ? 'Could not read the profile page this time, so the tiers are from the last run.' : 'Could not read the profile page, so tiers are estimated from the counts.');
  return { stats, report, notes, stableNotes };
}

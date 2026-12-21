// Turns a report (see buildReport in core.mjs) into an SVG card, a Markdown table, a README block
// and plain terminal text. Pure functions, used by the Action, the CLI and the web page.

import { tierLabel, nextStep } from './core.mjs';
import { prettyName, OTHER_ACHIEVEMENTS } from './achievements.mjs';

export const MARKER_START = '<!-- ACHIEVEMENTS:START -->';
export const MARKER_END = '<!-- ACHIEVEMENTS:END -->';
export const HOME = 'https://github.com/Claniel/github-achievements-tracker';

const THEMES = {
  dark: {
    bg: '#0d1117', border: '#30363d', text: '#e6edf3', muted: '#9198a1', track: '#262c36',
    metals: ['#3fb950', '#F9BFA7', '#E1E4E4', '#FAE57E'], empty: '#30363d', wait: '#d29922',
  },
  light: {
    bg: '#ffffff', border: '#d1d9e0', text: '#1f2328', muted: '#59636e', track: '#eef1f4',
    metals: ['#1a7f37', '#c2734c', '#8c959f', '#c99a06'], empty: '#d1d9e0', wait: '#9a6700',
  },
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif";

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function progressText(r) {
  if (r.tiers.length === 1) return r.tier ? '1 / 1' : r.status === 'unknown' ? 'Not seen' : '0 / 1';
  if (r.count == null) return r.tier ? tierLabel(r) : 'Unknown';
  if (r.maxed) return `${r.count.toLocaleString('en-US')}`;
  return `${r.count.toLocaleString('en-US')} / ${r.next.toLocaleString('en-US')}`;
}

/** The SVG card. theme: 'dark' | 'light'. */
export function renderCard(report, theme = 'dark') {
  const t = THEMES[theme] || THEMES.dark;
  const W = 800;
  const rowH = 52;
  const top = 132;
  const H = top + report.rows.length * rowH + 44;
  const p = [];
  const title = `GitHub achievements of @${report.login}: ${report.tiersDone} of ${report.totalTiers} tiers`;
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t">`);
  p.push(`<title id="t">${esc(title)}</title>`);
  p.push(`<style>text{font-family:${FONT}}</style>`);
  p.push(`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="${t.bg}" stroke="${t.border}"/>`);
  p.push(`<text x="28" y="48" font-size="22" font-weight="700" fill="${t.text}">GitHub achievements</text>`);
  p.push(`<text x="28" y="74" font-size="14" fill="${t.muted}">@${esc(report.login)}${report.estimated ? ' (estimated from public data)' : ''}</text>`);
  p.push(`<text x="${W - 28}" y="50" text-anchor="end" font-size="30" font-weight="700" fill="${t.text}">${report.tiersDone}<tspan font-size="16" font-weight="400" fill="${t.muted}"> of ${report.totalTiers} tiers</tspan></text>`);

  // One strip with a segment per tier: the whole collection at a glance.
  const stripX = 28;
  const stripW = W - 56;
  const gap = 3;
  const segs = report.rows.flatMap((r) => r.tiers.map((_, i) => ({ lit: i < r.tier, tier: i, single: r.tiers.length === 1 })));
  const segW = (stripW - gap * (segs.length - 1)) / segs.length;
  segs.forEach((s, i) => {
    const color = s.lit ? (s.single ? t.metals[0] : t.metals[s.tier]) : t.empty;
    p.push(`<rect x="${(stripX + i * (segW + gap)).toFixed(1)}" y="94" width="${segW.toFixed(1)}" height="8" rx="2" fill="${color}"${s.lit ? '' : ' fill-opacity="0.6"'}/>`);
  });

  report.rows.forEach((r, i) => {
    const y = top + i * rowH;
    p.push(`<text x="28" y="${y + 18}" font-size="15" font-weight="600" fill="${t.text}">${esc(r.name)}</text>`);
    p.push(`<text x="28" y="${y + 37}" font-size="12" fill="${t.muted}">${esc(tierLabel(r))}</text>`);
    // tier pips
    r.tiers.forEach((_, k) => {
      const lit = k < r.tier;
      const color = r.tiers.length === 1 ? t.metals[0] : t.metals[k];
      p.push(`<circle cx="${214 + k * 18}" cy="${y + 13}" r="6" fill="${lit ? color : 'none'}" stroke="${lit ? color : t.empty}" stroke-width="1.5"/>`);
    });
    const barX = 300;
    const barW = 260;
    p.push(`<rect x="${barX}" y="${y + 8}" width="${barW}" height="10" rx="5" fill="${t.track}"/>`);
    const target = r.maxed ? r.tiers.length - 1 : Math.min(r.tiers.length - 1, r.waiting ? r.shownTier : r.tier);
    const color = r.tiers.length === 1 ? t.metals[0] : t.metals[target];
    if (r.share > 0) p.push(`<rect x="${barX}" y="${y + 8}" width="${Math.max(10, Math.round(barW * r.share))}" height="10" rx="5" fill="${color}"/>`);
    p.push(`<text x="${W - 28}" y="${y + 18}" text-anchor="end" font-size="14" font-weight="600" fill="${t.text}">${esc(progressText(r))}</text>`);
    const step = nextStep(r);
    p.push(`<text x="${barX}" y="${y + 37}" font-size="12" fill="${r.waiting ? t.wait : t.muted}">${esc(step)}</text>`);
  });

  const foot = H - 18;
  p.push(`<text x="28" y="${foot}" font-size="11" fill="${t.muted}">Counts use public data. Tiers come from the profile${report.estimated ? ' when it can be read' : ''}.</text>`);
  p.push(`<text x="${W - 28}" y="${foot}" text-anchor="end" font-size="11" fill="${t.muted}">github-achievements-tracker</text>`);
  p.push('</svg>');
  return `${p.join('\n')}\n`;
}

const MEDAL = ['', '', '🥉 ', '🥈 ', '🥇 '];

/** A Markdown table, one row per achievement. */
export function renderTable(report) {
  const lines = ['| Achievement | Tier | Progress | Next step |', '| --- | --- | --- | --- |'];
  for (const r of report.rows) {
    const tier = r.tiers.length === 1 ? (r.tier ? '✅ Earned' : 'Not yet') : `${MEDAL[r.tier] || ''}${tierLabel(r)}`;
    lines.push(`| **${r.name}** | ${tier} | ${progressText(r)} | ${nextStep(r)} |`);
  }
  return lines.join('\n');
}

/** The block that goes between the markers in a README. */
export function renderReadmeBlock(report, { cardDark, cardLight, table = true, card = true, notes = [] } = {}) {
  const out = [MARKER_START];
  if (card) {
    out.push('<picture>');
    out.push(`  <source media="(prefers-color-scheme: dark)" srcset="${cardDark}">`);
    out.push(`  <img alt="GitHub achievements of @${esc(report.login)}: ${report.tiersDone} of ${report.totalTiers} tiers" src="${cardLight}" width="100%">`);
    out.push('</picture>');
    out.push('');
  }
  if (table) {
    out.push(renderTable(report));
    out.push('');
  }
  const extra = report.extras.map((slug) => prettyName(slug));
  if (extra.length) out.push(`Also earned: ${extra.join(', ')}.`, '');
  for (const n of notes) out.push(`> ${n}`, '');
  out.push(`<sub>Updated by <a href="${HOME}">github-achievements-tracker</a>. Counts use public data only.</sub>`);
  out.push(MARKER_END);
  return out.join('\n');
}

/**
 * Puts the block between the markers. If the markers are missing, the block is appended at the end.
 * Returns { text, appended }.
 */
export function replaceBetweenMarkers(readme, block) {
  const src = String(readme ?? '');
  const a = src.indexOf(MARKER_START);
  const b = src.indexOf(MARKER_END, a + 1);
  if (a !== -1 && b !== -1) return { text: src.slice(0, a) + block + src.slice(b + MARKER_END.length), appended: false };
  const sep = src.length === 0 ? '' : src.endsWith('\n\n') ? '' : src.endsWith('\n') ? '\n' : '\n\n';
  return { text: `${src}${sep}${block}\n`, appended: true };
}

/** Plain text for terminals. color: use ANSI colors. */
export function renderText(report, { color = false, notes = [] } = {}) {
  const c = (code, s) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
  const metal = ['32', '38;5;216', '37', '33'];
  const out = [];
  out.push(c('1', `GitHub achievements of @${report.login}`) + c('2', `  ${report.tiersDone} of ${report.totalTiers} tiers${report.estimated ? ' (estimated)' : ''}`));
  out.push('');
  const nameW = Math.max(...report.rows.map((r) => r.name.length));
  for (const r of report.rows) {
    const width = 20;
    const filled = Math.round(width * r.share);
    const target = r.maxed ? r.tiers.length - 1 : Math.min(r.tiers.length - 1, r.waiting ? r.shownTier : r.tier);
    const barColor = r.tiers.length === 1 ? metal[0] : metal[target];
    const bar = c(barColor, '█'.repeat(filled)) + c('2', '░'.repeat(width - filled));
    const label = tierLabel(r).padEnd(10);
    const prog = progressText(r).padEnd(12);
    const step = nextStep(r);
    out.push(`  ${r.name.padEnd(nameW)}  ${label}  ${bar}  ${prog}  ${r.waiting ? c('33', step) : c('2', step)}`);
  }
  const extra = report.extras.map((slug) => `${prettyName(slug)}${OTHER_ACHIEVEMENTS[slug] ? ` (${OTHER_ACHIEVEMENTS[slug].kind})` : ''}`);
  if (extra.length) out.push('', `  Also earned: ${extra.join(', ')}`);
  if (notes.length) {
    out.push('');
    for (const n of notes) out.push(c('2', `  ${n}`));
  }
  return `${out.join('\n')}\n`;
}

/** Explanations worth showing next to a report, built from collected stats. */
export function reportNotes(stats, report, { includeErrors = true } = {}) {
  const notes = [];
  const e = stats.errors || {};
  const ev = stats.evidence || {};
  const pair = ev.pair;
  if (pair) {
    if (pair.notChecked > 0) notes.push(`Pair Extraordinaire: ${pair.notChecked} co-authored commit${pair.notChecked === 1 ? ' was' : 's were'} not matched to a pull request (lookup limit), so that count is an estimate.`);
    if (pair.broken > 0) notes.push(`Pair Extraordinaire: ${pair.broken} commit${pair.broken === 1 ? '' : 's'} name you in a trailer GitHub cannot use (wrong noreply ID, old style address or a broken line). Check one with the "Why didn't I get it?" checker.`);
    if (pair.possible > 0) notes.push(`Pair Extraordinaire: ${pair.possible} commit${pair.possible === 1 ? '' : 's'} use your name with an email that public data cannot tie to you. They count only if that email is verified on your account.`);
  }
  const gb = ev.galaxyBrain;
  if (gb && gb.communityAfterCutoff > 0) notes.push(`Galaxy Brain: ${gb.communityAfterCutoff} accepted answer${gb.communityAfterCutoff === 1 ? ' is' : 's are'} in GitHub's Community forum after February 6, 2024, and no longer count.`);
  if (includeErrors && e.galaxyBrain) notes.push(`Galaxy Brain: ${e.galaxyBrain}`);
  for (const [k, v] of Object.entries(includeErrors ? e : {})) {
    if (k === 'galaxyBrain' || k === 'publicSponsor' || k === 'profile') continue;
    notes.push(`${prettyName({ pullShark: 'pull-shark', starstruck: 'starstruck', pair: 'pair-extraordinaire', quickdraw: 'quickdraw', yolo: 'yolo' }[k] || k)}: could not read (${v}).`);
  }
  if (report && report.rows.some((r) => r.waiting)) notes.push('Some tiers are reached but not shown yet. GitHub can take days to award them, see https://github.com/orgs/community/discussions/203416');
  if (report && report.rows.some((r) => r.ahead)) notes.push('GitHub shows a higher tier than public data explains. That usually means private contributions count for you, which this tool cannot see.');
  return notes;
}

// The web page. Everything runs in the browser against api.github.com; there is no server.
import { createClient } from './lib/github.mjs';
import { collectStats } from './lib/collect.mjs';
import { checkUrl } from './lib/checks.mjs';
import { buildReport, nextStep, tierLabel, cleanLogin } from './lib/core.mjs';
import { reportNotes } from './lib/render.mjs';

const $ = (sel) => document.querySelector(sel);
const TOKEN_KEY = 'gat-token';

/** Tiny element builder. Text is always set with textContent, never as HTML. */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const link = (href, text) => h('a', { href, rel: 'noopener' }, text);

function token() {
  return $('#token').value.trim();
}

function setupToken() {
  const saved = localStorage.getItem(TOKEN_KEY);
  if (saved) {
    $('#token').value = saved;
    $('#remember').checked = true;
  }
  const sync = () => {
    if ($('#remember').checked && token()) localStorage.setItem(TOKEN_KEY, token());
    else localStorage.removeItem(TOKEN_KEY);
  };
  $('#token').addEventListener('change', sync);
  $('#remember').addEventListener('change', sync);
  $('#forget').addEventListener('click', () => {
    $('#token').value = '';
    $('#remember').checked = false;
    localStorage.removeItem(TOKEN_KEY);
  });
}

function setParams(params) {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
  }
  window.history.replaceState(null, '', url);
}

// ---------- progress ----------

function evidenceLink(row) {
  const ev = row.evidence;
  if (!ev) return null;
  if (row.slug === 'pull-shark' && ev.link) return link(ev.link, 'See them');
  if (row.slug === 'starstruck' && ev.link) return link(ev.link, ev.repo);
  if (row.slug === 'pair-extraordinaire' && ev.samples && ev.samples[0]) return link(ev.samples[0].link, 'Latest one');
  if ((row.slug === 'quickdraw' || row.slug === 'yolo') && ev.link) return link(ev.link, 'Found one');
  if (row.slug === 'galaxy-brain' && ev.topRepos && ev.topRepos[0]) return link(`https://github.com/${ev.topRepos[0].repo}/discussions`, ev.topRepos[0].repo);
  return null;
}

function countText(row) {
  if (row.tiers.length === 1) return row.tier ? 'Likely earned' : row.needsToken ? 'Needs a token' : 'Not seen yet';
  if (row.count == null) return row.needsToken ? 'Needs a token' : 'Unknown';
  if (row.maxed) return row.count.toLocaleString('en-US');
  return `${row.count.toLocaleString('en-US')} / ${row.next.toLocaleString('en-US')}`;
}

function renderProgress(stats, report, notes, rate) {
  const out = $('#result');
  out.replaceChildren();
  const login = stats.login;
  out.append(h('div', { class: 'who' },
    stats.user.avatar_url ? h('img', { src: `${stats.user.avatar_url}${stats.user.avatar_url.includes('?') ? '&' : '?'}s=112`, alt: '', width: 56, height: 56 }) : null,
    h('div', {}, h('h2', {}, `@${login}`), link(`https://github.com/${login}?tab=achievements`, 'Achievements on the profile')),
    h('div', { class: 'total' }, `${report.tiersDone} of ${report.totalTiers}`, h('small', {}, 'tiers, estimated'))));
  out.append(h('p', { class: 'estimate' },
    'Tiers here are estimated from public counts, because browsers cannot read github.com profile pages. Compare with your profile: if it shows less, the ',
    link('#checker', 'checker'), ' can tell you why. The GitHub Action and the command line tool read your real tiers.'));

  const list = h('ul', { class: 'case', 'aria-label': 'Achievement progress' });
  for (const row of report.rows) {
    const coins = h('span', { class: 'coins', 'aria-label': `${tierLabel(row)}` },
      row.tiers.map((_, k) => h('span', { class: `coin t${row.tiers.length === 1 ? 0 : k}${k < row.tier ? ' lit' : ''}`, title: row.tiers.length === 1 ? 'Earned' : `${['Default', 'x2 Bronze', 'x3 Silver', 'x4 Gold'][k]} at ${row.tiers[k].toLocaleString('en-US')}` })));
    const target = row.maxed ? row.tiers.length - 1 : Math.min(row.tiers.length - 1, row.tier);
    const fill = row.tiers.length === 1 ? 0 : target;
    const pct = Math.round(row.share * 100);
    const bar = h('span', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': `${row.name} progress to the next tier` },
      h('span', { class: `fill-${fill}`, style: `width:${pct}%` }));
    const ev = evidenceLink(row);
    list.append(h('li', { 'data-slug': row.slug },
      h('span', { class: 'name' }, row.name, h('small', {}, tierLabel(row))),
      coins,
      bar,
      h('span', { class: 'count' }, countText(row)),
      h('span', { class: 'how' }, row.how),
      h('span', { class: 'step' }, nextStep(row), ev)));
  }
  out.append(list);
  if (notes.length) out.append(h('ul', { class: 'notes' }, notes.map((n) => h('li', {}, n))));
  if (rate && rate.core) {
    out.append(h('p', { class: 'rate' }, `GitHub API requests left this hour: ${rate.core.remaining} of ${rate.core.limit}.${token() ? '' : ' Add a token for more.'}`));
  }
}

async function showProgress(raw) {
  const out = $('#result');
  const login = cleanLogin(raw);
  if (!login) {
    out.replaceChildren(h('p', { class: 'error' }, 'That is not a valid GitHub username. Use letters, numbers and single dashes.'));
    return;
  }
  $('#login').value = login;
  if (!$('#check-user').value) $('#check-user').value = login;
  setParams({ user: login });
  const btn = $('#go');
  btn.disabled = true;
  out.replaceChildren(h('p', { class: 'status' }, `Reading public data for @${login}. This takes a few seconds.`));
  try {
    const client = createClient({ token: token() });
    const stats = await collectStats(client, login);
    const report = buildReport(stats, null);
    renderProgress(stats, report, reportNotes(stats, report), client.rate);
  } catch (e) {
    out.replaceChildren(h('p', { class: 'error' }, e.status === 404 ? `There is no GitHub account called "${login}".` : e.message));
  } finally {
    btn.disabled = false;
  }
}

// ---------- checker ----------

const MARK = { pass: '✓', fail: '✗', warn: '!', info: 'i', unknown: '?' };
const WORD = { pass: 'Counts', fail: 'Does not count', warn: 'Probably', unknown: 'Unclear' };

function renderCheck(result) {
  const out = $('#check-result');
  out.replaceChildren();
  out.append(h('p', { class: 'subject' }, link(result.link, result.title)));
  const meta = [result.meta?.repo, result.meta?.method ? `merged with ${{ merge: 'a merge commit', squash: 'squash and merge', rebase: 'rebase and merge' }[result.meta.method]}` : null, result.user ? `checked for @${result.user}` : 'no username given'].filter(Boolean).join(', ');
  out.append(h('p', { class: 'meta' }, meta));
  if (result.note) out.append(h('p', { class: 'meta' }, result.note));
  for (const s of result.sections) {
    out.append(h('section', { class: 'verdict', 'data-slug': s.slug, 'data-verdict': s.verdict },
      h('header', {}, h('h3', {}, s.name), h('span', { class: `pill ${s.verdict}` }, WORD[s.verdict] || s.verdict), h('span', { class: 'sum' }, s.summary)),
      h('ul', {}, s.checks.map((c) => h('li', { 'data-check': c.id, 'data-status': c.status },
        h('span', { class: `mark ${c.status}`, 'aria-label': c.status }, MARK[c.status]),
        h('span', { class: 'lbl' }, c.label),
        h('span', { class: 'det' }, c.detail || '', c.link && c.status !== 'pass' ? [' ', link(c.link, 'Learn more')] : null))))));
  }
}

async function runCheck(url, who) {
  const out = $('#check-result');
  const login = who ? cleanLogin(who) : '';
  if (who && !login) {
    out.replaceChildren(h('p', { class: 'error' }, 'That is not a valid GitHub username.'));
    return;
  }
  setParams({ check: url, as: login });
  const btn = $('#check-go');
  btn.disabled = true;
  out.replaceChildren(h('p', { class: 'status' }, 'Checking.'));
  try {
    renderCheck(await checkUrl(createClient({ token: token() }), url, { login }));
  } catch (e) {
    out.replaceChildren(h('p', { class: 'error' }, e.message));
  } finally {
    btn.disabled = false;
  }
}

// ---------- wiring ----------

setupToken();
$('#user-form').addEventListener('submit', (e) => {
  e.preventDefault();
  showProgress($('#login').value);
});
$('#check-form').addEventListener('submit', (e) => {
  e.preventDefault();
  runCheck($('#check-url').value.trim(), $('#check-user').value.trim());
});

const params = new URL(window.location.href).searchParams;
if (params.get('check')) {
  $('#check-url').value = params.get('check');
  if (params.get('as')) $('#check-user').value = params.get('as');
  runCheck(params.get('check'), params.get('as') || '');
  $('#checker').scrollIntoView();
}
if (params.get('user')) {
  $('#login').value = params.get('user');
  showProgress(params.get('user'));
}

// The GitHub Action: updates an achievements card and progress table in a README.
// No dependencies; runs on the node24 runtime that GitHub provides.

import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { runReport } from '../src/run.mjs';
import { renderCard, renderReadmeBlock, replaceBetweenMarkers, renderTable } from '../src/render.mjs';

const input = (name, fallback = '') => {
  const v = process.env[`INPUT_${name.toUpperCase()}`];
  return v == null || v.trim() === '' ? fallback : v.trim();
};
const bool = (name, fallback) => {
  const v = input(name, String(fallback)).toLowerCase();
  return v === 'true' || v === 'yes' || v === '1';
};
const log = (s) => process.stdout.write(`${s}\n`);
const warn = (s) => process.stdout.write(`::warning::${String(s).replace(/\r?\n/g, ' ')}\n`);
const fail = (s) => {
  process.stdout.write(`::error::${String(s).replace(/\r?\n/g, ' ')}\n`);
  process.exit(1);
};
const setOutput = (k, v) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
};

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Keeps only what describes progress, so the state file changes only when progress changes. */
function stateOf(stats) {
  return { login: stats.login, counts: stats.counts, earned: stats.earned };
}

export async function main() {
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const login = input('username', process.env.GITHUB_REPOSITORY_OWNER || '');
  if (!login) fail('Set the "username" input.');
  const token = input('token', process.env.GITHUB_TOKEN || '');
  if (token) log(`::add-mask::${token}`);
  const readmePath = resolve(workspace, input('readme', 'README.md'));
  const outDir = resolve(workspace, input('output-dir', 'achievements'));
  const inside = (p) => p === workspace || p.startsWith(workspace + sep);
  if (!inside(readmePath) || !inside(outDir)) fail('"readme" and "output-dir" must be inside the repository.');
  const showCard = bool('card', true);
  const showTable = bool('table', true);
  const doCommit = bool('commit', true);
  const message = input('commit-message', 'Update GitHub achievements progress');

  const stateFile = join(outDir, 'achievements.json');
  let previous = null;
  if (existsSync(stateFile)) {
    try {
      previous = JSON.parse(readFileSync(stateFile, 'utf8'));
    } catch {
      warn('Could not read the old achievements.json, starting fresh.');
    }
  }

  let result;
  try {
    result = await runReport(login, { token, previous: previous && previous.login?.toLowerCase() === login.toLowerCase() ? previous : null });
  } catch (e) {
    fail(e.status === 404 ? `There is no GitHub account called "${login}".` : `Could not read GitHub: ${e.message}`);
  }
  const { stats, report, notes, stableNotes } = result;
  for (const [k, v] of Object.entries(stats.errors)) warn(`${k}: ${v}`);

  mkdirSync(outDir, { recursive: true });
  const darkPath = join(outDir, 'achievements-dark.svg');
  const lightPath = join(outDir, 'achievements-light.svg');
  let contentChanged = false;
  const put = (file, content) => {
    const old = existsSync(file) ? readFileSync(file, 'utf8') : null;
    if (old === content) return;
    writeFileSync(file, content);
    contentChanged = true;
  };
  const state = stateOf(stats);
  const sameAsBefore = previous && JSON.stringify(stateOf(previous)) === JSON.stringify(state);
  const since = sameAsBefore && previous.since ? previous.since : new Date().toISOString().slice(0, 10);
  put(stateFile, `${JSON.stringify({ ...state, since }, null, 2)}\n`);
  if (showCard) {
    put(darkPath, renderCard(report, 'dark'));
    put(lightPath, renderCard(report, 'light'));
  }

  const rel = (p) => relative(dirname(readmePath), p).split(sep).join('/');
  const block = renderReadmeBlock(report, { cardDark: rel(darkPath), cardLight: rel(lightPath), table: showTable, card: showCard, notes: stableNotes });
  const before = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : '';
  const { text, appended } = replaceBetweenMarkers(before, block);
  if (appended) log(`No ${'<!-- ACHIEVEMENTS:START -->'} marker found, so the section was added at the end of ${relative(workspace, readmePath)}.`);
  put(readmePath, text);

  log(`@${report.login}: ${report.tiersDone} of ${report.totalTiers} tiers`);
  for (const r of report.rows) log(`  ${r.name}: tier ${r.tier}${r.count != null ? `, count ${r.count}` : ''}${r.waiting ? ' (reached, not shown yet)' : ''}`);
  for (const n of notes) log(`  note: ${n}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### GitHub achievements of @${report.login}: ${report.tiersDone} of ${report.totalTiers} tiers\n\n${renderTable(report)}\n\n${notes.map((n) => `> ${n}\n`).join('\n')}\n`);
  }

  const files = [stateFile, readmePath, ...(showCard ? [darkPath, lightPath] : [])].map((f) => relative(workspace, f));
  let isRepo = true;
  try {
    git(workspace, 'rev-parse', '--is-inside-work-tree');
  } catch {
    isRepo = false;
  }
  setOutput('changed', String(contentChanged));
  setOutput('tiers', String(report.tiersDone));
  setOutput('total-tiers', String(report.totalTiers));
  setOutput('json', relative(workspace, stateFile));

  if (!doCommit || !isRepo) {
    log(contentChanged ? 'Files updated. Not committing (commit is false or this is not a git checkout).' : 'Nothing changed.');
    return;
  }
  // Commit whatever differs from the last commit, which also picks up files from an earlier run without commit.
  if (!git(workspace, 'status', '--porcelain', '--', ...files)) {
    log('Nothing changed, no commit.');
    return;
  }
  const who = ['-c', `user.name=${input('committer-name', 'github-actions[bot]')}`, '-c', `user.email=${input('committer-email', '41898282+github-actions[bot]@users.noreply.github.com')}`];
  git(workspace, 'add', '--', ...files);
  git(workspace, ...who, 'commit', '-m', message, '--', ...files);
  const branch = git(workspace, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (branch === 'HEAD') {
    warn('Detached HEAD (for example a pull request run): committed locally but not pushed.');
    return;
  }
  try {
    git(workspace, 'push', 'origin', `HEAD:${branch}`);
  } catch {
    // Someone pushed meanwhile: replay our commit on top and try once more.
    git(workspace, ...who, 'pull', '--rebase', 'origin', branch);
    git(workspace, 'push', 'origin', `HEAD:${branch}`);
  }
  log(`Committed and pushed to ${branch}.`);
}

main().catch((e) => fail(e.stack || e.message));

// Runs the real Action entry point offline: recorded API answers, a recorded profile page,
// a temporary git repository with a local "origin" to push to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const mock = fileURLToPath(new URL('../mock-fetch.mjs', import.meta.url));

function run(workspace, inputs = {}) {
  const out = join(workspace, '..', `out-${Math.random().toString(36).slice(2)}`);
  writeFileSync(out, '');
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME || tmpdir(),
    GITHUB_WORKSPACE: workspace,
    GITHUB_REPOSITORY_OWNER: 'Claniel',
    GITHUB_OUTPUT: out,
    MOCK_FIXTURE: join(root, 'tests/fixtures/collect-claniel-token.json'),
    MOCK_PROFILE: join(root, 'tests/fixtures/profile-claniel.html'),
    INPUT_TOKEN: 'test-token',
    ...Object.fromEntries(Object.entries(inputs).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, v])),
  };
  const stdout = execFileSync(process.execPath, ['--import', mock, join(root, 'action/index.mjs')], { env, encoding: 'utf8' });
  const outputs = Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').filter(Boolean).map((l) => l.split('=')));
  return { stdout, outputs };
}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

test('the Action writes the cards and the table, commits once, and stays quiet when nothing changed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gat-'));
  const origin = join(dir, 'origin.git');
  const ws = join(dir, 'ws');
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, ws);
  writeFileSync(join(ws, 'README.md'), '# Hi there\n\n<!-- ACHIEVEMENTS:START -->\n<!-- ACHIEVEMENTS:END -->\n\nThanks for visiting.\n');
  git(ws, 'add', 'README.md');
  git(ws, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'init');
  git(ws, 'push', '-q', 'origin', 'HEAD:main');

  const first = run(ws);
  assert.equal(first.outputs.changed, 'true');
  assert.equal(first.outputs.tiers, '5');
  assert.equal(first.outputs['total-tiers'], '19');
  const readme = readFileSync(join(ws, 'README.md'), 'utf8');
  assert.match(readme, /^# Hi there\n\n<!-- ACHIEVEMENTS:START -->\n<picture>/);
  assert.match(readme, /srcset="achievements\/achievements-dark\.svg"/);
  assert.match(readme, /\| \*\*Pull Shark\*\* \| 🥉 x2 Bronze \| 46 \/ 128 \|/);
  assert.match(readme, /\| \*\*Pair Extraordinaire\*\* \| Not yet \| 1 \/ 1 \| Reached\. Waiting for GitHub to show it \|/);
  assert.match(readme, /Thanks for visiting\.\n$/);
  assert.ok(existsSync(join(ws, 'achievements/achievements-dark.svg')));
  assert.ok(existsSync(join(ws, 'achievements/achievements-light.svg')));
  const state = JSON.parse(readFileSync(join(ws, 'achievements/achievements.json'), 'utf8'));
  assert.equal(state.counts.pullShark, 46);
  assert.equal(state.earned['pull-shark'], 2);
  assert.equal(git(ws, 'log', '-1', '--format=%s %an'), 'Update GitHub achievements progress github-actions[bot]');
  assert.equal(git(origin, 'log', '-1', '--format=%s', 'main'), 'Update GitHub achievements progress');

  const second = run(ws);
  assert.equal(second.outputs.changed, 'false');
  assert.match(second.stdout, /Nothing changed, no commit/);
  assert.equal(git(ws, 'rev-list', '--count', 'HEAD'), '2');
});

test('the Action can only write files and respects card and table switches', () => {
  const ws = mkdtempSync(join(tmpdir(), 'gat-plain-'));
  writeFileSync(join(ws, 'PROFILE.md'), '# Me\n');
  const r = run(ws, { readme: 'PROFILE.md', 'output-dir': 'docs/badges', card: 'false', commit: 'false' });
  assert.equal(r.outputs.changed, 'true');
  const text = readFileSync(join(ws, 'PROFILE.md'), 'utf8');
  assert.match(text, /^# Me\n\n<!-- ACHIEVEMENTS:START -->\n\| Achievement \|/);
  assert.doesNotMatch(text, /<picture>/);
  assert.ok(!existsSync(join(ws, 'docs/badges/achievements-dark.svg')));
  assert.ok(existsSync(join(ws, 'docs/badges/achievements.json')));
});

test('the Action refuses paths outside the repository', () => {
  const ws = mkdtempSync(join(tmpdir(), 'gat-bad-'));
  assert.throws(() => run(ws, { readme: '../elsewhere.md', commit: 'false' }), (e) => /::error::"readme" and "output-dir" must be inside the repository/.test(e.stdout));
});

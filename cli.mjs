#!/usr/bin/env node
// github-achievements-tracker: your GitHub achievement progress in the terminal.
//   npx github:Claniel/github-achievements-tracker <username>
//   npx github:Claniel/github-achievements-tracker check <pull request, issue, commit or discussion link> [--user <username>]
// A token is optional: set GITHUB_TOKEN or GH_TOKEN for higher limits and Galaxy Brain counts.

import { runReport } from './src/run.mjs';
import { renderText } from './src/render.mjs';
import { checkUrl } from './src/checks.mjs';
import { createClient } from './src/github.mjs';
import { cleanLogin } from './src/core.mjs';

const HELP = `Usage:
  github-achievements-tracker <username> [--json]
  github-achievements-tracker check <link> [--user <username>] [--json]

Shows your progress toward every GitHub achievement tier, and explains why a badge
did not show up for a pull request, issue, commit or discussion.

Options:
  --user <name>   whose badge to check (for "check")
  --json          print JSON instead of text
  --no-color      plain text
  -h, --help      this help

Environment:
  GITHUB_TOKEN or GH_TOKEN   optional token. Raises the rate limit and lets the tool
                             count Galaxy Brain answers (GitHub only offers those through GraphQL).
`;

function parseArgs(argv) {
  const out = { _: [], json: false, color: process.stdout.isTTY && !process.env.NO_COLOR, user: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--no-color') out.color = false;
    else if (a === '-h' || a === '--help') out.help = true;
    else if (a === '--user' || a === '-u') out.user = argv[++i] || '';
    else if (a.startsWith('--user=')) out.user = a.slice(7);
    else out._.push(a);
  }
  return out;
}

const ICON = { pass: '✔', fail: '✘', warn: '!', info: 'i', unknown: '?' };
const COLOR = { pass: '32', fail: '31', warn: '33', info: '36', unknown: '35' };

function printCheck(result, color) {
  const c = (code, s) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
  const lines = [c('1', result.title), c('2', result.link)];
  if (result.note) lines.push(c('2', result.note));
  for (const s of result.sections) {
    lines.push('', `${c(COLOR[s.verdict], ICON[s.verdict])} ${c('1', s.name)}: ${s.summary}`);
    for (const k of s.checks) {
      lines.push(`   ${c(COLOR[k.status], ICON[k.status])} ${k.label}`);
      if (k.detail) lines.push(c('2', `     ${k.detail}`));
      if (k.link && k.status !== 'pass') lines.push(c('2', `     ${k.link}`));
    }
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  if (args.help || args._.length === 0) {
    process.stdout.write(HELP);
    return args.help ? 0 : 1;
  }
  if (args._[0] === 'check') {
    const link = args._[1];
    if (!link) {
      process.stderr.write('Give a link, for example: check https://github.com/owner/repo/pull/123 --user yourname\n');
      return 1;
    }
    const login = args.user ? cleanLogin(args.user) : '';
    if (args.user && !login) {
      process.stderr.write(`"${args.user}" is not a valid GitHub username.\n`);
      return 1;
    }
    const result = await checkUrl(createClient({ token }), link, { login });
    process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : printCheck(result, args.color));
    // The first section is the main badge for that kind of link (Pair Extraordinaire for pull requests).
    return result.sections[0] && result.sections[0].verdict === 'fail' ? 2 : 0;
  }
  const login = cleanLogin(args._[0]);
  if (!login) {
    process.stderr.write(`"${args._[0]}" is not a valid GitHub username.\n`);
    return 1;
  }
  const { stats, report, notes } = await runReport(login, { token });
  if (args.json) process.stdout.write(`${JSON.stringify({ report, stats, notes }, null, 2)}\n`);
  else process.stdout.write(renderText(report, { color: args.color, notes }));
  return 0;
}

main().then((code) => { process.exitCode = code; }, (e) => {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
});

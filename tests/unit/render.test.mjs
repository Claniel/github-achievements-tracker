import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../../src/core.mjs';
import { renderCard, renderTable, renderReadmeBlock, replaceBetweenMarkers, renderText, reportNotes, MARKER_START, MARKER_END } from '../../src/render.mjs';

const report = buildReport({ login: 'mona', counts: { pullShark: 46, starstruck: 2, pair: 1, galaxyBrain: 1, quickdraw: 'likely', yolo: 'likely', publicSponsor: 'likely' } },
  { 'pull-shark': 2, quickdraw: 1, yolo: 1, 'public-sponsor': 1 });

function balanced(svg) {
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    const [, close, name, self] = m;
    if (self) continue;
    if (close) {
      if (stack.pop() !== name) return false;
    } else stack.push(name);
  }
  return stack.length === 0;
}

test('the SVG card is well formed in both themes and says what it shows', () => {
  for (const theme of ['dark', 'light']) {
    const svg = renderCard(report, theme);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(balanced(svg), `${theme} card has unbalanced tags`);
    assert.match(svg, /<title id="t">GitHub achievements of @mona: 5 of 19 tiers<\/title>/);
    assert.match(svg, /Pair Extraordinaire/);
    assert.match(svg, /Reached\. Waiting for GitHub to show it/);
    assert.doesNotMatch(svg, /undefined|NaN/);
  }
  assert.notEqual(renderCard(report, 'dark'), renderCard(report, 'light'));
});

test('the card escapes text', () => {
  const r = buildReport({ login: 'a<b', counts: {} }, {});
  assert.doesNotMatch(renderCard(r), /@a<b/);
  assert.match(renderCard(r), /@a&lt;b/);
});

test('the Markdown table has one row per achievement', () => {
  const md = renderTable(report);
  const lines = md.split('\n');
  assert.equal(lines.length, 2 + 7);
  assert.match(md, /\| \*\*Pull Shark\*\* \| 🥉 x2 Bronze \| 46 \/ 128 \| 82 more merged pull requests to x3 Silver \|/);
  assert.match(md, /\| \*\*YOLO\*\* \| ✅ Earned \| 1 \/ 1 \| Done \|/);
  assert.match(md, /1 more accepted answer to unlock/);
});

test('the README block uses a picture element for dark and light', () => {
  const block = renderReadmeBlock(report, { cardDark: 'achievements/achievements-dark.svg', cardLight: 'achievements/achievements-light.svg' });
  assert.ok(block.startsWith(MARKER_START));
  assert.ok(block.endsWith(MARKER_END));
  assert.match(block, /<source media="\(prefers-color-scheme: dark\)" srcset="achievements\/achievements-dark.svg">/);
  assert.match(block, /src="achievements\/achievements-light.svg"/);
  const noCard = renderReadmeBlock(report, { card: false });
  assert.doesNotMatch(noCard, /<picture>/);
});

test('replaceBetweenMarkers replaces only the marked part and is stable', () => {
  const readme = `# Hi\n\n${MARKER_START}\nold\n${MARKER_END}\n\nBye\n`;
  const block = `${MARKER_START}\nnew\n${MARKER_END}`;
  const once = replaceBetweenMarkers(readme, block);
  assert.equal(once.appended, false);
  assert.equal(once.text, `# Hi\n\n${block}\n\nBye\n`);
  assert.equal(replaceBetweenMarkers(once.text, block).text, once.text);
});

test('replaceBetweenMarkers appends when the markers are missing', () => {
  const r = replaceBetweenMarkers('# Hi\n', 'BLOCK');
  assert.equal(r.appended, true);
  assert.equal(r.text, '# Hi\n\nBLOCK\n');
  assert.equal(replaceBetweenMarkers('', 'BLOCK').text, 'BLOCK\n');
});

test('terminal text works with and without colors', () => {
  const plain = renderText(report);
  assert.match(plain, /GitHub achievements of @mona {2}5 of 19 tiers/);
  assert.doesNotMatch(plain, /\u001b\[/);
  assert.match(renderText(report, { color: true }), /\u001b\[/);
});

test('notes explain partial counts, broken trailers, the Community change and waiting tiers', () => {
  const stats = {
    counts: {},
    errors: { yolo: 'boom' },
    evidence: { pair: { notChecked: 2, broken: 1, possible: 3 }, galaxyBrain: { communityAfterCutoff: 4 } },
  };
  const notes = reportNotes(stats, report);
  assert.ok(notes.some((n) => n.includes('2 co-authored commits were not matched')));
  assert.ok(notes.some((n) => n.includes('1 commit name you in a trailer GitHub cannot use')));
  assert.ok(notes.some((n) => n.includes('3 commits use your name')));
  assert.ok(notes.some((n) => n.includes('4 accepted answers are in GitHub\'s Community forum after February 6, 2024')));
  assert.ok(notes.some((n) => n.startsWith('YOLO: could not read')));
  assert.ok(notes.some((n) => n.includes('Waiting') || n.includes('not shown yet')));
  assert.ok(!reportNotes(stats, report, { includeErrors: false }).some((n) => n.includes('could not read')));
});

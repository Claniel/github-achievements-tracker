// Puts the web page together in _site/: the page, the shared modules from src/, and the demo images.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = new URL('_site/', root);
rmSync(out, { recursive: true, force: true });
mkdirSync(new URL('lib/', out), { recursive: true });
cpSync(new URL('site/', root), out, { recursive: true });
for (const f of ['achievements.mjs', 'core.mjs', 'github.mjs', 'collect.mjs', 'checks.mjs', 'render.mjs']) {
  cpSync(new URL(`src/${f}`, root), new URL(`lib/${f}`, out));
}
if (existsSync(new URL('docs/demo/', root))) cpSync(new URL('docs/demo/', root), new URL('demo/', out), { recursive: true });
if (existsSync(new URL('docs/social-preview.png', root))) cpSync(new URL('docs/social-preview.png', root), new URL('social-preview.png', out));
console.log('Site built in _site/');

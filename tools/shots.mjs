// Screenshot runner for Sunset Coast Grand Prix (headed Firefox + Xvfb).
// Serves game/ first (node serve.ts --port 8901), then for each shot in
// shots.json: loads the page, waits until the game flags __shotReady and
// lets the race run a little longer, and saves a JPEG into screenshots/.
// Exits non-zero if the page reports any console/page error.
// The playwright import resolves from the pw-test node_modules on this
// machine (ln -s ~/workspace/pw-test/node_modules tools/node_modules).
import { firefox } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const entry = path.resolve(here, '..');
const shots = JSON.parse(readFileSync(path.join(entry, 'shots.json'), 'utf8'));
const port = Number(process.argv[2] ?? 8901);

const browser = await firefox.launch({
  headless: false,
  firefoxUserPrefs: {
    'webgl.force-enabled': true,
    'webgl.software-webgl': true,
    'gfx.webrender.software': true,
  },
  env: { ...process.env, LIBGL_ALWAYS_SOFTWARE: '1', GALLIUM_DRIVER: 'llvmpipe', MOZ_DISABLE_CONTENT_SANDBOX: '1' },
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
for (const shot of shots) {
  await page.goto(`http://127.0.0.1:${port}/index.html${shot.query}`, { waitUntil: 'load', timeout: 30000 });
  try {
    await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  } catch { errors.push(`shot ${shot.name}: __shotReady never fired`); }
  await page.waitForTimeout(shot.waitMs ?? 900);
  const out = path.join(entry, 'screenshots', shot.name);
  await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
  console.log('shot', shot.name);
}
console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
if (errors.length) process.exit(1);

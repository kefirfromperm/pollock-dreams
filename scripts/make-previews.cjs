#!/usr/bin/env node
// Render the gallery previews on the front page: paint each endless painting
// for a while on a virtual clock and save its canvas as a JPEG, untitled.
//
//   node scripts/make-previews.cjs [--seconds S] [--only page.html]
//
// Needs playwright-core (NODE_PATH) and chromium; WebGL paintings are drawn
// by its software GPU (SwiftShader).
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map(s => s.trim().split(/\s+/)).map(([k, v]) => [k, v]));
const seconds = Number(args.seconds ?? 40);
const width = 800, height = 1000, root = path.resolve(__dirname, '..');
const PAINTINGS = [
  { page: 'pollock-dreams.html', seed: 7, out: 'previews/pollock-dreams.jpg' },
  { page: 'rectangle-dreams.html', seed: 23, out: 'previews/rectangle-dreams.jpg' },
  // slower to fill the canvas, so painted for longer
  { page: 'pour-dreams.html', seed: 5, out: 'previews/pour-dreams.jpg', webgl: true, seconds: 150 },
  // peeled for long enough to show a few coats
  { page: 'the-wall.html', seed: 5, out: 'previews/the-wall.jpg', webgl: true, seconds: 720 },
  // a minute of ours: holes grown, their wells red about them
  { page: 'black-holes.html', seed: 5, out: 'previews/black-holes.jpg', webgl: true, seconds: 60 },
  // the same at any moment: a few seconds of trembling
  { page: 'soap-bubble.html', seed: 5, out: 'previews/soap-bubble.jpg', webgl: true, seconds: 5 },
  // the town of its Open Graph image, in the morning sun (its seed and hour the page's own)
  { page: 'roman-town.html', seed: 5, out: 'previews/roman-town.jpg', webgl: true, seconds: 1,
    query: 'seed=5&time=2026-06-21T10:00' },
  // dragged for five minutes, coat over coat
  { page: 'squeegee-dreams.html', seed: 23, out: 'previews/squeegee-dreams.jpg', seconds: 300 },
].filter(p => !args.only || p.page === args.only);
const browserPath = ['/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome']
  .find(p => fs.existsSync(p));

(async () => {
  const browsers = {};
  const browser = webgl => browsers[webgl] ??= chromium.launch({ executablePath: browserPath,
    args: webgl ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu'] });
  fs.mkdirSync(path.join(root, 'previews'), { recursive: true });
  for (const { page: name, seed, out, webgl = false, seconds: s = seconds, query = '' } of PAINTINGS) {
    const page = await (await browser(webgl)).newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    // the project's files on a made-up origin, nothing else (no analytics)
    await page.route(/^https?:/, r => {
      const u = new URL(r.request().url());
      if (u.host !== 'preview.local') return r.abort();
      const file = path.join(root, decodeURIComponent(u.pathname));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return r.fulfill({ status: 404 });
      r.fulfill({ body: fs.readFileSync(file) });
    });
    // the painting, its time and randomness under our control
    await page.addInitScript(({ seed, width, height }) => {
      let a = seed;
      Math.random = () => { // mulberry32
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
      let now = 0, queue = [];
      performance.now = () => now;
      window.requestAnimationFrame = f => queue.push(f);
      Object.defineProperty(screen, 'width', { get: () => width });
      Object.defineProperty(screen, 'height', { get: () => height });
      window.__run = (ms, step) => {
        for (let t = 0; t < ms; t += step) {
          now += step;
          const q = queue; queue = [];
          q.forEach(f => f(now));
        }
        // the painting as a whole, where it is more than its canvas (The Wall's flakes)
        return (window.snapshot?.() ?? document.getElementById('c')).toDataURL('image/jpeg', 0.85).slice(23);
      };
    }, { seed, width, height });
    await page.goto(`http://preview.local/${name}${query ? '?' + query : ''}`);
    const jpeg = await page.evaluate(ms => window.__run(ms, 1000 / 30), s * 1000);
    fs.writeFileSync(path.join(root, out), Buffer.from(jpeg, 'base64'));
    await page.close();
    console.log(out);
  }
  for (const b of Object.values(browsers)) await (await b).close();
})().catch(e => { console.error(e); process.exit(1); });

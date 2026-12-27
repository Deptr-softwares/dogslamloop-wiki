// The nightly banner job (scripts/fetch-banners.js), the real script, run in a folder of
// its own with the network replaced, so a test can write and the repo is never touched.
// Its ROOT is the folder above it, which is why copying it is enough.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// Where this run finds Playwright: the copied job has no node_modules of its own.
const MODULES = path.join(path.dirname(require.resolve('playwright/package.json')), '..');

// In the job's page: after a seek the video has no picture until a frame was shown.
function framesComeLate() {
  const video = HTMLVideoElement.prototype;
  const time = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
  const waiting = new WeakSet();
  Object.defineProperty(video, 'currentTime', { get: time.get, set(value) { waiting.add(this); time.set.call(this, value); } });
  const shown = video.requestVideoFrameCallback;
  video.requestVideoFrameCallback = function (done) {
    return shown.call(this, (...said) => { waiting.delete(this); done(...said); });
  };
  const canvas = OffscreenCanvasRenderingContext2D.prototype;
  const draw = canvas.drawImage;
  canvas.drawImage = function (what, ...where) { if (!waiting.has(what)) draw.call(this, what, ...where); };
}

/**
 * rows: what page_data answers. previous: last night's banners.json. files: names already
 * in medias/banners, each holding "old <name>". served: name -> bytes the store answers
 * with; any other name gets a small WebP that needs no browser, and one with "flaky" in
 * it fails. rushed: the run's clock jumps five minutes every time the job looks at it.
 * lateFrames: a video draws nothing after a seek until its new frame has been shown, as on
 * a slow machine.
 */
function mirrorFolder({ rows, previous, files, served = {}, rushed = false, lateFrames = false }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'banner-mirror-'));
  const at = (...p) => path.join(tmp, ...p);
  for (const dir of ['scripts', 'data', 'js/utility', 'medias/banners', 'served']) fs.mkdirSync(at(dir), { recursive: true });
  for (const f of ['fetch-banners.js', 'shrink-to-webp.js', 'animate-to-webp.js']) fs.copyFileSync(path.join(ROOT, 'scripts', f), at('scripts', f));
  // The Overview lines are stripped with the site's own tag list.
  fs.copyFileSync(path.join(ROOT, 'js', 'utility', 'character_tabs.js'), at('js', 'utility', 'character_tabs.js'));
  if (previous) fs.writeFileSync(at('data', 'banners.json'), JSON.stringify(previous));
  for (const f of files || []) fs.writeFileSync(at('medias', 'banners', f), `old ${f}`);
  const serve = (name, bytes) => fs.writeFileSync(at('served', name), bytes);
  Object.entries(served).forEach(([name, bytes]) => serve(name, bytes));
  fs.writeFileSync(at('fake-network.js'), `
    const fs = require('fs'), path = require('path'), crypto = require('crypto');
    const rows = ${JSON.stringify(rows)};
    globalThis.fetch = async (url, { method = 'GET' } = {}) => {
      if (url.includes('/rest/v1/page_data')) return { ok: true, status: 200, json: async () => rows };
      const name = path.basename(url);
      fs.appendFileSync(path.join(__dirname, 'asked.txt'), method + ' ' + name + '\\n');
      if (url.includes('flaky')) throw new Error('socket hang up');
      const own = path.join(__dirname, 'served', name);
      // RIFF....WEBP and small, so it needs no browser.
      const bytes = fs.existsSync(own) ? fs.readFileSync(own) : Buffer.from('RIFF0000WEBPnew ' + url);
      const etag = '"' + crypto.createHash('md5').update(bytes).digest('hex') + '"';
      return { ok: true, status: 200, headers: new Headers({ etag }), arrayBuffer: async () => new Uint8Array(bytes).buffer };
    };
    if (${lateFrames}) {
      const { chromium } = require('playwright');
      const launch = chromium.launch.bind(chromium);
      chromium.launch = async (...how) => {
        const browser = await launch(...how);
        const newPage = browser.newPage.bind(browser);
        browser.newPage = async (...what) => {
          const page = await newPage(...what);
          await page.addInitScript(${framesComeLate});
          return page;
        };
        return browser;
      };
    }
    if (${rushed}) {
      const now = Date.now.bind(Date);
      let ahead = 0;
      Date.now = () => now() + (new Error().stack.split('\\n')[2].includes('fetch-banners.js') ? ahead += 5 * 60 * 1000 : ahead);
    }`);
  const file = (f) => path.join(tmp, 'medias', 'banners', f);
  return {
    at,
    serve,
    run: (flag = '--write') => spawnSync(process.execPath, ['--require', at('fake-network.js'), at('scripts', 'fetch-banners.js'), flag],
      { cwd: tmp, encoding: 'utf8', env: { ...process.env, NODE_PATH: MODULES } }),
    // What the store was asked for since the last time this was read, as "GET a.webp".
    asked: () => {
      const log = at('asked.txt');
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
      fs.rmSync(log, { force: true });
      return lines;
    },
    bytes: (f) => fs.readFileSync(file(f)),
    file: (f) => fs.existsSync(file(f)) ? fs.readFileSync(file(f), 'utf8') : null,
    manifest: () => fs.readFileSync(at('data', 'banners.json'), 'utf8'),
    done: () => fs.rmSync(tmp, { recursive: true, force: true }),
  };
}

module.exports = { mirrorFolder };

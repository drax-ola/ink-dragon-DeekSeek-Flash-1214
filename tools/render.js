#!/usr/bin/env node
// Offline render tool for 《墨龙》: static server + headless Chrome (Metal WebGL2) + WebCodecs.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 8777;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp4': 'video/mp4' };

function serve(){
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (req.method === 'POST' && (u.pathname === '/save' || u.pathname === '/save-chunk')) {
        const name = (u.searchParams.get('name') || 'out.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
        const dest = path.join(ROOT, 'out', name);
        const first = u.searchParams.get('first') !== '0';
        const chunked = u.pathname === '/save-chunk';
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          if (chunked) {
            if (first) fs.writeFileSync(dest, Buffer.concat(chunks));
            else fs.appendFileSync(dest, Buffer.concat(chunks));
          } else {
            fs.writeFileSync(dest, Buffer.concat(chunks));
          }
          res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('saved:' + dest);
        });
        return;
      }
      let p = decodeURIComponent(u.pathname);
      if (p === '/') p = '/index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    srv.listen(PORT, '127.0.0.1', () => resolve(srv));
  });
}

async function openPage(w, h, extra = [], query = ''){
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-zero-copy', '--disable-gpu-sandbox',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio', ...extra]
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on('console', m => { const s = m.text(); if (!s.includes('uniforms:')) console.log('PAGE:', s); });
  page.on('pageerror', e => console.log('PAGEERR:', e.message));
  await page.goto(`http://127.0.0.1:${PORT}/index.html?w=${w}&h=${h}${query ? '&' + query : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true || window.__bootError', null, { timeout: 120000 });
  const err = await page.evaluate('window.__bootError || null');
  if (err) { await browser.close(); throw new Error('boot failed: ' + err); }
  return { browser, page };
}

async function getStills(times, w, h, outPrefix, type = 'image/png', quality = 0.94, query = ''){
  fs.mkdirSync(path.dirname(outPrefix), { recursive: true });
  const { browser, page } = await openPage(w, h, [], query);
  const outs = [];
  for (const t of times) {
    const t0 = Date.now();
    const url = await page.evaluate(([t, type, q]) => window.MLApp.snapshot(t, type, q), [t, type, quality]);
    const base64 = url.slice(url.indexOf(',') + 1);
    const ext = type === 'image/png' ? 'png' : 'jpg';
    const name = `${outPrefix}${Number(t).toFixed(2).replace('.', '_')}.${ext}`;
    fs.writeFileSync(name, Buffer.from(base64, 'base64'));
    outs.push(name);
    console.log(`still t=${t} -> ${name} (${Date.now() - t0} ms)`);
  }
  await browser.close();
}

async function runVideo(opts){
  const { w, h, start, end, fps, bitrate, name, codec, latency, batch, query } = opts;
  const { browser, page } = await openPage(w, h, [], query || '');
  const total = end - start;
  await page.evaluate(([w, h, start, end, fps, bitrate, codec, latency]) => window.MLApp.beginExport({ width: w, height: h, total: end - start, fps, bitrate, codec, latency }), [w, h, start, end, fps, bitrate, codec, latency]);
  const B = batch || 30;
  const t0 = Date.now();
  let last = null;
  for (let i = start; i < end; i += B) {
    const e = Math.min(end, i + B);
    const stats = await page.evaluate(([a, b]) => window.MLApp.exportRange(a, b), [i, e]);
    last = stats;
    const el = (Date.now() - t0) / 1000;
    const done = e - start;
    console.log(`frame ${e}/${end} (${(done / total * 100).toFixed(1)}%) chunks=${stats.chunks} bytes=${(stats.bytes / 1e6).toFixed(1)}MB elapsed=${el.toFixed(1)}s speed=${(done / el).toFixed(2)}fps err=${JSON.stringify(stats.errors)}`);
  }
  let info = null;
  try {
    info = await page.evaluate(([n]) => window.MLApp.finishExport(n), [name]);
    console.log('FINISH', info);
  } catch (e) {
    const dest = path.join(ROOT, 'out', name);
    const ok = fs.existsSync(dest) && fs.statSync(dest).size > 100000;
    console.log('FINISH transport warning:', e.message, 'fileSaved=', ok, fs.existsSync(dest) ? fs.statSync(dest).size : 0);
    if (!ok) throw e;
  }
  await browser.close();
}

function parseArgs(argv){
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { a[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
    else a._.push(argv[i]);
  }
  return a;
}

(async () => {
  const a = parseArgs(process.argv.slice(2));
  const cmd = a._[0];
  const srv = await serve();
  try {
    if (cmd === 'stills') {
      const times = String(a.times).split(',').map(Number);
      await getStills(times, +(a.w || 1280), +(a.h || 720), a.out || 'preview/f_', a.type || 'image/jpeg', +(a.q || 0.93), a.query || '');
    } else if (cmd === 'still') {
      await getStills([+a.t], +(a.w || 1920), +(a.h || 1080), (a.out ? String(a.out).replace(/\.[a-z]+$/, '') : 'preview/still_'), a.type || 'image/png', +(a.q || 0.95), a.query || '');
    } else if (cmd === 'video') {
      const fps = +(a.fps || 60);
      await runVideo({ w: +(a.w || 1280), h: +(a.h || 720), start: +(a.start || 0), end: +(a.end || 1200), fps, bitrate: +(a.bitrate || 20e6), name: a.name || 'draft.mp4', codec: a.codec || 'avc1.640033', latency: a.latency || 'realtime', batch: +(a.batch || 30), query: a.query || '' });
    } else {
      console.log('usage: render.js stills --times 1,2 --w 1920 --h 1080 --out preview/f_ | video --w 3840 --h 2160 --start 0 --end 1200 --fps 60 --bitrate 60000000 --name final.mp4');
    }
  } finally {
    srv.close();
  }
})().catch(e => { console.error(e.stack || e); process.exit(1); });

// node load.mjs : everything the first visit downloads. Text is counted gzipped, as a normal server sends it; pictures, fonts and GLB as they are.
import { gzipSync } from 'node:zlib'; import { chromium } from 'playwright'; import { server } from './serve.mjs';
await new Promise(r => server.listen(0, '127.0.0.1', r)); const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try { const p = await br.newPage({ viewport: { width: 1440, height: 900 } }), R = [];
  p.on('response', r => R.push((async () => { const f = new URL(r.url()).pathname, b = await r.body(); return [f, /\.(js|mjs|css|html|json|hdr)$|\/$/.test(f) ? gzipSync(b).length : b.length]; })().catch(() => ['?', 0])));
  await p.goto(`http://127.0.0.1:${server.address().port}/preview/`); await p.waitForSelector('body[data-dressed]', { timeout: 60000 }); await p.waitForTimeout(500);
  const by = {}; for (const [f, n] of await Promise.all(R)) { const k = f.includes('/node_modules/') ? 'three.js' : f.includes('/glb/') ? f.split('/').pop() : f.includes('/fonts/') ? 'fonts' : 'page code'; by[k] = (by[k] ?? 0) + n; }
  for (const [k, n] of Object.entries(by)) console.log(k, Math.round(n / 1024), 'KB'); const sum = f => Math.round(Object.entries(by).filter(([k]) => f(k)).reduce((a, [, n]) => a + n, 0) / 1024), extra = k => /^(skin|hair)_/.test(k); console.log('FIRST PICTURE', sum(k => !extra(k)), 'KB; then the skins and hair of the people in the hall', sum(extra), 'KB; TOTAL', sum(() => true), 'KB of 4096');
} finally { await br.close(); server.close(); }

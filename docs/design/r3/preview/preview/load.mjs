// node load.mjs : everything the first visit downloads. Text is counted gzipped, as a normal server sends it; pictures, fonts and GLB as they are.
import { gzipSync } from 'node:zlib'; import { chromium } from 'playwright'; import { server } from './serve.mjs';
await new Promise(r => server.listen(0, '127.0.0.1', r)); const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try { const p = await br.newPage({ viewport: { width: 1440, height: 900 } }), R = [];
  p.on('response', r => R.push((async () => { const f = new URL(r.url()).pathname, b = await r.body(); return [f, /\.(js|mjs|css|html|json|hdr)$|\/$/.test(f) ? gzipSync(b).length : b.length]; })().catch(() => ['?', 0])));
  await p.goto(`http://127.0.0.1:${server.address().port}/preview/`); await p.waitForSelector('body[data-ready]', { timeout: 60000 }); await p.waitForTimeout(500);
  const by = {}; for (const [f, n] of await Promise.all(R)) { const k = f.includes('/node_modules/') ? 'three.js' : f.includes('/glb/') ? f.split('/').pop() : f.includes('/fonts/') ? 'fonts' : 'page code'; by[k] = (by[k] ?? 0) + n; }
  for (const [k, n] of Object.entries(by)) console.log(k, Math.round(n / 1024), 'KB'); console.log('TOTAL', Math.round(Object.values(by).reduce((a, b) => a + b) / 1024), 'KB of 4096', R.length, 'files');
} finally { await br.close(); server.close(); }

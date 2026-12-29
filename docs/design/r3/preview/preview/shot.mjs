// node shot.mjs out.png "query" [w] [h] : one screenshot from real Chromium on the GPU, plus measured numbers
import { chromium } from 'playwright'; import { server } from './serve.mjs';
const [out, query = '', w = 1440, h = 900] = process.argv.slice(2);
await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/preview/?${query}`;
const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const p = await br.newPage({ viewport: { width: +w, height: +h } }); const bytes = {}, seen = new Set();
  p.on('console', m => { const k = m.text().slice(0, 60); if (!seen.has(k)) seen.add(k), console.log('[page]', m.type(), m.text().slice(0, 300)); }); p.on('pageerror', e => console.log('[error]', e.message.slice(0, 500)));
  p.on('response', async r => { try { const f = new URL(r.url()).pathname; bytes[f] = (await r.body()).length; } catch {} });
  await p.goto(url); await p.waitForSelector('body[data-dressed]', { timeout: 60000 }); if (process.env.DO) await p.evaluate(process.env.DO); await p.waitForTimeout(400); await p.screenshot({ path: out });
  const i = await p.evaluate(() => { const r = nexus.renderer; r.info.reset(); const s = r.shadowMap.autoUpdate; r.render(nexus.scene, nexus.camera); const all = { ...r.info.render }; r.shadowMap.autoUpdate = false; r.info.reset(); r.render(nexus.scene, nexus.camera); const main = { ...r.info.render }; r.shadowMap.autoUpdate = s; return { calls: all.calls, tris: all.triangles, callsNoShadow: main.calls, trisNoShadow: main.triangles, tex: r.info.memory.textures }; });
  if (process.env.STATS) console.log((await p.evaluate(() => { const o = []; nexus.scene.traverse(m => { if (m.isMesh) { const n = m.isInstancedMesh ? m.count : 1, t = (m.geometry.index?.count ?? 0) / 3; o.push([m.name, n, t, n * t, m.castShadow ? 'cast' : '']); } }); return o.sort((a, b) => b[3] - a[3]); })).map(r => r.join(' ')).join('\n'));
  const assets = Object.entries(bytes).filter(([f]) => f.includes('/glb/')); console.log(JSON.stringify({ ...i, assetKB: Math.round(assets.reduce((a, [, n]) => a + n, 0) / 1024), files: Object.fromEntries(assets.map(([f, n]) => [f.split('/').pop(), Math.round(n / 1024)])) }));
} finally { await br.close(); server.close(); }

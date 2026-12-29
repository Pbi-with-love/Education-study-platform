// node budget.mjs : worst triangles and draw calls while walking the whole hall, laptop and phone. Shadow pass included.
import { chromium } from 'playwright'; import { server } from './serve.mjs';
await new Promise(r => server.listen(0, '127.0.0.1', r)); const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try { for (const [n, w, h] of [['laptop', 1440, 900], ['phone', 375, 812]]) {
  const p = await br.newPage({ viewport: { width: w, height: h } }); await p.goto(`http://127.0.0.1:${server.address().port}/preview/?ui=0&still${process.argv[2] ?? ""}`); await p.waitForSelector('body[data-dressed]', { timeout: 60000 });
  console.log(n, JSON.stringify(await p.evaluate(async () => { const S = nexus, r = S.renderer, R = []; S.stop(); const one = (tag) => { S.setCam(S.want()); S.frame(); R.push([r.info.render.triangles, r.info.render.calls, tag]); };
    for (let y = -10; y <= 10; y += 1.5) for (const x of [-1.2, 0, 1.2]) for (let a = 0; a < 8; a++) { if (!S.nav.free(x, y)) continue; S.me.root.position.set(x, 0, -y); S.view.yaw = a * Math.PI / 4; one([x, y, a * 45]); }
    const n = R.length, by = i => [...R].sort((a, b) => b[i] - a[i])[0]; const hall = { samples: n, tris: by(0), calls: by(1) }; R.length = 0; for (const t of Object.keys(S.P.tables)) { S.seatNow(t); one(t); } return { hall, tables: { tris: by(0), calls: by(1) } }; })));  await p.close();
} } finally { await br.close(); server.close(); }

// node ev.mjs "query" w h "js expression" : one value from the running page
import { chromium } from 'playwright'; import { server } from './serve.mjs';
const [query, w, h, js] = process.argv.slice(2); await new Promise(r => server.listen(0, '127.0.0.1', r)); const br = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try { const p = await br.newPage({ viewport: { width: +w, height: +h } }); p.on('pageerror', e => console.log('[error]', e.message)); await p.goto(`http://127.0.0.1:${server.address().port}/preview/?${query}`); await p.waitForSelector('body[data-dressed]', { timeout: 60000 }); console.log(JSON.stringify(await p.evaluate(js))); } finally { await br.close(); server.close(); }

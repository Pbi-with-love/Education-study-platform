// Static server for the preview, local only. node serve.mjs [port]
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
export const server = http.createServer(async (q, s) => {
  const f = path.join(root, path.normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname))); if (!f.startsWith(root)) return s.writeHead(403).end();
  try { const b = await readFile(f.endsWith('/') ? f + 'index.html' : f); s.writeHead(200, { 'content-type': T[path.extname(f)] ?? (f.endsWith('/') ? 'text/html' : 'application/octet-stream'), 'cache-control': 'no-store' }).end(b); } catch { s.writeHead(404).end(); }
});
if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(+(process.argv[2] ?? 4173), '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}/preview/`));

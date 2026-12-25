// Minimal static server for the game, local machine only.
import http from 'node:http';
import { exec } from 'node:child_process';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url)), port = Number(process.argv[2]) || 8779, url = `http://localhost:${port}/`;
const open = () => { if (process.argv.includes('--open')) exec(`start "" "${url}"`); };
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
http.createServer((q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, path.normalize(p)); let s;
  if (!f.startsWith(root + path.sep)) { r.writeHead(403).end(); return; }
  try { s = statSync(f); if (!s.isFile()) throw 0; } catch { r.writeHead(404).end('not found'); return; }
  const tag = `"${s.size}-${Math.round(s.mtimeMs)}"`, h = { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Content-Length': s.size, ETag: tag, 'Cache-Control': 'no-cache' };
  if (q.headers['if-none-match'] === tag) { r.writeHead(304, { ETag: tag }).end(); return; }
  r.writeHead(200, h); createReadStream(f).pipe(r);
}).on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${port} is busy, the game is probably already running: ${url}`); open(); } else throw e;
}).listen(port, '127.0.0.1', () => { console.log(`Kerch Dragon: ${url}\nClose this window to stop the game server.`); open(); });

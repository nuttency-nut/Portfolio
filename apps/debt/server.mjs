import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import debt from './api/debt.js';

const root = dirname(fileURLToPath(import.meta.url));
if (existsSync(join(root, '.env.local'))) loadEnvFile(join(root, '.env.local'));
const types = { '/': ['index.html', 'text/html; charset=utf-8'], '/style.css': ['style.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/model.js': ['model.js', 'text/javascript'], '/icon.svg': ['icon.svg', 'image/svg+xml'], '/robots.txt': ['robots.txt', 'text/plain'] };
for (const name of ['tpbank.png', 'uob.svg', 'lio.svg', 'msb.svg']) types['/assets/banks/' + name] = ['assets/banks/' + name, name.endsWith('.png') ? 'image/png' : 'image/svg+xml'];
types['/cloud.js'] = ['cloud.js', 'text/javascript'];
types['/apple-touch-icon.png'] = ['apple-touch-icon.png', 'image/png'];

export async function serveDebt(req, res, preview = false) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/api/debt') { await debt(req, res); return; }
  const route = types[pathname];
  if (!route || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404).end(); return; }
  try {
    const body = await readFile(join(preview ? resolve(root, '../../dist/_debt') : root, route[0]));
    res.writeHead(200, { 'Content-Type': route[1], 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(500).end('Unable to load app'); }
}

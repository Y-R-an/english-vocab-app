import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', 'dist-static');
const port = Number(process.env.PORT || 5405);
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

const send = (res, status, body, type = 'text/plain; charset=utf-8') => {
  res.writeHead(status, {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': CSP,
  });
  res.end(body);
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.startsWith('/api/')) return send(res, 404, 'not found');
    if (pathname === '/') pathname = '/index.html';
    const subject = pathname.match(/^\/subject\/([^/]+)\/?$/);
    if (subject) pathname = '/subject/' + subject[1] + '/index.html';
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = resolve(root, '.' + pathname);
    if (!file.startsWith(root + '/')) return send(res, 403, 'forbidden');
    const info = await stat(file).catch(() => null);
    if (!info || !info.isFile()) {
      const body = await readFile(resolve(root, '404.html')).catch(() => 'not found');
      return send(res, 404, body, 'text/html; charset=utf-8');
    }
    const body = await readFile(file);
    const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
    const cache = pathname === '/sw.js' ? 'no-cache'
      : pathname.startsWith('/src/data/') ? 'public, max-age=86400'
      : 'no-cache';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Content-Security-Policy': ['/public/ai.html','/public/legal.html'].includes(pathname)
        ? CSP.replace("frame-ancestors 'none'", "frame-ancestors 'self'") : CSP,
    });
    res.end(body);
  } catch (err) {
    send(res, 500, String(err && err.message || err));
  }
}).listen(port, '127.0.0.1', () => console.log('static preview http://127.0.0.1:' + port));

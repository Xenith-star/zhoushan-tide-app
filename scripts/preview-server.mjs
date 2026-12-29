/**
 * 单端口生产预览服务器：同时托管 frontend/dist 静态文件与 backend /api/* 接口
 * 用于本地预览及临时公网隧道分享（避免 Vite dev 校验 Host 与开发模式慢加载）。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest, corsHeaders } from '../backend/src/router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../frontend/dist');
const PORT = Number(process.env.PREVIEW_PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function readBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);

    if (pathname.startsWith('/api/') || pathname === '/api') {
      const method = String(req.method || 'GET').toUpperCase();
      let body;
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        try {
          body = await readBody(req);
        } catch (err) {
          const headers = corsHeaders();
          res.writeHead(413, headers);
          res.end(JSON.stringify({ error: '请求体过大（上限 1MB）' }));
          return;
        }
      }
      const result = await handleRequest({
        method,
        path: pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        headers: req.headers,
        body,
      });
      res.writeHead(result.status, { ...corsHeaders(), ...(result.headers || {}) });
      if (result.body == null) res.end();
      else res.end(JSON.stringify(result.body));
      return;
    }

    // Static file serving from frontend/dist
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(DIST_DIR, rel);
    const safePath = filePath.startsWith(DIST_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()
      ? filePath
      : path.join(DIST_DIR, 'index.html');

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=86400';
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheControl });
    fs.createReadStream(safePath).pipe(res);
  } catch (err) {
    console.error('[preview-server] error:', err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[zhoushan-preview] listening on http://127.0.0.1:${PORT}`);
});

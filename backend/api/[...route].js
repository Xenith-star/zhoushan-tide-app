/**
 * Vercel Serverless Functions 入口（Node.js Runtime）。
 * 文件位置：backend/api/[...route].js，自动接管 /api/* 全部请求。
 * 云端部署时 Root Directory 指向 backend/，无需额外配置。
 */
import { handleRequest, corsHeaders } from '../src/router.js';

function readStreamBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.setEncoding?.('utf8');
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('request body too large'));
        req.destroy?.();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function writeJson(res, status, body, extraHeaders = {}) {
  const headers = { ...corsHeaders(), ...extraHeaders };
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.statusCode = status;
  if (body == null) res.end();
  else res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const query = Object.fromEntries(url.searchParams.entries());

    let body;
    try {
      body = req.body;
    } catch {
      writeJson(res, 400, { error: '请求体必须为合法 JSON' });
      return;
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (body === undefined && (method === 'POST' || method === 'PUT' || method === 'PATCH') && typeof req.on === 'function' && req.readable) {
      try {
        body = await readStreamBody(req);
      } catch (err) {
        if (String(err?.message || '').includes('too large')) {
          writeJson(res, 413, { error: '请求体过大（上限 1MB）' });
          return;
        }
        throw err;
      }
    }

    const result = await handleRequest({
      method,
      path: url.pathname,
      query,
      headers: req.headers || {},
      body,
    });

    writeJson(res, result.status, result.body, result.headers || {});
  } catch (err) {
    console.error('[zhoushan-tide-api] serverless handler error:', err);
    writeJson(res, 500, { error: 'Internal Server Error' });
  }
}

/**
 * 本地 HTTP 服务入口（默认端口 3001）。
 * 运行：node server.js  或  npm.cmd start
 */
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createNodeHandler } from './src/router.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 加载同目录 .env（如存在），不影响已设置的环境变量
const envPath = path.join(__dirname, '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch (err) {
    console.warn(`[zhoushan-tide-api] .env 加载失败（已忽略）: ${err?.message || err}`);
  }
}

export function startServer({ port = Number(process.env.PORT) || 3001, host = process.env.HOST || '' } = {}) {
  const server = http.createServer(createNodeHandler());
  const onListening = () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[zhoushan-tide-api] listening on http://localhost:${actualPort}`);
  };
  if (host) server.listen(port, host, onListening);
  else server.listen(port, onListening);
  return server;
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const server = startServer();
  server.on('error', (err) => {
    console.error(`[zhoushan-tide-api] server error: ${err?.message || err}`);
    process.exitCode = 1;
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
    const t = setTimeout(() => process.exit(0), 1500);
    t.unref?.();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

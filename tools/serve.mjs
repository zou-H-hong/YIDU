// 本地发行版与 Vite 使用相同的站点地址，沿用浏览器中的画布库。
import { createServer } from 'node:http';
import { createReadStream, readdirSync, statSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { readWeb } from './web-reader.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.wasm': 'application/wasm', '.json': 'application/json',
};
// 只按构建产物清单取文件，避免用请求路径直接访问本地文件系统。
const files = new Map();
for (const name of readdirSync(root, { recursive: true })) {
  const file = join(root, name);
  if (statSync(file).isFile()) files.set('/' + name.split(sep).join('/'), file);
}
if (!files.has('/index.html')) throw Error('缺少首页，请重新解压或构建。');

const server = createServer((req, res) => {
  const host = 'localhost:' + server.address().port;
  const fail = code => { res.writeHead(code); res.end(); };
  if (req.headers.host !== host) return fail(403);
  const path = req.url.split('?')[0];
  if (path === '/__canvas/read-web') return readWeb(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405);
  const file = files.get(path === '/' ? '/index.html' : path);
  if (!file) return fail(404);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Type', mime[extname(file)] ?? 'application/octet-stream');
  if (req.method === 'HEAD') return res.end();
  createReadStream(file).on('error', () => {
    if (res.headersSent) res.destroy();
    else fail(500);
  }).pipe(res);
});
server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? '端口已占用。若已读·YIDU 已在运行，请打开 http://localhost:5173/ 。要切换版本，请先关闭旧服务。'
    : error.message);
  process.exitCode = 1;
});
server.listen(Number(process.env.CANVAS_PORT ?? 5173), '127.0.0.1', () => {
  const url = 'http://localhost:' + server.address().port + '/';
  console.log('已读·YIDU  ' + url + '   （按 Ctrl+C 停止）');
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    execFile('cmd.exe', ['/d', '/c', 'start', url], error => {
      if (error) console.log('请在浏览器打开 ' + url);
    });
  }
});

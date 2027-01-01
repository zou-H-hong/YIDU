import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { readWeb } from './web-reader.mjs';

const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml',
  '.woff2':'font/woff2', '.ttf':'font/ttf', '.wasm':'application/wasm',
};
export async function start(root, port = 5173) {
  const files = await JSZip.loadAsync(await readFile(join(root, 'YIDU.pak')));
  if (!files.file('index.html')) throw Error('请完整解压已读·YIDU');
  const server = createServer(async (req, res) => {
    const fail = status => { res.writeHead(status); res.end(); };
    if (req.headers.host !== 'localhost:' + server.address().port) return fail(403);
    const path = req.url.split('?')[0];
    if (path === '/__canvas/read-web') return readWeb(req,res);
    if (!['GET','HEAD'].includes(req.method)) return fail(405);
    const file = files.file(path === '/' ? 'index.html' : path.slice(1));
    if (!file) return fail(404);
    try {
      res.setHeader('Content-Type', types[extname(file.name)] || 'application/octet-stream');
      res.setHeader('Cache-Control','no-cache');
      res.setHeader('X-Content-Type-Options','nosniff');
      res.end(req.method === 'HEAD' ? undefined : await file.async('nodebuffer'));
    } catch { fail(500); }
  });
  await new Promise((resolve,reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
export const address = server => 'http://localhost:' + server.address().port + '/';

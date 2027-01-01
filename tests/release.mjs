// 用解压目录中的运行时、服务和资源启动，避免误测已在运行的开发版。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve, join } from 'node:path';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { launchChrome, connect, freshNavigate } from './cdp.mjs';

if (!process.argv[2]) throw Error('请指定 Windows 发行包的解压目录');
const cwd = resolve(process.argv[2]);
for (const name of ['YIDU.exe', 'YIDU.pak', 'NOTICE.txt']) assert.ok(existsSync(join(cwd, name)), name);
const server = spawn(join(cwd, 'YIDU.exe'), ['--test'], {
  cwd, windowsHide: true,
  stdio: ['ignore', 'pipe', 'inherit'],
});
let chrome;
try {
  const [line] = await Promise.race([
    once(server.stdout, 'data', { signal: AbortSignal.timeout(12000) }),
    once(server, 'exit').then(([code]) => { throw Error('启动失败 ' + code); }),
  ]);
  const url = line.toString().match(/http:\/\/localhost:\d+\//)[0];
  for (const path of ['', 'fonts/reader/song.woff2', 'pdfjs/cmaps/Adobe-GB1-UCS2.bcmap',
    'pdfjs/standard_fonts/LiberationSans-Regular.ttf']) {
    const response = await fetch(url + path);
    assert.equal(response.status, 200, path);
    assert.ok((await response.arrayBuffer()).byteLength > 100);
  }
  assert.equal((await fetch(url + 'tools/serve.mjs')).status, 404);
  assert.equal((await fetch(url + '__canvas/read-web', { method: 'POST' })).status, 403);
  const denied = await fetch(url + '__canvas/read-web', {
    method: 'POST', headers: { Origin: new URL(url).origin, 'X-Canvas-Reader': '1' },
    body: JSON.stringify({ url: 'http://127.0.0.1/' }),
  });
  assert.equal(denied.status, 400);
  assert.match((await denied.json()).error, /公网/);
  console.log('PASS 本地资源、PDF 字体和网页读取边界');
  chrome = await launchChrome();
  const c = await connect(), errors = [];
  c.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.text));
  await freshNavigate(c, url);
  assert.ok(await c.evaluate("!!document.querySelector('.canvas-stage .canvas-dock, .app-root .canvas-dock')"));
  await c.evaluate("document.querySelector('.library-trigger').click()");
  await new Promise(done => setTimeout(done, 300));
  assert.ok(await c.evaluate("document.querySelector('.library-panel').innerText.includes('知识库')"));
  await c.evaluate("document.querySelector('.yidu-example').click()");
  await new Promise(done => setTimeout(done, 700));
  assert.equal(await c.evaluate("document.title"),'已读');
  assert.equal(await c.evaluate("typeof window.__canvasStore"),'undefined');
  assert.equal(await c.evaluate("document.documentElement.dataset.theme"),'paper');
  assert.ok(await c.evaluate("document.body.innerText.includes('差序格局')"));
  assert.deepEqual(errors, []);
  console.log('PASS 便携版首页、画布工具和知识库入口');
} finally {
  chrome?.kill();
  server.kill();
}

import { start, address } from './release-server.mjs';
import { dirname } from 'node:path';
import { execFile } from 'node:child_process';
const test = process.argv.includes('--test');
start(dirname(process.execPath), test ? 0 : 5173).then(server => {
  const url = address(server);
  console.log('已读·YIDU  ' + url + '   Ctrl+C 停止服务');
  if (!test) execFile('cmd.exe', ['/d','/c','start',url], error => {
    if (error) console.log('请在浏览器打开 ' + url);
  });
}).catch(error => {
  console.error(error.code === 'EADDRINUSE' ? '端口已占用，请先关闭旧服务。' : error.message);
  process.exitCode = 1;
  if (!test && process.stdin.isTTY) process.stdin.once('data', () => process.stdin.unref());
});

// 使用真实 Cordis 和 DSH 命令注册表，在临时端口运行解包后的插件。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(resolve('releases/dsh-check/package.json'));
const plugin = await import(pathToFileURL(resolve(process.argv[2], 'index.js')));
const {Context} = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')));
const {CommandRuntime} = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-commands')));
const ctx = new Context();
try {
  await ctx.plugin(CommandRuntime);
  const fiber = ctx.plugin(plugin,{port:0});
  await fiber;
  const cmd = ctx.commands.find({}, 'yidu');
  assert.ok(cmd);
  const call = rawInput=>cmd.handler({rawInput});
  const first = await call('');
  assert.equal(first.kind,'success',first.text);
  const url = first.text.match(/http:\/\/localhost:\d+\//)[0];
  assert.match(await (await fetch(url)).text(), /<title>已读<\/title>/);
  assert.equal((await call('')).text,first.text);
  assert.equal((await call(' stop')).kind,'success');
  await assert.rejects(fetch(url));
  const second = await call('');
  assert.equal(second.kind,'success');
  await fiber.dispose();
  assert.equal(ctx.commands.find({},'yidu'),undefined);
  await assert.rejects(fetch(second.text.match(/http:\/\/localhost:\d+\//)[0]));
  console.log('PASS DSH /yidu 注册、打开、重复调用、停止、重启及卸载');
} finally {await ctx.fiber.dispose()}

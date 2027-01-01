import {launchChrome,connect,freshNavigate,sleep} from './cdp.mjs';
import assert from 'node:assert/strict';
const chrome=await launchChrome();
try {
  const c=await connect(),run=s=>c.evaluate(s);
  const click=async selector=>{await run('document.querySelector('+JSON.stringify(selector)+').click()');await sleep(350)};
  await freshNavigate(c,'http://localhost:5173/');
  assert.equal(await run('document.documentElement.dataset.theme'),'paper');
  assert.equal(await run('document.documentElement.dataset.texture'),'fiber');
  await click('.more-options');await click('[data-mode=parallel]');
  await run("window.__canvasStore.getState().addTextBlock({x:100,y:100})");
  await sleep(900);
  await click('.library-trigger');
  const original=await run("document.querySelector('.library-row.current').dataset.canvasId");
  await click('.yidu-example');
  await sleep(1100);
  await run('document.fonts.ready.then(()=>true)');
  await c.screenshot('tests/shots/yidu.png');
  assert.equal(await run('document.title'),'已读');
  assert.equal(await run('document.documentElement.dataset.theme'),'paper');
  assert.equal(await run("document.querySelectorAll('.text-block').length"),3);
  await c.send('Page.reload');await sleep(1800);
  assert.equal(await run('document.documentElement.dataset.theme'),'paper');
  await click('.library-trigger');
  await click('[data-canvas-id="'+original+'"] .library-open');
  assert.equal(await run('document.documentElement.dataset.theme'),'parallel');
  assert.equal(await run('window.__canvasStore.getState().blocks.length'),1);
  console.log('PASS 已读·YIDU 示例、纸页、重启和返回原画布');
} finally {chrome.kill()}

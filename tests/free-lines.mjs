import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const chrome = await launchChrome();
try {
  const c = await connect();
  const errors = [];
  c.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.text));
  await freshNavigate(c, 'http://localhost:5173/#demo');
  const state = expr => c.evaluate('window.__canvasStore.getState().' + expr);
  const esc = async () => {
    await c.key('keyDown', 'Escape', 'Escape');
    await c.key('keyUp', 'Escape', 'Escape');
    await sleep(70);
  };
  const center = sel => c.evaluate(`(() => {
    const r = document.querySelector('${sel}').getBoundingClientRect();
    return [r.x + r.width/2, r.y + r.height/2];
  })()`);
  const path = () => c.evaluate(`Array.from(document.querySelectorAll('[data-edge-kind]')).at(-1)?.getAttribute('d')`);
  const down = async at => {
    await c.mouse('mouseMoved', ...at, {buttons:0});
    await c.mouse('mousePressed', ...at, {clickCount:1});
  };
  const move = async at => { await c.mouse('mouseMoved', ...at); await sleep(80); };
  const up = async at => { await c.mouse('mouseReleased', ...at, {clickCount:1}); await sleep(100); };
  const preview = () => c.evaluate(`document.querySelector('.edge-preview, .layer-edges path[stroke-dasharray="6 5"]')?.getAttribute('d')`);
  await c.click(195, 190);
  for (const side of ['top','bottom','left','right']) {
    const p = await center('[data-port-block="demo-a"][data-port-side="' + side + '"]');
    const hit = await c.evaluate(`document.elementFromPoint(${p})?.closest('[data-port-side]')?.dataset.portSide`);
    check(results, '选中框可点连接点 ' + side, hit === side, String(hit));
  }
  const pos = await state('blocks[0].pos');
  await down([210,195]);
  await move([278,244]);
  await esc();
  await up([278,244]);
  check(results, 'Esc 取消移动并保留选框', JSON.stringify(pos) === JSON.stringify(await state('blocks[0].pos')) &&
    await state('selection.type') === 'block');
  const port = await center('[data-port-block="demo-a"][data-port-side="right"]');
  await down(port);
  await move([850,520]);
  const before = await preview();
  await up([850,520]);
  check(results, '从框连出时文本框不移动', JSON.stringify(pos) === JSON.stringify(await state('blocks[0].pos')));
  check(results, '框到空白预览与成线一致', !!before && before === await path());
  await state("setSelection({type:'none'})");
  await c.evaluate("window.__connectStore.getState().startFreeReady()");
  await down([930,560]);
  await move([500,560]);
  const free = await preview();
  await up([500,560]);
  check(results, '从右向左预览与成线一致', !!free && free === await path());
  const add = await center('.edge-add-point');
  const del = await center('.edge-delete, .edge-interactive g[style*="pointer"]');
  check(results, '向左画线加点和删除不重合', Math.hypot(add[0]-del[0], add[1]-del[1]) >= 26);
  await c.click(...add);
  await sleep(80);
  const id = await state('edges.at(-1).id');
  await state(`updateEdge('${id}',{label:{text:'标注',t:.5,mode:'midpoint',rotate:false}})`);
  await sleep(60);
  const point = await center('.edge-point');
  await down(point);
  await move([point[0],point[1]+55]);
  check(results, '有线标时节点可拖动', (await center('.edge-point'))[1] > point[1]+45);
  await esc();
  await up([point[0],point[1]+55]);
  check(results, 'Esc 撤回本次节点拖动且保留选线', (await state('selection.type')) === 'edge' &&
    Math.abs((await center('.edge-point'))[1]-point[1]) < 1);
  await down(await center('.edge-endpoint[data-edge-end="from"]'));
  await move([1030,455]);
  const re = await preview();
  await up([1030,455]);
  check(results, '修改起点保留中间节点及方向', !!re && re === await path());
  await c.evaluate("window.__dropFiles([{name:'esc.txt',data:btoa('reader test')}],840,300)");
  await sleep(150);
  await c.dblclick(...await center('[data-book-block]'));
  await sleep(250);
  const reader = () => c.evaluate("!!document.querySelector('.reader-panel')");
  check(results, '阅读面板已打开', await reader());
  await c.click(...await center('.reader-panel [title="书内搜索"]'));
  await sleep(100);
  const hadSearch = await c.evaluate("!!document.querySelector('.reader-pop-search')");
  const prior = JSON.stringify(await state('selection'));
  await esc();
  check(results, 'Esc 只关搜索，保留选框与阅读面板', hadSearch && await reader() &&
    !await c.evaluate("!!document.querySelector('.reader-pop-search')") && prior === JSON.stringify(await state('selection')));
  await c.click(1150,590);
  await c.evaluate("window.__connectStore.getState().startFreeReady()");
  const count = await state('edges.length');
  await down([1080,630]);
  await move([1280,670]);
  await esc();
  await up([1280,670]);
  check(results, 'Esc 仅取消连线，松手不建线，保留阅读面板', await reader() && await state('edges.length') === count);
  if (await reader()) {
    await c.click(...await center('.reader-head button'));
    check(results, '点击 × 关闭阅读面板', !await reader());
  }
  for (const end of [[1070,310], [720,570], [360,440], [1040,760]]) {
    await c.evaluate("window.__connectStore.getState().startFreeReady()");
    await down([1070,570]);
    await move(end);
    const draft = await preview();
    await up(end);
    const ad = await center('.edge-add-point'), de = await center('.edge-delete');
    check(results, '多方向预览一致、控件分离 ' + end, !!draft && draft === await path() &&
      Math.hypot(ad[0]-de[0], ad[1]-de[1]) >= 26);
  }
  check(results, '没有运行时错误', errors.length === 0, errors.join(', '));
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode = 1;
}

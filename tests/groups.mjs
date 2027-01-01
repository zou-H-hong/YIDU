import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [], chrome = await launchChrome();
try {
  const c = await connect();
  const errors = [];
  c.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.text));
  // 此用例校验砚灰纸面，显式选用该皮肤，避免依赖应用的默认皮肤。
  await c.send('Page.addScriptToEvaluateOnNewDocument',{source:"if(location.hostname==='localhost')localStorage.setItem('text-canvas.layout','classic')"});
  await freshNavigate(c, 'http://localhost:5173/#demo');
  const read = expr => c.evaluate('window.__canvasStore.getState().' + expr);
  const step = async () => sleep(100);
  const drag = async (...args) => { await c.drag(...args, 8); await step(); };
  const key = async shift => {
    await c.key('keyDown', 'g','KeyG',shift ? 10 : 2);
    await c.key('keyUp', 'g','KeyG',shift ? 10 : 2);
    await step();
  };
  const center = selector => c.evaluate(`(() => {
    const r = document.querySelector('${selector}')?.getBoundingClientRect();
    return r && [r.x + r.width/2, r.y + r.height/2];
  })()`);
  const initial = await c.evaluate(`(() => {
    const f = getComputedStyle(document.querySelector('.text-block'));
    return [getComputedStyle(document.body).backgroundColor, f.backgroundColor, f.borderStyle];
  })()`);
  check(results,'浅底色、暖白框与虚线', initial.join('|') === 'rgb(242, 241, 240)|rgb(250, 249, 248)|dashed', initial.join('|'));
  const line = await c.evaluate(`(() => {
    const st = window.__canvasStore.getState();
    st.addIcon({kind:'because',pos:{x:540,y:395}});
    const pt = (x,y) => ({target:{type:'point',pos:{x,y}}});
    const side = (blockId,side) => ({target:{type:'block',blockId,side}});
    st.addEdge({from:side('demo-a','right'),to:side('demo-b','left'),directed:true,points:[{x:578,y:200}]});
    st.addEdge({kind:'ai',from:side('demo-a','bottom'),to:side('demo-b','bottom'),directed:true});
    return st.addEdge({from:pt(240,460),to:pt(760,460),directed:true});
  })()`);
  await step();
  const sample = () => c.evaluate(`(() => {
    const path = document.querySelector('[data-edge-id="${line}"] [data-edge-kind]');
    return Array.from({length:31}, (_,i) => {
      const p = path.getPointAtLength(path.getTotalLength()*i/30);
      return [p.x,p.y];
    });
  })()`);
  const before = await sample();
  check(results,'520px 自由线弧高大于 50px', before[15][1] > 510, JSON.stringify(before[15]));
  await c.click(...before[15]);
  await step();
  await c.click(...await center('.edge-add-point'));
  await step();
  const after = await sample();
  const dev = Math.max(...before.map(([x,y],i) => Math.hypot(x-after[i][0],y-after[i][1])));
  check(results,'加节点保留原曲线',dev < .3 && (await read('edges[2].points.length')) === 1, String(dev));
  const select = async () => drag(85,96,1040,610);
  await select();
  const sel = await read('selection');
  check(results,'框选文字、图标与自由线，排除 AI 线',sel.blockIds?.length === 2 && sel.edgeIds?.length === 2 &&
    sel.iconIds?.length === 1 && !sel.edgeIds.includes(await read('edges[1].id')), JSON.stringify(sel));
  const btn = await center('[data-group-action=group]');
  check(results,'群组按钮出现', !!btn);
  await c.click(...btn);
  await step();
  const group = () => read('groups[0]');
  const g = await group();
  check(results,'创建边界包含所有内容',g.x < 140 && g.y < 140 && g.x+g.w > 960 && g.y+g.h > before[15][1],JSON.stringify(g));
  await key(true);
  check(results,'Ctrl+Shift+G 解组保留内容',await read('groups.length') === 0 && await read('blocks.length') === 2);
  await select();
  await key(false);
  check(results,'Ctrl+G 建组',await read('groups.length') === 1);
  const snap = () => read('toCanvasFile()');
  const one = await snap();
  const aiPath = () => c.evaluate(`document.querySelector('[data-edge-kind=ai]').getAttribute('d')`);
  const aiBefore = await aiPath();
  await drag(855,420,915,465);
  const two = await snap();
  check(results,'拖空白移动整组',two.groups[0].x === g.x + 60 && two.blocks[0].pos.x === 200 &&
    two.blocks[1].pos.y === 305 && two.icons[0].attach.pos.x === 600);
  check(results,'绑定端点不重复移动，自由端点与节点移动一次',two.edges[0].points[0].x === 638 &&
    two.edges[2].from.target.pos.y === 505 && two.edges[2].points[0].x === one.edges[2].points[0].x + 60);
  check(results,'AI 数据保持原样，几何跟随',JSON.stringify(one.edges[1])===JSON.stringify(two.edges[1]) && aiBefore !== await aiPath());
  const handle = await center('[data-group-side=right]');
  await drag(...handle,handle[0]+50,handle[1]);
  check(results,'右边调宽仅改变组框', (await group()).w === g.w+50 && await read('blocks[1].pos.x') === 680);
  const h2 = await center('[data-group-side=right]');
  await drag(...h2,740,h2[1]);
  const compact = await group();
  check(results,'组框缩小时保护内容',compact.x + compact.w >= 1020);
  await c.mouse('mouseMoved', 1150,500,{buttons:0});
  await sleep(180);
  await c.screenshot('tests/shots/groups.png');
  const roundTrip = await c.evaluate(`(async () => {
    const { migrateCanvas } = await import('/src/storage/schema.ts');
    const s = window.__canvasStore.getState();
    const file = JSON.parse(JSON.stringify(s.toCanvasFile()));
    const older = migrateCanvas({...file, version:3, groups:undefined});
    s.loadCanvas(migrateCanvas(file));
    return {group:window.__canvasStore.getState().groups[0], old:older.groups};
  })()`);
  check(results,'保存重开保留群组，旧版可读', JSON.stringify(roundTrip.group) === JSON.stringify(compact) && !roundTrip.old.length);
  await step();
  await drag(230,225,260,245);
  check(results,'单独拖组内文字框',await read('blocks[0].pos.x') === 230 && await read('blocks[1].pos.x') === 680 &&
    (await group()).x === compact.x && (await group()).blockIds.length === 2);
  await drag(260,245,260,705);
  check(results,'移出文字框解除组关系，关联线保留',!(await group()).blockIds.includes('demo-a') &&
    (await group()).edgeIds.length === 1 && await read('edges.length') === 3, JSON.stringify(await group()));
  await c.click(...await center('.fold-question'));await step();
  const curve = await sample();
  await drag(...curve[15],curve[15][0],curve[15][1]+135);
  check(results,'自由线可单独拖出', (await group()).edgeIds.length === 0, JSON.stringify(await group()));
  await read('setViewport({x:45,y:30,zoom:.75})');
  await step();
  const previous = await group();
  await drag(455,185,530,230);
  const moved = await group();
  check(results,'缩放后拖动整组，移出内容保持原位',
    Math.abs(moved.x-previous.x-100)<.1 && Math.abs(moved.y-previous.y-60)<.1 &&
    await read('blocks[0].pos.x') === 230 && await read('blocks[1].pos.x') === 780);
  const side = await center('[data-group-side=left]');
  if (side) {
    await drag(...side,side[0]-30,side[1]);
    const widened = await group();
    check(results,'缩放后向左调宽，右边不动',Math.abs(widened.x-moved.x+40)<.1 &&
      Math.abs(widened.w-moved.w-40)<.1);
  }
  check(results,'没有运行时异常', errors.length===0, JSON.stringify(errors));
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode = 1;
}

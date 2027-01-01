import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [], chrome = await launchChrome();
try {
  const c = await connect();
  const errors = [];
  c.on('Runtime.exceptionThrown', e => errors.push(e.exceptionDetails.text));
  await freshNavigate(c, 'http://localhost:5173/#demo');
  await c.evaluate(`(() => {
    const st = window.__canvasStore.getState();
    st.blocks.forEach((b, i) => st.updateBlock(b.id, {
      pos:{x:260 + 543*i,y:120}, size:{w:336,h:518},
      style:{fill:'#c9c9c9',stroke:'transparent'},
      doc:{type:'doc',content:[{type:'paragraph'}]}
    }));
    st.setSelection({type:'none'});
  })()`);
  await sleep(300);
  const measure = preview => c.evaluate(`(() => {
    const path = Array.from(document.querySelectorAll('${preview ? '.edge-preview' : '[data-edge-kind=annot]'}')).at(-1);
    const head = path.parentElement.querySelector('${preview ? '.edge-preview-arrow' : '.edge-arrow'}');
    const box = path.getBBox(), length = path.getTotalLength();
    const point = (p,d) => { const {x,y} = p.getPointAtLength(d); return [x,y]; };
    return {
      start:point(path,0), end:point(path,length), tip:point(head,head.getTotalLength()/2),
      top:box.y, bottom:box.y+box.height, wing:head.getTotalLength()/2,
      shape:[path,head].map(p => [p.getAttribute('d'),p.getAttribute('stroke'),+p.getAttribute('stroke-width')])
    };
  })()`);
  const close = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]) < .1;
  const draw = async (name,a,b,modifiers) => {
    await c.evaluate("document.querySelector('.dock-btn[aria-label=连线]').click()");
    await c.mouse('mouseMoved', ...a, {buttons:0});
    await c.mouse('mousePressed', ...a, {clickCount:1, modifiers});
    await c.mouse('mouseMoved', ...b, {modifiers});
    await sleep(100);
    const before = await measure(true);
    await c.mouse('mouseReleased', ...b, {clickCount:1});
    await sleep(100);
    const after = await measure(false);
    check(results,name+' 预览与成线一致',JSON.stringify(before.shape) === JSON.stringify(after.shape));
    check(results,name+' 起点和箭尖落在指定位置',close(a,after.start) && close(b,after.end) && close(b,after.tip));
    check(results,name+' 箭头比线身粗且两翼等长',after.shape[1][2] > after.shape[0][2] * 1.5 && close(after.tip,after.end));
    return after;
  };
  const arc = await draw('单弧',[919,294],[429,298],0);
  check(results,'单弧拱高与参考一致',Math.abs(arc.top-182)<4, String(arc.top));
  check(results,'长线保持正文批注的笔重和箭头尺寸',arc.shape[0][1]==='#437870' && arc.shape[0][2]===1.5 && Math.abs(arc.wing-11.5)<.1);
  const wave = await draw('S 弯',[919,509],[428,508],8);
  check(results,'S 弯两侧深浅不同',Math.abs(wave.top-453)<5 && Math.abs(wave.bottom-521)<5, wave.top+' / '+wave.bottom);
  check(results,'S 弯生成可编辑节点',await c.evaluate("!!document.querySelector('.edge-point')"));
  await c.click(693,644);
  await sleep(250);
  await c.screenshot('tests/shots/arrows.png');
  check(results,'取消选线收起样式',await c.evaluate("!document.querySelector('.edge-toolbar')"));
  await c.click(686,182);
  await sleep(100);
  const button = async label => {
    const pt = await c.evaluate(`(() => {
      const box = document.querySelector('.edge-toolbar [aria-label="${label}"]').getBoundingClientRect();
      return [box.x+box.width/2, box.y+box.height/2];
    })()`);
    await c.click(...pt);
    await sleep(80);
  };
  await button('靛蓝');
  await button('细线');
  await button('虚线');
  const styled = await measure(false);
  check(results,'线型、颜色、粗细独立于曲线几何',
    styled.shape[0][0]===arc.shape[0][0] && styled.shape[0][1]==='#2d5fa8' &&
    styled.shape[0][2]===1.25 && styled.wing<arc.wing &&
    await c.evaluate("document.querySelectorAll('[data-edge-kind=annot][stroke-dasharray]').length===1"));
  await c.screenshot('tests/shots/line-styles.png');
  await button('终点样式');
  await c.evaluate("document.querySelector('[data-cap=none]').click()");
  await sleep(100);
  check(results,'可隐藏箭头',await c.evaluate("document.querySelectorAll('.edge-arrow').length===1"));
  await button('终点样式');
  await c.evaluate("document.querySelector('[data-cap=arrow]').click()");
  await sleep(100);
  await button('粗线');
  await button('虚线');
  check(results,'恢复实线与箭头，切换粗线',(await measure(false)).shape[0][2]===3 &&
    await c.evaluate("!document.querySelector('[data-edge-kind=annot][stroke-dasharray]')"));
  await c.click(695,634);
  // 底栏上方是绘制前可用的样式条，短线在画布空白处起笔。
  const small = await draw('短线',[800,656],[762,640],0);
  check(results,'短线缩小箭头',small.wing < 13);
  check(results,'页面无运行错误',!errors.length,errors.join(','));
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode = 1;
}

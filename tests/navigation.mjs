import assert from 'node:assert/strict';
import { runnerImport } from 'vite';

const {module:nav}=await runnerImport('./src/canvas/coords.ts',{configFile:false});
const {availableArea,zoomAt,worldToScreen,screenToWorld,centerOf,fitBox,focusAt,nearestGuide,caretScroll}=nav;
const area=availableArea(1440,900,420,260);
assert.deepEqual(area,{x:448,y:76,w:704,h:728});
assert.equal(centerOf(area).x,800);
assert.equal(availableArea(900,900,420,0,110).y,130);
const vp={x:-775,y:801,zoom:1.45};
const close=(p,q)=>assert.ok(Math.abs(p.x-q.x)+Math.abs(p.y-q.y)<1e-6,JSON.stringify({p,q}));
for (const point of [centerOf(area),{x:621,y:112}]) {
  const world=screenToWorld(point,vp);
  for (const z of [.01,.25,1,3,8]) {
    const zoomed=zoomAt(vp,point,z);
    close(worldToScreen(world,zoomed),point);
    assert.ok(zoomed.zoom>=.05 && zoomed.zoom<=4);
  }
}
console.log('PASS 侧栏避让，按钮中心和滚轮指针锚定，缩放限幅');
for(const box of [{x:900,y:-622,w:100,h:50},{x:-90000,y:-30000,w:140000,h:80000},{x:35000,y:125,w:22,h:800}]) {
  const fit=fitBox(area,box);
  const upper=worldToScreen(box,fit);
  const lower=worldToScreen({x:box.x+box.w,y:box.y+box.h},fit);
  assert.ok(upper.x>=area.x-1e-6 && upper.y>=area.y-1e-6);
  assert.ok(lower.x<=area.x+area.w+1e-6 && lower.y<=area.y+area.h+1e-6);
  close(worldToScreen(centerOf(box),fit),centerOf(area));
  const closer=zoomAt(fit,centerOf(area),fit.zoom*1.2);
  assert.ok(Math.abs(closer.zoom-fit.zoom*1.2)<1e-6);
}
console.log('PASS 近距离、跨越原点和极远内容全览，超小倍率平滑放大');
assert.equal(nearestGuide(area,[],vp),null);
const center=centerOf(area);
for(let i=0;i<8;i++) {
  const angle=i*Math.PI/4;
  const target=d=>({...screenToWorld({x:center.x+d*Math.cos(angle),y:center.y+d*Math.sin(angle)},vp),w:24,h:20});
  const near=target(1910),far=target(8800);
  const guide=nearestGuide(area,[far,near],vp);
  assert.equal(guide.target,near);
  assert.ok(guide.x>=area.x&&guide.y>=area.y&&guide.x<=area.x+area.w&&guide.y<=area.y+area.h);
  assert.ok(Math.cos(guide.angle-angle)>.999);
  assert.equal(nearestGuide(area,[near,target(0)],vp),null);
  const jump=focusAt(area,centerOf(near),1);
  assert.equal(nearestGuide(area,[near,far],jump),null);
}
const edge={x:area.x+area.w+100,y:center.y,w:25,h:20};
assert.equal(nearestGuide(area,[edge],{x:0,y:0,zoom:1}),null);
console.log('PASS 八个方向选择最近内容，接近视野及返回时收起箭头');
for (const zoom of [.25,1,2.5,4]) {
  const frame={top:100,bottom:100+300*zoom};
  assert.equal(caretScroll(frame,{top:100+80*zoom,bottom:100+105*zoom},zoom),0);
  assert.equal(caretScroll(frame,{top:100-25*zoom,bottom:100},zoom),-31);
  assert.equal(caretScroll(frame,{top:100+3020*zoom,bottom:100+3040*zoom},zoom),2746);
}
console.log('PASS 长文光标上下滚动量随缩放换算，框内可见时不滚动');

const {module:search}=await runnerImport('./src/canvas/search.ts',{configFile:false});
globalThis.NodeFilter={ SHOW_TEXT:4 };
const nodes=['正文：这段','加粗文','字与', '锚点。C++ [x] c++'].map(nodeValue=>({nodeValue}));
const element={
  textContent:nodes.map(n=>n.nodeValue).join(''),
  ownerDocument:{
    createTreeWalker:()=>{let i=0;return {nextNode:()=>nodes[i++]};},
    createRange:()=>({
      setStart(node,offset){this.start=[nodes.indexOf(node),offset];},
      setEnd(node,offset){this.end=[nodes.indexOf(node),offset];},
    }),
  },
};
const hits=search.findMatches('加粗文字与锚点',[element]);
assert.equal(hits.length,1);
const range=search.hitRange(hits[0]);
assert.deepEqual(range.start,[1,0]);
assert.deepEqual(range.end,[3,2]);
assert.equal(search.findMatches('c++',[element]).length,2);
assert.equal(search.findMatches('[x]',[element]).length,1);
assert.equal(search.findMatches('  ',[element]).length,0);
console.log('PASS 跨文字节点的查找起止位置、特殊符号、大小写匹配');

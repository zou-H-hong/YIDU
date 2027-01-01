/**
 * Phase 9 验收：底部画布工具栏
 * 1. 工具栏主工具（文字/文字框/＋连线/标注/✦AI）
 * 2. 文字框 → 放置模式 → 点画布落块并进入编辑
 * 3. Esc 取消放置
 * 4. 导视符号 → 弹出图标选择 → 落符号图标
 * 5. 图标可拖动
 * 6. Delete 删除图标
 * 7. 选中块 → ＋连线 → 连线模式；Esc 退出
 * 8. 未选中点 ＋连线 → 提示
 * 9. 独立 AI 入口展开检索侧栏
 * 10. 双击空白老入口仍可用
 * 11. 空画布中心提示（有内容隐藏/清空再现）
 * 12. 全程无 JS 错误
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

const dockBtn = (text) => `(() => {
  const b = [...document.querySelectorAll('.canvas-dock .dock-btn')].find((x) => x.ariaLabel===${JSON.stringify(text)});
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
})()`;

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);
    await cdp.evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); })()`);

    // ============ 1. 工具栏存在 ============
    const dockInfo = await cdp.evaluate(`(() => {
      const d = document.querySelector('.dock-zone');
      if (!d) return null;
      return [...d.querySelectorAll('.dock-btn')].map((b) => b.querySelector('svg') && (b.getAttribute('aria-label') || b.textContent.trim()));
    })()`);
    const expectBtns = ['选择','抓手','文字','文字工具','连线','连线与标注','导视符号','标记'];
    check(
      results,
      '1. 底部工具栏主工具',
      Array.isArray(dockInfo) && expectBtns.every((t, i) => dockInfo[i] === t),
      JSON.stringify(dockInfo),
    );

    const menu = '[aria-label="连线与标注"]';
    const trigger = await cdp.evaluate(`document.querySelector('${menu}').getBoundingClientRect().toJSON()`);
    await cdp.click(trigger.x+trigger.width/2,trigger.y+trigger.height/2);
    await sleep(180);
    const dock = await cdp.evaluate("document.querySelector('.canvas-dock').getBoundingClientRect().toJSON()");
    const metrics = await cdp.evaluate(`(() => {
      const popup=document.querySelector('.mark-menu');
      const p=popup.getBoundingClientRect(), g=popup.parentElement.getBoundingClientRect();
      return {left:p.left-g.left,gap:g.top-p.bottom, shortcuts:[...popup.querySelectorAll('kbd')].map(k=>k.textContent)};
    })()`);
    check(results,'1a. 上拉菜单对准连线组，快捷键靠右列出', Math.abs(metrics.left)<10 && metrics.gap>0 && metrics.gap<=16 && metrics.shortcuts.join('')==='LOR',JSON.stringify(metrics));
    const shot=await cdp.send('Page.captureScreenshot',{format:'png',clip:{
      x:Math.round(dock.x-46),y:Math.round(dock.y-255),width:Math.round(dock.width+208),height:315,scale:1.5}});
    mkdirSync('tests/shots',{recursive:true});
    writeFileSync('tests/shots/canvas-dock.png',Buffer.from(shot.data,'base64'));
    const fits=await cdp.evaluate(`(() => {
      const style=document.documentElement.style;
      const ok=[785,620,520,440,400,320,270,225].every(w=>{
        style.setProperty('--reader-w',(innerWidth-w)+'px');
        return [...document.querySelectorAll('.canvas-dock,.mark-menu')].every(el=>{
          const r=el.getBoundingClientRect(); return r.right<=innerWidth && r.left>=innerWidth-w;
        });
      });
      style.removeProperty('--reader-w');
      return ok;
    })()`);
    check(results,'1b. 侧栏挤窄时菜单仍完整可见',fits);
    await cdp.click(320,420);
    await sleep(80);
    check(results,'1c. 点击画布收起菜单',await cdp.evaluate("!document.querySelector('.dock-pop')"));
    // ============ 2. 文字框 落块 ============
    const blocksBefore = await cdp.evaluate(`window.__canvasStore.getState().blocks.length`);
    const frame = async () => {
      await cdp.evaluate("document.querySelector('[aria-label=文字工具]').click()");
      await sleep(90);
      await cdp.evaluate("[...document.querySelectorAll('.tool-menu button')].find(b=>b.querySelector('kbd')?.textContent==='B').click()");
      await sleep(90);
    };
    await frame();
    const placing = await cdp.evaluate(
      `document.querySelector('.canvas-viewport').className.includes('is-placing')`,
    );
    check(results, '2a. 文字框 → 进入放置模式', placing === true);
    await cdp.click(350, 520); // 空白处落定
    await sleep(200);
    const blocksAfter = await cdp.evaluate(`window.__canvasStore.getState().blocks.length`);
    check(results, '2b. 点画布 → 落下文字块', blocksAfter === blocksBefore + 1, `${blocksBefore}→${blocksAfter}`);
    const editing = await cdp.evaluate(`!!window.__canvasStore.getState().editingBlockId`);
    check(results, '2c. 落块后直接进入编辑', editing === true);
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');

    // ============ 3. Esc 取消放置 ============
    await frame();
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    const placingAfterEsc = await cdp.evaluate(
      `document.querySelector('.canvas-viewport').className.includes('is-placing')`,
    );
    check(results, '3. Esc 取消放置模式', placingAfterEsc === false);

    // ============ 4. 导视符号 落符号 ============
    await cdp.evaluate("document.querySelector('button[aria-label=导视符号]').click()");
    await sleep(60);
    const popCells = await cdp.evaluate(`document.querySelectorAll('.dock-pop .dock-pop-cell').length`);
    check(results, '4a. 导视符号 → 弹出图标选择', popCells === 12, `cells=${popCells}`);
    await cdp.evaluate(`document.querySelector('.dock-pop-cell[title^="指向"]').click()`);
    await sleep(80);
    await cdp.click(900, 650); // 空白处落图标（避开块工具条 z300 覆盖区）
    await sleep(150);
    const iconState = await cdp.evaluate(`(() => {
      const icons = window.__canvasStore.getState().icons;
      return { n: icons.length, kind: icons[0]?.sign };
    })()`);
    check(results, '4b. 选符号点画布 → 图标落下', iconState.n === 1 && iconState.kind === 'forward', JSON.stringify(iconState));

    // ============ 5. 图标可拖动 ============
    const iconInfo = await cdp.evaluate(`(() => {
      const el = document.querySelector('.logic-icon');
      const r = el.getBoundingClientRect();
      const icon = window.__canvasStore.getState().icons[0];
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, pos: { ...icon.attach.pos } };
    })()`);
    await cdp.drag(iconInfo.x, iconInfo.y, iconInfo.x + 90, iconInfo.y + 60);
    await sleep(150);
    const moved = await cdp.evaluate(`window.__canvasStore.getState().icons[0].attach.pos`);
    check(
      results,
      '5. 图标可拖动',
      moved.x > iconInfo.pos.x + 50 && moved.y > iconInfo.pos.y + 30,
      JSON.stringify({ from: iconInfo.pos, to: moved }),
    );

    // ============ 6. Delete 删除图标 ============
    const iconPos2 = await cdp.evaluate(`(() => {
      const el = document.querySelector('.logic-icon');
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(iconPos2.x, iconPos2.y);
    await sleep(80);
    const selIcon = await cdp.evaluate(`window.__canvasStore.getState().selection.type`);
    check(results, '6a. 点击图标 → 选中', selIcon === 'icon', selIcon);
    await cdp.key('keyDown', 'Delete', 'Delete');
    await cdp.key('keyUp', 'Delete', 'Delete');
    await sleep(100);
    const iconsLeft = await cdp.evaluate(`window.__canvasStore.getState().icons.length`);
    check(results, '6b. Delete 删除图标', iconsLeft === 0, `left=${iconsLeft}`);

    // ============ 7. 选中块 → ＋连线 ============
    const blockPos = await cdp.evaluate(`(() => {
      const el = document.querySelector('[data-block-id="demo-a"]');
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + 8 };
    })()`);
    await cdp.click(blockPos.x, blockPos.y);
    await sleep(150);
    const connectBtn = await cdp.evaluate(dockBtn('连线'));
    await cdp.click(connectBtn.x, connectBtn.y);
    const connMode = await cdp.evaluate(`window.__connectStore.getState().mode`);
    check(results, '7. 选中块后点击连线仍然进入自由绘制', connMode === 'free-ready', connMode);
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    await sleep(80);

    // ============ 8. 未选中点＋连线 → 自由贝塞尔连线（空白到空白） ============
    await cdp.evaluate(
      `(() => { const s = window.__canvasStore.getState(); s.setSelection({ type: 'none' }); s.setEditingBlock(null); })()`,
    );
    const edgesBeforeFree = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    await cdp.click(connectBtn.x, connectBtn.y);
    await sleep(80);
    const freeMode = await cdp.evaluate(`window.__connectStore.getState().mode`);
    check(results, '8a. 未选中点＋连线 → 自由连线待命', freeMode === 'free-ready', freeMode);
    await cdp.drag(160, 560, 420, 620, 8);
    await sleep(120);
    const freeEdge = await cdp.evaluate(`(() => {
      const es = window.__canvasStore.getState().edges;
      const last = es[es.length - 1];
      return { count: es.length, fromType: last?.from?.target?.type, toType: last?.to?.target?.type };
    })()`);
    check(
      results,
      '8b. 空白到空白拖拽生成自由贝塞尔线',
      freeEdge.count === edgesBeforeFree + 1 && freeEdge.fromType === 'point' && freeEdge.toType === 'point',
      JSON.stringify(freeEdge),
    );

    // ============ 8c. 选中自由线后可拖拽端点自由移动 ============
    const endHandle = await cdp.evaluate(`(() => {
      const c = document.querySelector('.edge-endpoint[data-edge-end="to"]');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (endHandle) {
      await cdp.drag(endHandle.x, endHandle.y, endHandle.x + 80, endHandle.y + 40, 8);
      await sleep(100);
    }
    const movedEnd = await cdp.evaluate(`(() => {
      const es = window.__canvasStore.getState().edges;
      const last = es[es.length - 1];
      return last?.to?.target?.type === 'point' ? last.to.target.pos : null;
    })()`);
    check(
      results,
      '8c. 拖拽自由线端点可重新定位',
      !!endHandle && !!movedEnd && movedEnd.x > 460,
      JSON.stringify({ endHandle, movedEnd }),
    );

    // ============ 8d. 块四边连接桩拖拽 + 磁吸锁定 side ============
    const portInfo = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      st.setSelection({ type: 'block', blockIds: ['demo-a'] });
      const pA = document.querySelector('.block-port[data-port-block="demo-a"][data-port-side="right"]');
      const pB = document.querySelector('.block-port[data-port-block="demo-b"][data-port-side="left"]');
      if (!pA || !pB) return null;
      const rA = pA.getBoundingClientRect();
      const rB = pB.getBoundingClientRect();
      return {
        ax: rA.x + rA.width / 2,
        ay: rA.y + rA.height / 2,
        // 故意偏 12px 测试磁吸命中
        bx: rB.x + rB.width / 2 - 10,
        by: rB.y + rB.height / 2 + 8,
      };
    })()`);
    const edgesBeforePort = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    if (portInfo) {
      await cdp.drag(portInfo.ax, portInfo.ay, portInfo.bx, portInfo.by, 10);
      await sleep(120);
    }
    const portEdge = await cdp.evaluate(`(() => {
      const es = window.__canvasStore.getState().edges;
      const last = es[es.length - 1];
      return {
        count: es.length,
        from: last?.from?.target,
        to: last?.to?.target,
      };
    })()`);
    check(
      results,
      '8d. 四边连接桩拖拽磁吸锁定 side',
      portEdge.count === edgesBeforePort + 1 &&
        portEdge.from?.type === 'block' &&
        portEdge.from?.side === 'right' &&
        portEdge.to?.type === 'block' &&
        portEdge.to?.blockId === 'demo-b' &&
        portEdge.to?.side === 'left',
      JSON.stringify(portEdge),
    );

    // ============ 9. ✦AI 弹层 ============
    const aiBtn = await cdp.evaluate("document.querySelector('.inline-question > input').getBoundingClientRect().toJSON()");
    await cdp.click(aiBtn.x+12,aiBtn.y+12);
    await sleep(130);
    check(results,'9a. 工具栏上方直接输入问题',await cdp.evaluate("document.activeElement.matches('.inline-question > input')&&!document.querySelector('.ai-trigger')"));
    const sideToggle = "document.querySelector('.top-bar [title*=侧边栏]').click()";
    await cdp.evaluate(sideToggle);await sleep(130);
    check(results,'9a2. 侧栏和浮岛同时显示独立输入框', await cdp.evaluate("!!document.querySelector('.ai-sidebar .ai-composer')&&document.querySelectorAll('.ai-composer').length===2"));
    await cdp.evaluate(sideToggle);
    await sleep(130);
    check(results,'9b. 顶部入口收回侧栏',await cdp.evaluate("!document.querySelector('.ai-sidebar')"));

    // ============ 10. 双击空白老入口 ============
    await cdp.dblclick(930, 560);
    await sleep(120);
    check(results,'10. 双击空白弹出快捷菜单',await cdp.evaluate("document.querySelectorAll('.quick-text button').length===7&&!document.querySelector('.is-placing')"));
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');

    // 10b–d. 默认虚线、底色切换与自动边框
    await cdp.evaluate(`(() => {
      const st=window.__canvasStore.getState();
      st.setEditingBlock(null);
      st.setSelection({type:'block',blockIds:[st.blocks.find(b=>b.kind==='text').id]});
    })()`);
    await sleep(120);
    const border=()=>cdp.evaluate(`(() => {
      const el=document.querySelector('.block-toolbar').closest('.text-block');
      const style=getComputedStyle(el);
      return {line:style.borderTopStyle, color:style.borderTopColor, fill:style.backgroundColor};
    })()`);
    const initial=await border();
    check(results,'10b. 选中后仍有虚线边框',initial.line==='dashed',JSON.stringify(initial));
    await cdp.evaluate(`document.querySelector('.block-toolbar [title="底色"]').click()`);
    await sleep(100);
    check(results,'10c. 底色面板取代独立边框色',await cdp.evaluate(`!!document.querySelector('.custom-paint')&&!document.querySelector('[title="边框色"]')`));
    await cdp.evaluate(`document.querySelector('.paint-grid [title="胭脂"]').click()`);
    await sleep(100);
    const tinted=await border();
    check(results,'10d. 改底色时同步调深虚线',tinted.line==='dashed'&&tinted.color!==initial.color&&tinted.fill!==initial.fill,JSON.stringify(tinted));
    await cdp.evaluate("window.__canvasStore.getState().setSelection({type:'none'})");
    await sleep(80);

    // ============ 10e. 顶栏文件弹层 & 右侧 AI 侧边栏避让 ============
    await cdp.evaluate(`document.querySelector('.top-menu-wrap > .tool-btn')?.click()`);
    await sleep(80);
    const fileMenuItems = await cdp.evaluate(
      `[...document.querySelectorAll('.top-menu-pop:not([hidden]) .tool-btn')].map((b) => b.textContent.trim())`,
    );
    check(
      results,
      '10e. 顶栏文件操作收进弹层',
      fileMenuItems.includes('新建') && fileMenuItems.includes('导出画布包') && fileMenuItems.includes('导入'),
      JSON.stringify(fileMenuItems),
    );
    await cdp.evaluate(`document.querySelector('.top-menu-wrap > .tool-btn')?.click()`);
    await sleep(60);

    await cdp.evaluate(`(() => {
      const b = [...document.querySelectorAll('.top-bar .tool-btn')].find((x) => x.ariaLabel==='AI 侧栏');
      b?.click();
    })()`);
    await sleep(120);
    const sideCheck = await cdp.evaluate(`(() => {
      const s = document.querySelector('.ai-sidebar');
      const tb = document.querySelector('.top-bar').getBoundingClientRect();
      const dk = document.querySelector('.canvas-dock').getBoundingClientRect();
      return {
        open: !!s,
        topCenter: Math.round(tb.x + tb.width / 2),
        dockCenter: Math.round(dk.x + dk.width / 2),
        winC: innerWidth / 2,
      };
    })()`);
    check(
      results,
      '10f. 右侧 AI 侧边栏展开且顶栏/底栏左偏避让',
      sideCheck.open && sideCheck.topCenter < sideCheck.winC - 40 && sideCheck.dockCenter < sideCheck.winC - 40,
      JSON.stringify(sideCheck),
    );
    // 关回侧边栏，再截一张完整界面图（在清空前先留一张带块+侧栏截图）
    await cdp.screenshot('tests/shots/phase9-sidebar.png');
    await cdp.evaluate(`document.querySelector('.ai-sidebar .ai-sidebar-actions button[title="收起侧边栏"]')?.click()`);
    await sleep(80);

    // ============ 11. 空画布中心提示 ============
    // 有内容 → 提示隐藏（此刻画布上有前面测试的块/图标）
    const hintHidden = await cdp.evaluate(`!document.querySelector('.canvas-empty-hint')`);
    check(results, '11. 有内容 → 中心提示隐藏', hintHidden === true);
    // 清空全部 → 提示再现
    await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      st.removeBlocks(st.blocks.map((b) => b.id));
      st.edges.slice().forEach((e) => st.removeEdge(e.id));
      st.icons.slice().forEach((i) => st.removeIcon(i.id));
    })()`);
    await sleep(150);
    const hintShown = await cdp.evaluate(`!!document.querySelector('.canvas-empty-hint')`);
    check(results, '11a. 清空后 → 中心提示再现', hintShown === true);

    // ============ 12. 无 JS 错误 ============
    const errs = await cdp.evaluate(`window.__errs`);
    check(results, '12. 全程无 JS 错误', (errs || []).length === 0, JSON.stringify(errs));

    await cdp.screenshot('tests/shots/phase9.png');
  } finally {
    chrome.kill();
    if (!summarize(results)) process.exitCode=1;
  }
}

main().catch((e) => {
  console.error(e);
  summarize(results);
  process.exit(1);
});

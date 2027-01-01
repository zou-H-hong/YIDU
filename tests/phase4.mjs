/**
 * Phase 4 验收：文字属性编辑 + 尺寸脱节
 * 1. 划词设字号 / 文字颜色 / 高亮 / 划线（样式+颜色）→ DOM 断言
 * 2. 单击选框、双击编辑、自由缩放与 Shift 等比缩放
 * 3. 块级字号改变 → --block-fs 生效
 * 4. 划线叠加在锚点词上不破坏锚点跟随（phase2 回归）
 */
import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

function wordRectJS(text) {
  return `(() => {
    const T = ${JSON.stringify(text)};
    for (const el of document.querySelectorAll('.text-block')) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let full = '';
      let n;
      while ((n = walker.nextNode())) {
        nodes.push({ node: n, start: full.length });
        full += n.data;
      }
      const i = full.indexOf(T);
      if (i < 0) continue;
      const endAbs = i + T.length;
      const locate = (abs) => {
        for (let k = nodes.length - 1; k >= 0; k--) {
          if (abs >= nodes[k].start) return { node: nodes[k].node, offset: Math.min(abs - nodes[k].start, nodes[k].node.data.length) };
        }
        return null;
      };
      const s = locate(i), e = locate(endAbs);
      if (!s || !e) continue;
      const r = document.createRange();
      r.setStart(s.node, s.offset); r.setEnd(e.node, e.offset);
      const b = r.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }
    return null;
  })()`;
}

/** 划选一个词（先双击进入编辑再拖选），并等浮条出现 */
async function selectWord(cdp, text) {
  const r = await cdp.evaluate(wordRectJS(text));
  if (!r) return null;
  await cdp.dblclick(r.x + 2, r.y + r.h / 2);
  await sleep(250);
  await cdp.drag(r.x + 2, r.y + r.h / 2, r.x + r.w - 2, r.y + r.h / 2);
  await sleep(400);
  return r;
}

/** 点浮条/面板按钮（按 title 片段查找） */
async function clickTool(cdp, title) {
  const pos = await cdp.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.selection-toolbar button, .block-toolbar button')).find(
      (el) => (el.getAttribute('title') || '').includes(${JSON.stringify(title)}) || el.textContent.trim() === ${JSON.stringify(title)},
    );
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!pos) return false;
  await cdp.click(pos.x, pos.y);
  await sleep(300);
  return true;
}

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);

    // ============ 1. 文字属性 ============
    await selectWord(cdp, '记忆是思考的残留物');
    const toolbar = await cdp.evaluate(`!!document.querySelector('.selection-toolbar')`);
    check(results, '1. 选区浮条出现', toolbar);
    const hasProps = await cdp.evaluate(`(() => {
      const t = document.querySelector('.selection-toolbar');
      return !!t && !!t.querySelector('[title^="划线"]') && !!t.querySelector('.tool-select') && !!t.querySelector('[title="文字颜色"]');
    })()`);
    check(results, '1. 浮条含字号/颜色/划线控件', hasProps);

    // 真实下拉框会先取得焦点，不能在编辑器 blur 时消失。
    await cdp.evaluate(`(() => {
      const sel = document.querySelector('.selection-toolbar .tool-select');
      sel.focus();
    })()`);
    await sleep(80);
    await cdp.evaluate(`(() => {
      const sel = document.querySelector('.selection-toolbar .tool-select');
      sel.value = '24';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(300);
    const fs24 = await cdp.evaluate(`(() => {
      const s = document.querySelector('.text-block .ProseMirror span[style*="font-size"]');
      return s ? s.style.fontSize : null;
    })()`);
    check(results, '1a. 字号 24px 应用', fs24 === '24px', `got ${fs24}`);

    // 文字颜色
    await selectWord(cdp, '记忆是思考的残留物');
    await clickTool(cdp, '文字颜色');
    const colorOk = await clickTool(cdp, '#c0392b');
    check(results, '1b. 文字颜色面板出现', colorOk);
    const colorApplied = await cdp.evaluate(`(() => {
      const s = Array.from(document.querySelectorAll('.text-block .ProseMirror span[style*="color"]')).find((x) => /rgb|#/.test(x.style.color));
      return s ? s.style.color : null;
    })()`);
    check(results, '1b. 文字颜色应用', !!colorApplied, `got ${colorApplied}`);

    // 高亮
    await selectWord(cdp, '记忆是思考的残留物');
    await clickTool(cdp, '高亮底色');
    await clickTool(cdp, '#fff3b0');
    const hl = await cdp.evaluate(`(() => {
      const m = document.querySelector('.text-block .ProseMirror mark[data-color], .text-block .ProseMirror mark[style*="background"]');
      return m ? (m.getAttribute('data-color') || m.style.backgroundColor) : null;
    })()`);
    check(results, '1c. 高亮应用', !!hl, `got ${hl}`);

    // 划线：下划线·波浪
    await selectWord(cdp, '理解深度取决于加工层次');
    await clickTool(cdp, '划线');
    await clickTool(cdp, '下划线·波浪');
    const dec = await cdp.evaluate(`(() => {
      const s = document.querySelector('span[data-decoration-kind="underline"][data-decoration-style="wavy"]');
      return s ? { color: s.getAttribute('data-decoration-color'), css: s.style.textDecorationLine + '/' + s.style.textDecorationStyle } : null;
    })()`);
    check(results, '1d. 划线（下划线·波浪）应用', !!dec && dec.css.includes('underline') && dec.css.includes('wavy'), JSON.stringify(dec));

    // 划线颜色换成蓝
    await selectWord(cdp, '理解深度取决于加工层次');
    await clickTool(cdp, '划线');
    await clickTool(cdp, '#2980b9');
    const dec2 = await cdp.evaluate(`(() => {
      const s = document.querySelector('span[data-decoration-kind="underline"][data-decoration-style="wavy"]');
      return s ? s.getAttribute('data-decoration-color') : null;
    })()`);
    check(results, '1e. 划线颜色切换', dec2 === '#2980b9', `got ${dec2}`);

    // ============ 2. 尺寸脱节 ============
    // 先把 demo-b 移远：demo-a 变宽后会与 demo-b 重叠，拖拽落点会被 demo-b 抢走
    await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      const b = st.blocks.find((x) => x.id !== st.blocks[0].id);
      if (b) st.updateBlock(b.id, { pos: { x: 1600, y: 800 } });
    })()`);
    await sleep(200);
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    await sleep(80);
    check(results, '2. 首次 Esc 仅收起选区，保持编辑', await cdp.evaluate(
      `!!document.querySelector('.text-block.is-editing') && !document.querySelector('.selection-toolbar')`));
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    await sleep(80);
    const frame = () => cdp.evaluate(`(() => {
      const el = document.querySelector('.text-block');
      const r = el.getBoundingClientRect();
      const pm = el.querySelector('.ProseMirror');
      return { x: r.x, y: r.y, w: r.width, h: r.height, fs: parseFloat(getComputedStyle(pm).fontSize),
        selected: el.classList.contains('is-selected'), editing: pm.isContentEditable,
        auto: !el.style.height, overflow: !!el.querySelector('.text-expand') };
    })()`);
    const a = await frame();
    await cdp.click(a.x + 36, a.y + 30);
    const b = await frame();
    check(results, '2. 单击选框保持只读', b.selected && !b.editing);
    await cdp.drag(b.x + 36, b.y + 30, b.x + 56, b.y + 60);
    const moved = await frame();
    check(results, '2. 拖文字移动整框', moved.x === b.x + 20 && moved.y === b.y + 30 && !moved.editing);
    await cdp.dblclick(moved.x + 36, moved.y + 30);
    check(results, '2. 双击开始编辑', (await frame()).editing);
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    const start = await frame();
    check(results, '2. Esc 退出编辑保留选框', start.selected && !start.editing);
    await cdp.drag(start.x + start.w, start.y + 25, start.x + start.w + 50, start.y + 25);
    const wide = await frame();
    check(results, '2. 拖右缘保留字号、自动高度', wide.w === start.w + 50 && wide.auto && wide.fs === start.fs);
    const right = wide.x + wide.w, bottom = wide.y + wide.h;
    await cdp.drag(right, bottom, right + 30, bottom + 40);
    const corner = await frame();
    check(results, '2. 拖右下角独立改变宽高', corner.w === wide.w + 30 && corner.h === wide.h + 40 && corner.fs === wide.fs);
    await cdp.drag(corner.x, corner.y, corner.x - 20, corner.y - 15);
    const nw = await frame();
    check(results, '2. 左上角拖动保持右下角不动', nw.x === corner.x - 20 && nw.y === corner.y - 15 &&
      nw.w === corner.w + 20 && nw.h === corner.h + 15);
    await cdp.mouse('mousePressed', nw.x + nw.w, nw.y + nw.h, { modifiers: 8, clickCount: 1 });
    await cdp.mouse('mouseMoved', nw.x + nw.w * 1.2, nw.y + nw.h * 1.2, { modifiers: 8 });
    await cdp.mouse('mouseReleased', nw.x + nw.w * 1.2, nw.y + nw.h * 1.2, { modifiers: 8, clickCount: 1 });
    const scaled = await frame();
    check(results, '2. Shift 拖角等比调整尺寸与基础字号', Math.abs(scaled.w - nw.w * 1.2) < 1 &&
      Math.abs(scaled.h - nw.h * 1.2) < 1 && scaled.fs === Math.round(nw.fs * 1.2));
    await cdp.drag(scaled.x + 32, scaled.y + scaled.h, scaled.x + 32, scaled.y + 50);
    await sleep(100);
    const small = await frame();
    check(results, '2. 限高时出现展开提示', small.overflow);
    await cdp.dblclick(small.x + 32, small.y + small.h);
    const blockEl2 = await frame();
    check(results, '2. 双击下边缘恢复自动高度', blockEl2.auto && !blockEl2.overflow && !blockEl2.editing);
    const fullText = () => cdp.evaluate(`document.querySelector('.text-block .ProseMirror').textContent`);
    const original = await fullText();
    await cdp.drag(blockEl2.x + 40, blockEl2.y + blockEl2.h, blockEl2.x + 40, blockEl2.y + 60);
    await sleep(100);
    const expand = await cdp.evaluate(`(() => {
      const r = document.querySelector('.text-expand')?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (expand) await cdp.click(expand.x, expand.y);
    check(results, '2. 点击展开保留完整内容', !!expand && (await frame()).auto && await fullText() === original);

    // ============ 3. 块级字号 → --block-fs ============
    await cdp.click(blockEl2.x + 12, blockEl2.y + 8);
    await sleep(250);
    await cdp.evaluate(`(() => {
      const sel = document.querySelector('.block-toolbar .tool-select');
      sel.value = '32';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(300);
    const cssFs = await cdp.evaluate(`(() => {
      const id = window.__canvasStore.getState().blocks[0].id;
      const el = document.querySelector('[data-block-id="' + id + '"]');
      return el.style.getPropertyValue('--block-fs');
    })()`);
    check(results, '3. 块级字号 32px → --block-fs 生效', cssFs === '32px', `got ${cssFs}`);

    // ============ 4. 划线不破坏锚点跟随 ============
    // demo-b 已被移远，先放回来
    await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      const b = st.blocks.find((x) => x.id !== st.blocks[0].id);
      if (b) st.updateBlock(b.id, { pos: { x: 620, y: 260 } });
    })()`);
    await sleep(300);
    const sel4 = await selectWord(cdp, '输出比输入更有效');
    check(results, '4. 找到并选中源词', !!sel4, JSON.stringify(sel4));
    // 捕获点击过程中的 JS 异常
    await cdp.evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); })()`);
    const btn4 = await clickTool(cdp, '把选中词句连到别处');
    check(results, '4. 连线按钮可点', btn4);
    await sleep(300);
    const diag = await cdp.evaluate(`(() => {
      const cs = window.__connectStore?.getState?.();
      return {
        mode: cs?.mode ?? 'n/a',
        hasSource: !!cs?.source,
        connecting: document.querySelector('.canvas-viewport')?.classList.contains('is-connecting') ?? false,
        errs: window.__errs ?? [],
        btnStillThere: !!Array.from(document.querySelectorAll('.selection-toolbar button')).find((b) => (b.getAttribute('title') || '').includes('把选中词句连到别处')),
      };
    })()`);
    check(results, '4. 连线模式已激活', diag.mode === 'connect' && diag.connecting === true, JSON.stringify(diag));
    const wordTarget = await cdp.evaluate(wordRectJS('记忆是思考的残留物'));
    await cdp.click(wordTarget.x + wordTarget.w / 2, wordTarget.y + wordTarget.h / 2);
    await sleep(500);
    const edgeCount = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    check(results, '4. 锚点连线建立', edgeCount >= 1, `edges=${edgeCount}`);

    // 给锚点词加划线（删除线·实线）
    await selectWord(cdp, '输出比输入更有效');
    await clickTool(cdp, '划线');
    await clickTool(cdp, '删除线·实线');
    await sleep(400);
    const anchorsAfter = await cdp.evaluate(`Array.from(document.querySelectorAll('span[data-anchor-id]')).map(s => {
      const b = s.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    })`);
    const wordAfter = await cdp.evaluate(wordRectJS('输出比输入更有效'));
    if (anchorsAfter.length && wordAfter) {
      const hit = anchorsAfter.some(
        (a) =>
          a.x < wordAfter.x + wordAfter.w + 8 &&
          a.x + a.w > wordAfter.x - 8 &&
          a.y < wordAfter.y + wordAfter.h + 8 &&
          a.y + a.h > wordAfter.y - 8,
      );
      check(results, '4a. 划线后锚点仍贴原词', hit, JSON.stringify({ a: anchorsAfter[0], wordAfter }));
    } else {
      check(results, '4a. 划线后锚点仍贴原词', false, `anchors=${anchorsAfter.length}`);
    }
    const decOnAnchor = await cdp.evaluate(`!!document.querySelector('span[data-anchor-id] [data-decoration], [data-decoration] [data-anchor-id], span[data-anchor-id][data-decoration], span[data-decoration]')`);
    check(results, '4b. 锚点与划线 mark 共存', decOnAnchor, `decOnAnchor=${decOnAnchor}`);

    await cdp.screenshot('tests/shots/phase4.png');
  } finally {
    chrome.kill();
    summarize(results);
  }
}

main().catch((e) => {
  console.error(e);
  summarize(results);
  process.exit(1);
});

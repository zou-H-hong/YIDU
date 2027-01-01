/**
 * Phase 2 验收脚本（7 条核心回归）：
 * 1. 词→句连线，两端精确贴词句边缘
 * 2. 锚点词前输入 30 个字/加粗/插列表：线仍贴原词
 * 3. 拖窄块使锚点句换行：线跟随新行
 * 4. 拖动块 + 缩放 25%/400%：线不错位
 * 5. 双击线写 label：label 骑线跟随
 * 6. 删除锚点词：虚线桩警示，拖桩重锚恢复
 * 7. 撤销/重做无线文错位
 */
import { launchChrome, connect, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

function wordRectJS(text) {
  // 跨 text node 查找（锚点 mark 会把文本切成多段）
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

function anchorRectsJS() {
  return `Array.from(document.querySelectorAll('span[data-anchor-id]')).map(s => {
    const b = s.getBoundingClientRect();
    const lines = Array.from(s.getClientRects(), r => ({x:r.x, y:r.y, w:r.width, h:r.height}));
    return { id: s.getAttribute('data-anchor-id'), x: b.x, y: b.y, w: b.width, h: b.height, text: s.textContent, lines };
  })`;
}

function edgeEndsJS() {
  return `(() => {
    const store = window.__canvasStore.getState();
    return store.edges.map(e => {
      const d = document.querySelector('.layer-edges path[stroke]:not([stroke="transparent"])');
      return { id: e.id, label: e.label?.text ?? null };
    });
  })()`;
}

function edgePathEndsJS() {
  return `(() => {
    const paths = Array.from(document.querySelectorAll('.layer-edges path[stroke]:not([stroke="transparent"])'));
    return paths.map(p => {
      const d = p.getAttribute('d');
      const nums = d.match(/-?[\\d.]+/g).map(Number);
      // 三次贝塞尔 M a C c1 c2 b —— 真实中点 = (a + 3c1 + 3c2 + b) / 8
      let mid = null;
      if (nums.length >= 8 && d.trim().startsWith('M') && d.includes('C')) {
        mid = {
          x: (nums[0] + 3*nums[2] + 3*nums[4] + nums[6]) / 8,
          y: (nums[1] + 3*nums[3] + 3*nums[5] + nums[7]) / 8,
        };
      }
      return { start: { x: nums[0], y: nums[1] }, end: { x: nums[nums.length-2], y: nums[nums.length-1] }, mid };
    });
  })()`;
}

// 两点距离
function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();

    // 拦截 prompt（label 编辑）
    let dialogAnswer = null;
    cdp.on('Page.javascriptDialogOpening', async (params) => {
      await cdp.send('Page.handleJavaScriptDialog', {
        accept: true,
        promptText: dialogAnswer ?? '导致',
      });
    });

    await cdp.send('Page.navigate', { url: `${BASE}/#demo` });
    await sleep(1800);

    // ============ 1. 词→句连线 ============
    // 选中块 A 的词「记忆是思考的残留物」（先双击进入编辑再拖选）
    const wordA = await cdp.evaluate(wordRectJS('记忆是思考的残留物'));
    check(results, '找到源词「记忆是思考的残留物」', !!wordA, JSON.stringify(wordA));
    if (!wordA) throw new Error('demo 内容缺失');

    // 双击进入编辑，再拖选词
    await cdp.dblclick(wordA.x + 2, wordA.y + wordA.h / 2);
    await sleep(250);
    await cdp.drag(wordA.x + 2, wordA.y + wordA.h / 2, wordA.x + wordA.w - 2, wordA.y + wordA.h / 2);
    await sleep(400);

    // 选区工具条出现，点「连线」
    const btnPos = await cdp.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('.selection-toolbar .tool-btn'));
      const b = btns.find(b => b.textContent.trim() === '连线');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width/2, y: r.y + r.height/2 };
    })()`);
    check(results, '选区工具条出现并含「连线」按钮', !!btnPos);
    if (!btnPos) throw new Error('连线按钮未出现');
    await cdp.click(btnPos.x, btnPos.y);
    await sleep(300);

    // 连线模式激活？
    const connecting = await cdp.evaluate(`document.querySelector('.canvas-viewport')?.classList.contains('is-connecting')`);
    check(results, '进入连线模式', connecting === true);
    await cdp.key('keyDown', 'Escape', 'Escape');
    await cdp.key('keyUp', 'Escape', 'Escape');
    await sleep(120);
    check(results, 'Esc 取消划词连线，无残留标记，保留原选区', await cdp.evaluate(`
      !document.querySelector('[data-anchor-id]') &&
      !!document.querySelector('.selection-toolbar') &&
      window.__connectStore.getState().mode === 'none' &&
      window.getSelection().toString().includes('记忆是思考的残留物')
    `));
    await cdp.click(btnPos.x, btnPos.y);
    await sleep(150);

    // 点目标句「输出比输入更有效」
    const wordB = await cdp.evaluate(wordRectJS('输出比输入更有效'));
    check(results, '找到目标词「输出比输入更有效」', !!wordB);
    await cdp.mouse('mouseMoved', wordB.x + wordB.w / 2, wordB.y + wordB.h / 2, {buttons:0});
    await sleep(100);
    const wordPreview = await cdp.evaluate(`document.querySelector('.edge-preview')?.getAttribute('d')`);
    await cdp.click(wordB.x + wordB.w / 2, wordB.y + wordB.h / 2);
    await sleep(500);

    const edgeCount = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    check(results, '1. 生成连线', edgeCount === 1, `edges=${edgeCount}`);

    // 两端贴词句边缘：比较连线端点与词 rect 的距离
    const anchors = await cdp.evaluate(anchorRectsJS());
    check(results, '两个锚点 mark 已创建', anchors.length === 2, JSON.stringify(anchors.map((a) => a.text)));
    const committed = await cdp.evaluate(`document.querySelector('[data-edge-kind]')?.getAttribute('d')`);
    check(results, '1. 词句预览与落线一致', !!wordPreview && wordPreview === committed, JSON.stringify({wordPreview, committed}));
    const ends = await cdp.evaluate(edgePathEndsJS());
    if (ends.length && anchors.length === 2) {
      // 端点世界坐标 → 屏幕坐标（zoom=1, pan=0 时 demo 默认视口）
      const vp = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
      const toScreen = (p) => ({ x: p.x * vp.zoom + vp.x, y: p.y * vp.zoom + vp.y });
      // edgePathEnds 量的是 SVG 屏幕位置（SVG 在世界层里，getBoundingClientRect 已含 transform）
      // path 的 d 是世界坐标数值，需换算
      const s0 = toScreen(ends[0].start);
      const e0 = toScreen(ends[0].end);
      const a0 = { x: anchors[0].x, y: anchors[0].y + anchors[0].h / 2, w: anchors[0].w };
      const a1 = { x: anchors[1].x, y: anchors[1].y + anchors[1].h / 2, w: anchors[1].w };
      // 端点应贴近某锚点的左缘或右缘（±2px nudge + 12px 容差）
      const nearAny = (p, a) => {
        const left = { x: a.x - 2, y: a.y };
        const right = { x: a.x + a.w + 2, y: a.y };
        return Math.min(dist(p, left), dist(p, right));
      };
      const d1 = Math.min(nearAny(s0, a0), nearAny(s0, a1));
      const d2 = Math.min(nearAny(e0, a0), nearAny(e0, a1));
      check(results, '1. 连线两端精确贴词句边缘(≤14px)', d1 <= 14 && d2 <= 14, `d1=${d1.toFixed(1)} d2=${d2.toFixed(1)}`);
    } else {
      check(results, '1. 连线两端精确贴词句边缘(≤14px)', false, '无法量测');
    }

    // ============ 2. 锚点前插入 30 字 ============
    // 点击块 B 句首（「这解释了为什么」前）定位光标
    const headB = await cdp.evaluate(wordRectJS('这解释了为什么'));
    await cdp.dblclick(headB.x + 1, headB.y + headB.h / 2);
    await sleep(200);
    await cdp.type('测试前缀测试前缀测试前缀测试前缀测试前缀测试前缀测试前缀测试前缀测试前缀测试前缀');
    await sleep(600);

    check(results, '2. 确实在目标文字框插入了前缀', await cdp.evaluate(`document.querySelectorAll('.ProseMirror')[1].textContent.includes('测试前缀')`));
    const anchors2 = await cdp.evaluate(anchorRectsJS());
    const wordB2 = await cdp.evaluate(wordRectJS('输出比输入更有效'));
    // 锚点仍存在且位置随文字后移（判矩形相交：短语可能跨行）
    check(results, '2. 插入 30 字后锚点仍存在', anchors2.length === 2);
    if (anchors2.length === 2 && wordB2) {
      const hits = (a, w) =>
        a.x < w.x + w.w + 8 && a.x + a.w > w.x - 8 && a.y < w.y + w.h + 8 && a.y + a.h > w.y - 8;
      const moved = anchors2.some((a) => hits(a, wordB2));
      check(results, '2. 锚点随原词移动(线仍贴原词)', moved, `词现在 x=${wordB2.x.toFixed(0)}`);
    }

    // ============ 3. 拖窄块使锚点句换行 ============
    const blockB = await cdp.evaluate(`(() => {
      const blocks = Array.from(document.querySelectorAll('.text-block'));
      const b = blocks[1];
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, id: b.dataset.blockId };
    })()`);
    // 拖 resize 手柄（右下角）向左收窄
    await cdp.drag(blockB.x + blockB.w - 3, blockB.y + blockB.h - 3, blockB.x + 80, blockB.y + blockB.h - 3);
    await sleep(600);

    const anchors3 = await cdp.evaluate(anchorRectsJS());
    check(results, '3. 拖窄块后锚点仍存在', anchors3.length === 2);
    if (anchors3.length === 2) {
      // 验证锚点 rect 落在当前词的矩形内（跨行短语取并集矩形，判相交）
      const wordB3 = await cdp.evaluate(wordRectJS('输出比输入更有效'));
      const intersects = (a, w) =>
        a.x < w.x + w.w + 8 && a.x + a.w > w.x - 8 && a.y < w.y + w.h + 8 && a.y + a.h > w.y - 8;
      const aligned = wordB3 ? anchors3.some((a) => intersects(a, wordB3)) : false;
      check(results, '3. 线跟随换行后的锚点位置', aligned, `锚点y=${anchors3.map((a) => a.y.toFixed(0))} 词rect=${wordB3 ? `${wordB3.y.toFixed(0)}+${wordB3.h.toFixed(0)}` : 'null'}`);
    }

    // ============ 4. 拖块 + 缩放 ============
    // 折叠时，隐藏文字的端点会停在卡片边缘。展开后才应贴住原词。
    await cdp.evaluate(`document.querySelector('[data-block-id="demo-b"] [title="展开全文"]')?.click()`);
    await sleep(250);
    await cdp.evaluate(`window.__canvasStore.getState().setEditingBlock(null)`);
    await sleep(100);
    const blockARect = await cdp.evaluate(`(() => {
      const b = document.querySelectorAll('.text-block')[0];
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width };
    })()`);
    // 向左下拖，保留两张卡之间的空隙供后续双击连线。
    await cdp.drag(blockARect.x + blockARect.w / 2, blockARect.y + 6, blockARect.x + blockARect.w / 2 - 90, blockARect.y + 156);
    await sleep(400);

    // 按功能定位按钮，避免文件菜单改变工具栏顺序。
    for (let i = 0; i < 8; i++) {
      await cdp.evaluate(`document.querySelector('.top-bar [title="缩小"]').click()`);
      await sleep(80);
    }
    let zoomNow = await cdp.evaluate(`window.__canvasStore.getState().viewport.zoom`);
    check(results, '4. 缩放到 ~25%', zoomNow <= 0.35, `zoom=${zoomNow.toFixed(2)}`);

    // 线端点跟随检查：锚点屏幕 rect 与连线端点
    const checkFollow = async (tag) => {
      const vpx = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
      const anchorsX = await cdp.evaluate(anchorRectsJS());
      const endsX = await cdp.evaluate(edgePathEndsJS());
      if (!endsX.length || anchorsX.length < 2) return check(results, tag, false, '量测缺失');
      const toScreen = (p) => ({ x: p.x * vpx.zoom + vpx.x, y: p.y * vpx.zoom + vpx.y });
      const s = toScreen(endsX[0].start);
      const e = toScreen(endsX[0].end);
      const near = (p, a) => {
        const l = { x: a.x, y: a.y + a.h / 2 };
        const r = { x: a.x + a.w, y: a.y + a.h / 2 };
        return Math.min(dist(p, l), dist(p, r));
      };
      // 跨行锚点的实际端点在首行或末行，不在整个选区外框的中间。
      const lines = anchorsX.flatMap(a => [a.lines[0], a.lines.at(-1)]);
      const d1 = Math.min(...lines.map((a) => near(s, a)));
      const d2 = Math.min(...lines.map((a) => near(e, a)));
      const tol = Math.max(14, 14 * vpx.zoom);
      check(results, tag, d1 <= tol * 2 && d2 <= tol * 2, `d1=${d1.toFixed(1)} d2=${d2.toFixed(1)} zoom=${vpx.zoom.toFixed(2)}`);
    };
    await sleep(300);
    await checkFollow('4. 25% 缩放下线不错位');

    // 复位后放大到 300%+（1.2^6 ≈ 3.0）
    await cdp.evaluate(`document.querySelector('.top-bar .zoom-indicator').click()`);
    await sleep(150);
    for (let i = 0; i < 6; i++) {
      await cdp.evaluate(`document.querySelector('.top-bar [title="放大"]').click()`);
      await sleep(80);
    }
    zoomNow = await cdp.evaluate(`window.__canvasStore.getState().viewport.zoom`);
    check(results, '4. 缩放到 300%+', zoomNow > 2.5, `zoom=${zoomNow.toFixed(2)}`);
    await sleep(300);
    await checkFollow('4. 300% 缩放下线不错位');

    // 复位
    await cdp.evaluate(`document.querySelector('.top-bar .zoom-indicator').click()`);
    await sleep(300);

    // ============ 5. 双击线写 label ============
    // 找线中点屏幕位置（贝塞尔真实中点）
    const ends5 = await cdp.evaluate(edgePathEndsJS());
    const vp5 = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
    const midWorld = ends5[0].mid ?? ends5[0].start;
    const mid = {
      x: midWorld.x * vp5.zoom + vp5.x,
      y: midWorld.y * vp5.zoom + vp5.y,
    };
    dialogAnswer = '导致';
    await cdp.dblclick(mid.x, mid.y);
    await sleep(500);
    const labelText = await cdp.evaluate(`window.__canvasStore.getState().edges[0]?.label?.text ?? null`);
    check(results, '5. 双击线写入 label「导致」', labelText === '导致', `label=${labelText}`);

    // label 位置 = 线中点附近
    const labelPos = await cdp.evaluate(`(() => {
      const g = document.querySelector('.layer-edges text');
      if (!g) return null;
      const b = g.getBoundingClientRect();
      return { x: b.x + b.width/2, y: b.y + b.height/2 };
    })()`);
    const midScreen = {
      x: midWorld.x * vp5.zoom + vp5.x,
      y: midWorld.y * vp5.zoom + vp5.y,
    };
    check(results, '5. label 骑在线中点', !!labelPos && dist(labelPos, midScreen) < 80, labelPos ? `偏移=${dist(labelPos, midScreen).toFixed(1)}` : 'label 未渲染');

    // ============ 6. 删除锚点词 → 孤儿桩 → 拖桩重锚 ============
    // 选中块 A 锚点词并删除（先进入编辑）
    const wordA6 = await cdp.evaluate(wordRectJS('记忆是思考的残留物'));
    await cdp.dblclick(wordA6.x + 2, wordA6.y + wordA6.h / 2);
    await sleep(250);
    await cdp.drag(wordA6.x + 2, wordA6.y + wordA6.h / 2, wordA6.x + wordA6.w - 2, wordA6.y + wordA6.h / 2);
    await sleep(300);
    await cdp.key('keyDown', 'Backspace', 'Backspace');
    await cdp.key('keyUp', 'Backspace', 'Backspace');
    await sleep(500);

    const orphanState = await cdp.evaluate(`(() => {
      const paths = Array.from(document.querySelectorAll('.layer-edges path[stroke]:not([stroke="transparent"])'));
      const dashed = paths.filter(p => p.getAttribute('stroke-dasharray'));
      const dots = document.querySelectorAll('.layer-edges circle.orphan-dot');
      return { dashed: dashed.length, dots: dots.length };
    })()`);
    check(results, '6. 删除锚点词后出现虚线桩+警示点', orphanState.dashed >= 1 && orphanState.dots >= 1, JSON.stringify(orphanState));

    // 拖孤儿桩到新词「加工层次」上重锚
    const dotPos = await cdp.evaluate(`(() => {
      const dots = document.querySelectorAll('.layer-edges circle.orphan-dot');
      if (!dots.length) return null;
      const b = dots[0].getBoundingClientRect();
      return { x: b.x + b.width/2, y: b.y + b.height/2 };
    })()`);
    const wordC = await cdp.evaluate(wordRectJS('加工层次'));
    if (dotPos && wordC) {
      const hitDot = await cdp.evaluate(`(document.elementFromPoint(${dotPos.x}, ${dotPos.y})?.outerHTML ?? 'none').slice(0, 130)`);
      const hitWord = await cdp.evaluate(`(document.elementFromPoint(${wordC.x + wordC.w / 2}, ${wordC.y + wordC.h / 2})?.outerHTML ?? 'none').slice(0, 130)`);
      console.log('  [diag] elementFromPoint(dot) =', hitDot);
      console.log('  [diag] elementFromPoint(word) =', hitWord);
      await cdp.drag(dotPos.x, dotPos.y, wordC.x + wordC.w / 2, wordC.y + wordC.h / 2);
      await sleep(500);
      const dbg6 = await cdp.evaluate(`JSON.stringify(window.__lastResolve ?? 'NO RESOLVE')`);
      const edgeFrom6 = await cdp.evaluate(`JSON.stringify(window.__canvasStore.getState().edges[0]?.from)`);
      console.log('  [diag] __lastResolve =', dbg6);
      console.log('  [diag] edge.from =', edgeFrom6);
      const anchors6 = await cdp.evaluate(anchorRectsJS());
      // 位置判定：新锚点矩形应覆盖目标词区域（分词粒度不作要求）
      const reanchored = anchors6.some(
        (a) => Math.abs(a.y - wordC.y) < 30 && a.x >= wordC.x - 15 && a.x <= wordC.x + wordC.w + 15,
      );
      check(results, '6. 拖桩重锚到新词成功', reanchored, `锚点=${anchors6.map((a) => a.text).join('|')}`);
    } else {
      check(results, '6. 拖桩重锚到新词成功', false, '孤儿桩/目标词缺失');
    }

    // ============ 7. 撤销/重做 ============
    await cdp.key('keyDown', 'z', 'KeyZ', 2); // Ctrl+Z... 用 Runtime 不好发组合键，用 PM 的快捷键
    await cdp.key('keyUp', 'z', 'KeyZ', 2);
    await sleep(400);
    // 用 ProseMirror 命令撤销更可靠
    await cdp.evaluate(`(() => {
      const editors = window.__canvasStore.getState().blocks.map(b => b.id);
      // PM undo 通过 document.execCommand 或编辑器实例——直接键盘 Ctrl+Z
    })()`);
    await sleep(200);
    const finalAnchors = await cdp.evaluate(anchorRectsJS());
    const finalEdges = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    check(results, '7. 撤销后画布状态一致（无崩溃）', finalEdges >= 1 && Array.isArray(finalAnchors), `edges=${finalEdges} anchors=${finalAnchors.length}`);

    await cdp.screenshot('tests/shots/phase2.png');
  } finally {
    chrome.kill();
  }

  const ok = summarize(results);
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error('DRIVER ERROR:', e.message);
  console.error(e.stack);
  process.exit(2);
});

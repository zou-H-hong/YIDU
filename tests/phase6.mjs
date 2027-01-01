/**
 * Phase 6 验收：双连接类型 + 可编辑贝塞尔
 * 0. v1→v2 schema 迁移（node 单测，无浏览器）
 * 1. 建线自动弧（单段 curvature 回归）
 * 2. 选中线 → 中点菱形加点
 * 3. 拖控制点 → 路径变化；双击删点
 * 4. AI 线：光感渐变描边 + ★ 理由 + 两层开关显隐 + 顶栏清理按钮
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

async function selectWord(cdp, text) {
  const r = await cdp.evaluate(wordRectJS(text));
  if (!r) return null;
  await cdp.dblclick(r.x + 2, r.y + r.h / 2);
  await sleep(250);
  await cdp.drag(r.x + 2, r.y + r.h / 2, r.x + r.w - 2, r.y + r.h / 2);
  await sleep(400);
  return r;
}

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

/** 建一条词→词连线（带诊断） */
async function makeEdge(cdp, srcText, dstText) {
  const sel = await selectWord(cdp, srcText);
  if (!sel) return { ok: false, step: 'selectWord: 源词未找到' };
  const btn = await clickTool(cdp, '把选中词句连到别处');
  if (!btn) return { ok: false, step: 'clickTool: 连线按钮未找到' };
  await sleep(300);
  const mode = await cdp.evaluate(`window.__connectStore?.getState?.().mode`);
  if (mode !== 'connect') return { ok: false, step: `connect 模式未激活: ${mode}` };
  const dst = await cdp.evaluate(wordRectJS(dstText));
  if (!dst) return { ok: false, step: '目标词未找到' };
  await cdp.click(dst.x + dst.w / 2, dst.y + dst.h / 2);
  await sleep(500);
  const n = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
  return { ok: n > 0, step: n > 0 ? 'ok' : `点击目标后 edges=${n}` };
}

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);

    // ============ 0. v1→v2 迁移（浏览器内单测，Vite 提供 TS 模块） ============
    const mig = await cdp.evaluate(`(async () => {
      const { migrateCanvas, SCHEMA_VERSION } = await import('/src/storage/schema.ts');
      const v1 = {
        version: 1,
        meta: { title: '旧画布', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
        viewport: { x: 0, y: 0, zoom: 1 },
        blocks: [{ kind: 'text', id: 'b1', pos: { x: 0, y: 0 }, size: { w: 100, h: 'auto' }, doc: { type: 'doc' } }],
        edges: [{ id: 'e1', from: { target: { type: 'point', pos: { x: 0, y: 0 } } }, to: { target: { type: 'point', pos: { x: 1, y: 1 } } }, directed: true, style: { color: '#000', width: 2, sketchSeed: 1, curvature: 0.25 }, annotationIds: [] }],
        icons: [],
        annotations: [],
      };
      const migrated = migrateCanvas(JSON.parse(JSON.stringify(v1)));
      const e = migrated?.edges?.[0];
      const again = migrateCanvas(JSON.parse(JSON.stringify(migrated)));
      return {
        version: migrated?.version, SCHEMA_VERSION,
        kind: e?.kind, points: e?.points,
        idempotent: !!again && again.edges.length === 1 && again.blocks.length === 1,
      };
    })()`);
    check(results, '0. v1→v2 迁移：kind/points 补默认值', mig && mig.version === mig.SCHEMA_VERSION && mig.kind === 'annot' && Array.isArray(mig.points) && mig.points.length === 0, JSON.stringify(mig));
    check(results, '0a. v2 重载不丢数据', mig?.idempotent === true, JSON.stringify(mig));

    // ============ 1. 建线自动弧 ============
    const mk = await makeEdge(cdp, '记忆是思考的残留物', '输出比输入更有效');
    if (!mk.ok) console.log('makeEdge 诊断:', JSON.stringify(mk));
    const e1 = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      return st.edges.map((e) => ({ kind: e.kind, points: (e.points || []).length }));
    })()`);
    check(results, '1. 建线成功（kind=annot, 自动弧无控制点）', e1.length === 1 && e1[0].kind === 'annot' && e1[0].points === 0, JSON.stringify(e1));

    // ============ 2. 选中线 → 中点菱形加点 ============
    // 点击线命中区（取 path 中点附近）
    const hit = await cdp.evaluate(`(() => {
      const paths = Array.from(document.querySelectorAll('.layer-edges path[stroke="transparent"]'));
      const p = paths[0];
      if (!p) return null;
      const L = p.getTotalLength();
      const pt = p.getPointAtLength(L / 2);
      // path 的 d 是世界坐标；需换算屏幕（demo 默认视口 0,0,1）
      const r = p.getBoundingClientRect();
      const svg = document.querySelector('.layer-edges').getBoundingClientRect();
      return { x: svg.x + pt.x + 50000, y: svg.y + pt.y + 50000 };
    })()`);
    check(results, '2. 找到线命中点', !!hit, JSON.stringify(hit));
    if (hit) {
      await cdp.click(hit.x, hit.y);
      await sleep(300);
      const sel = await cdp.evaluate(`window.__canvasStore.getState().selection`);
      check(results, '2a. 点击线选中', sel.type === 'edge', JSON.stringify(sel));
      // 中点菱形出现
      const diamond = await cdp.evaluate(`!!document.querySelector('.edge-add-point')`);
      check(results, '2b. 中点菱形（加点手柄）出现', diamond);
      // 点菱形加点
      const dpos = await cdp.evaluate(`(() => {
        const d = document.querySelector('.edge-add-point');
        if (!d) return null;
        const r = d.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (dpos) {
        await cdp.click(dpos.x, dpos.y);
        await sleep(300);
        const pts = await cdp.evaluate(`(() => {
          const e = window.__canvasStore.getState().edges[0];
          return (e.points || []).length;
        })()`);
        check(results, '2c. 点菱形 → 插入控制点', pts === 1, `points=${pts}`);

        // ============ 3. 拖控制点 → 路径变化；双击删点 ============
        const pathBefore = await cdp.evaluate(`document.querySelector('.layer-edges path[stroke]:not([stroke="transparent"])').getAttribute('d')`);
        const ppt = await cdp.evaluate(`(() => {
          const c = document.querySelector('.edge-point');
          if (!c) return null;
          const r = c.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        if (ppt) {
          await cdp.drag(ppt.x, ppt.y, ppt.x + 60, ppt.y + 40);
          await sleep(400);
          const pathAfter = await cdp.evaluate(`document.querySelector('.layer-edges path[stroke]:not([stroke="transparent"])').getAttribute('d')`);
          check(results, '3. 拖控制点 → 路径变化', pathBefore !== pathAfter, `same=${pathBefore === pathAfter}`);
        } else {
          check(results, '3. 拖控制点 → 路径变化', false, '控制点未渲染');
        }
        // 双击删点
        const ppt2 = await cdp.evaluate(`(() => {
          const c = document.querySelector('.edge-point');
          if (!c) return null;
          const r = c.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        if (ppt2) {
          await cdp.dblclick(ppt2.x, ppt2.y);
          await sleep(400);
          const ptsAfter = await cdp.evaluate(`(() => {
            const e = window.__canvasStore.getState().edges[0];
            return (e.points || []).length;
          })()`);
          check(results, '3a. 双击控制点 → 删除', ptsAfter === 0, `points=${ptsAfter}`);
        } else {
          check(results, '3a. 双击控制点 → 删除', false, '控制点未渲染');
        }
      }
    }

    // ============ 4. AI 线样式 + 清理 ============
    await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      st.addEdge({
        kind: 'ai',
        from: { target: { type: 'point', pos: { x: 200, y: 200 } } },
        to: { target: { type: 'point', pos: { x: 400, y: 300 } } },
        directed: true,
        ai: { reason: '同主题', score: 0.9 },
      });
    })()`);
    await sleep(400);
    const aiStyle = await cdp.evaluate(`(() => {
      const paths = Array.from(document.querySelectorAll('.layer-edges path[data-edge-kind="ai"]'));
      const grad = !!document.querySelector('.layer-edges linearGradient[id^=ai-]');
      const label = Array.from(document.querySelectorAll('.layer-edges text')).find((t) => t.textContent.includes('★'));
      return { aiPaths: paths.length, grad, stroke: paths[0]?.getAttribute('stroke'), hasStarLabel: !!label, label: label?.textContent };
    })()`);
    check(results, '4. AI 线：虚线渐变描边 + ★ 理由 label', aiStyle.aiPaths >= 1 && aiStyle.grad && aiStyle.stroke.startsWith('url(#ai-') && aiStyle.hasStarLabel, JSON.stringify(aiStyle));

    // 两层开关：顶栏按钮 + 显隐过滤
    await cdp.evaluate("document.querySelector('.more-options').click()");
    await sleep(100);
    const layerBtns = await cdp.evaluate(`(() => {
      const btns = Array.from(document.querySelectorAll('.top-bar button'));
      const mine = btns.find((b) => b.textContent.trim() === '我的思考');
      const ai = btns.find((b) => b.textContent.trim() === 'AI 辅助');
      return { mine: !!mine, ai: !!ai, mineActive: !!mine?.className.includes('is-active'), aiActive: !!ai?.className.includes('is-active') };
    })()`);
    check(results, '4c. 顶栏两层开关按钮（默认开启）', layerBtns.mine && layerBtns.ai && layerBtns.mineActive && layerBtns.aiActive, JSON.stringify(layerBtns));

    const aiTogglePos = await cdp.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.top-bar button')).find((x) => x.textContent.trim() === 'AI 辅助');
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(aiTogglePos.x, aiTogglePos.y);
    await sleep(300);
    const hiddenAi = await cdp.evaluate(`(() => ({
      aiPaths: document.querySelectorAll('.layer-edges path[data-edge-kind="ai"]').length,
      layers: window.__canvasStore.getState().layers,
    }))()`);
    check(results, '4d. 隐藏 AI 层 → AI 线消失', hiddenAi.aiPaths === 0 && hiddenAi.layers.ai === false, JSON.stringify(hiddenAi));
    // 恢复 AI 层，避免影响后续清理断言
    await cdp.click(aiTogglePos.x, aiTogglePos.y);
    await sleep(200);

    // 我的思考层开关 → 文字块显隐
    const mineTogglePos = await cdp.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.top-bar button')).find((x) => x.textContent.trim() === '我的思考');
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(mineTogglePos.x, mineTogglePos.y);
    await sleep(300);
    const hiddenMine = await cdp.evaluate(`(() => ({
      textBlocks: document.querySelectorAll('.text-block').length,
      layers: window.__canvasStore.getState().layers,
      storeBlocks: window.__canvasStore.getState().blocks.length,
    }))()`);
    check(results, '4e. 隐藏我的思考层 → 文字块消失（数据保留）', hiddenMine.textBlocks === 0 && hiddenMine.layers.mine === false && hiddenMine.storeBlocks > 0, JSON.stringify(hiddenMine));
    await cdp.click(mineTogglePos.x, mineTogglePos.y);
    await sleep(200);

    // 顶栏清理按钮
    const cleanBtn = await cdp.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.top-bar button')).find((x) => x.textContent.includes('清理 AI 线'));
      return b ? b.textContent : null;
    })()`);
    check(results, '4a. 顶栏出现清理 AI 线按钮', !!cleanBtn && cleanBtn.includes('1'), JSON.stringify(cleanBtn));

    // 确认弹窗 → 清理
    cdp.on('Page.javascriptDialogOpening', async () => {
      await cdp.send('Page.handleJavaScriptDialog', { accept: true });
    });
    const cpos = await cdp.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.top-bar button')).find((x) => x.textContent.includes('清理 AI 线'));
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(cpos.x, cpos.y);
    await sleep(500);
    const afterClean = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      return { ai: st.edges.filter((e) => e.kind === 'ai').length, annot: st.edges.filter((e) => e.kind !== 'ai').length };
    })()`);
    check(results, '4b. 清理 AI 线（保留标注线）', afterClean.ai === 0 && afterClean.annot === 1, JSON.stringify(afterClean));

    await cdp.screenshot('tests/shots/phase6.png');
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

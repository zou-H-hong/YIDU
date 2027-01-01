/**
 * Phase 3 验收：本地文件夹持久化闭环。
 * 1. 建块 + 词句连线（真实 UI）
 * 2. 注入内存 mock 文件夹（模拟 showDirectoryPicker）
 * 3. 打开文件夹 → 自动保存 → 校验 JSON 含锚点 mark
 * 4. 新建清空 → 重开 → 画布/连线/锚点完整恢复
 * 5. 恢复后拖块，连线端点仍贴词（锚点量测重建成功）
 */
import { launchChrome, connect, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

const MOCK_FS = `
window.__fsMock = (() => {
  const files = {};
  const dirs = {};
  function fileHandle(name) {
    return {
      kind: 'file', name,
      async getFile() {
        const f = files[name];
        if (f === undefined) throw new DOMException('NotFound', 'NotFoundError');
        if (f instanceof Blob) return new File([f], name, { type: f.type });
        return new File([f], name, { type: 'application/json' });
      },
      async createWritable() {
        const chunks = [];
        return {
          async write(d) { chunks.push(d); },
          async close() {
            files[name] = chunks.length === 1 ? chunks[0] : new Blob(chunks);
          },
        };
      },
    };
  }
  function dirHandle(name) {
    return {
      kind: 'directory', name,
      async getFileHandle(n, opts) {
        if (files[n] === undefined) {
          if (opts && opts.create) files[n] = '';
          else throw new DOMException('NotFound', 'NotFoundError');
        }
        return fileHandle(n);
      },
      async getDirectoryHandle(n, opts) {
        if (!dirs[n]) {
          if (opts && opts.create) dirs[n] = dirHandle(n);
          else throw new DOMException('NotFound', 'NotFoundError');
        }
        return dirs[n];
      },
      async *values() {
        for (const n of Object.keys(files)) yield fileHandle(n);
        for (const n of Object.keys(dirs)) yield dirs[n];
      },
    };
  }
  return { root: dirHandle('mock-notes'), files, dirs };
})();
window.showDirectoryPicker = async () => window.__fsMock.root;
`;

const wordRectJS = (text) => `(() => {
  const T = ${JSON.stringify(text)};
  for (const el of document.querySelectorAll('.text-block')) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = []; let full = ''; let n;
    while ((n = walker.nextNode())) { nodes.push({ node: n, start: full.length }); full += n.data; }
    const i = full.indexOf(T);
    if (i < 0) continue;
    const locate = (abs) => { for (let k = nodes.length - 1; k >= 0; k--) { if (abs >= nodes[k].start) return { node: nodes[k].node, offset: Math.min(abs - nodes[k].start, nodes[k].node.data.length) }; } return null; };
    const s = locate(i), e = locate(i + T.length);
    if (!s || !e) continue;
    const r = document.createRange(); r.setStart(s.node, s.offset); r.setEnd(e.node, e.offset);
    const b = r.getBoundingClientRect();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }
  return null;
})()`;

const anchorRectsJS = `Array.from(document.querySelectorAll('span[data-anchor-id]')).map(s => {
  const b = s.getBoundingClientRect();
  return { id: s.getAttribute('data-anchor-id'), x: b.x, y: b.y, w: b.width, h: b.height, text: s.textContent };
})`;

const edgePathEndsJS = `(() => {
  const paths = Array.from(document.querySelectorAll('.layer-edges path[stroke]:not([stroke="transparent"])'));
  return paths.map(p => {
    const d = p.getAttribute('d');
    const nums = d.match(/-?[\\d.]+/g).map(Number);
    return { start: { x: nums[0], y: nums[1] }, end: { x: nums[nums.length-2], y: nums[nums.length-1] } };
  });
})()`;

async function clickBtn(cdp, text) {
  let pos = await cdp.evaluate(`(() => {
    const b = Array.from(document.querySelectorAll('.top-bar .tool-btn')).find(b => b.textContent.trim() === ${JSON.stringify(text)});
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width/2, y: r.y + r.height/2 };
  })()`);
  if (!pos) {
    // 文件操作收纳在「文件 ▾ / 📁 xxx ▾」弹层中
    const menuPos = await cdp.evaluate(`(() => {
      const b = document.querySelector('.top-menu-wrap > .tool-btn');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width/2, y: r.y + r.height/2 };
    })()`);
    if (menuPos) {
      await cdp.click(menuPos.x, menuPos.y);
      await sleep(120);
      pos = await cdp.evaluate(`(() => {
        const b = Array.from(document.querySelectorAll('.top-menu-pop .tool-btn')).find(b => b.textContent.trim() === ${JSON.stringify(text)});
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width/2, y: r.y + r.height/2 };
      })()`);
    }
  }
  if (!pos) throw new Error('按钮未找到: ' + text);
  await cdp.click(pos.x, pos.y);
  await sleep(350);
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function checkFollow(cdp, tag) {
  const vp = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
  const anchors = await cdp.evaluate(anchorRectsJS);
  const ends = await cdp.evaluate(edgePathEndsJS);
  if (!ends.length || anchors.length < 2) return check(results, tag, false, '量测缺失');
  const toScreen = (p) => ({ x: p.x * vp.zoom + vp.x, y: p.y * vp.zoom + vp.y });
  const near = (p, a) => {
    const l = { x: a.x, y: a.y + a.h / 2 };
    const r = { x: a.x + a.w, y: a.y + a.h / 2 };
    return Math.min(dist(p, l), dist(p, r));
  };
  const d1 = Math.min(...anchors.map((a) => near(toScreen(ends[0].start), a)));
  const d2 = Math.min(...anchors.map((a) => near(toScreen(ends[0].end), a)));
  const tol = Math.max(16, 16 * vp.zoom);
  check(results, tag, d1 <= tol * 2 && d2 <= tol * 2, `d1=${d1.toFixed(1)} d2=${d2.toFixed(1)}`);
}

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();

    // 弹窗一律接受（新建确认等）
    cdp.on('Page.javascriptDialogOpening', async () => {
      await cdp.send('Page.handleJavaScriptDialog', { accept: true, promptText: '' });
    });

    // 注入 mock 文件夹（覆盖真实 picker）：新文档注入 + 加载后双保险
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: MOCK_FS });
    await cdp.send('Page.navigate', { url: `${BASE}/#demo` });
    await sleep(1800);
    await cdp.evaluate(MOCK_FS);
    const mockReady = await cdp.evaluate(`typeof window.showDirectoryPicker === 'function' && !!window.__fsMock`);
    check(results, '准备：mock 文件夹已注入', mockReady);

    // ---- 1. 建词句连线 ----
    const wordA = await cdp.evaluate(wordRectJS('记忆是思考的残留物'));
    check(results, '准备：demo 块就绪', !!wordA);
    await cdp.dblclick(wordA.x + 2, wordA.y + wordA.h / 2); // 双击进入编辑
    await sleep(250);
    await cdp.drag(wordA.x + 2, wordA.y + wordA.h / 2, wordA.x + wordA.w - 2, wordA.y + wordA.h / 2);
    await sleep(400);
    const btnPos = await cdp.evaluate(`(() => {
      const b = Array.from(document.querySelectorAll('.selection-toolbar .tool-btn')).find(b => b.textContent.trim() === '连线');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width/2, y: r.y + r.height/2 };
    })()`);
    if (btnPos) await cdp.click(btnPos.x, btnPos.y);
    await sleep(300);
    const wordB = await cdp.evaluate(wordRectJS('输出比输入更有效'));
    await cdp.click(wordB.x + wordB.w / 2, wordB.y + wordB.h / 2);
    await sleep(500);
    const edges1 = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    check(results, '1. 词句连线已建立', edges1 === 1, `edges=${edges1}`);

    // ---- 2. 打开 mock 文件夹 ----
    await clickBtn(cdp, '打开文件夹');
    const connected = await cdp.evaluate(`document.querySelector('.save-status').title.includes('mock-notes')`);
    check(results, '2. 文件夹已连接', connected);

    // ---- 3. 自动保存（debounce 2s） ----
    await sleep(3000);
    const saveShown = await cdp.evaluate(`document.querySelector('.save-status').classList.contains('is-saved')`);
    const jsonCheck = await cdp.evaluate(`(() => {
      const f = window.__fsMock.files;
      const name = Object.keys(f).find(n => n.endsWith('.canvas.json') && !n.endsWith('.bak'));
      if (!name) return { ok: false, reason: 'no file', files: Object.keys(f) };
      const raw = f[name];
      const text = typeof raw === 'string' ? raw : null;
      if (!text) return { ok: false, reason: 'not text' };
      const j = JSON.parse(text);
      const anchors = JSON.stringify(j.blocks).match(/"anchor"/g);
      return {
        ok: true, name,
        blocks: j.blocks.length,
        edges: j.edges.length,
        anchorMarks: anchors ? anchors.length : 0,
        version: j.version,
      };
    })()`);
    check(results, '3. 自动保存触发(状态)', saveShown);
    check(results, '3. JSON 落盘且含锚点 mark', jsonCheck.ok && jsonCheck.anchorMarks === 2 && jsonCheck.edges === 1,
      JSON.stringify(jsonCheck));

    // ---- 4. 新建清空 → 重开恢复 ----
    await clickBtn(cdp, '新建');
    const blocksAfterNew = await cdp.evaluate(`document.querySelectorAll('.text-block').length`);
    check(results, '4. 新建后画布清空', blocksAfterNew === 0, `blocks=${blocksAfterNew}`);

    await clickBtn(cdp, '打开文件夹');
    await sleep(800);
    await cdp.evaluate("document.querySelector('.library-panel .library-list > button')?.click()");
    await sleep(500);
    const restored = await cdp.evaluate(`({
      blocks: document.querySelectorAll('.text-block').length,
      edges: window.__canvasStore.getState().edges.length,
    })`);
    check(results, '4. 重开恢复块与连线', restored.blocks === 2 && restored.edges === 1, JSON.stringify(restored));

    await sleep(600); // 等锚点量测
    const anchors4 = await cdp.evaluate(anchorRectsJS);
    check(results, '4. 锚点 mark 恢复（2 个）', anchors4.length === 2,
      anchors4.map((a) => a.text).join('|'));

    // ---- 5. 恢复后连线仍贴词 ----
    await checkFollow(cdp, '5. 恢复后连线端点贴词');
    await cdp.evaluate(`window.__canvasStore.getState().setEditingBlock(null)`);
    await sleep(100);
    const body = await cdp.evaluate(`(() => {
      const b = document.querySelector('.text-block');
      const r = b.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width };
    })()`);
    await cdp.drag(body.x + body.w / 2, body.y + 6, body.x + body.w / 2 + 130, body.y + 96);
    await sleep(400);
    await checkFollow(cdp, '5. 拖块后连线跟随');

    await cdp.screenshot('tests/shots/phase3.png');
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

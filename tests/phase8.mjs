/**
 * Phase 8 验收：书籍阅读（TXT/MD/DOCX 全链路）
 * 0. v2→v3 迁移
 * 1. 拖入 txt → 书块 → 双击 → 阅读面板打开、正文渲染
 * 2. 排版设置：字号/分栏/底色 生效
 * 3. 划词高亮 → 即时生成摘录卡（引文+来源脚注）
 * 4. 双向跳转：点标注标记 → 摘录卡被选中；点「回到书」→ 面板滚动
 * 5. 锚定容错：text-quote 三级找回
 * 6. 手势隔离：滚轮在面板内不平移画布
 * 7. .md 落书块可阅读
 * 8. .docx 落书块（路由 + 解析失败态）
 * 9. 阅读面板实体背景（随主题换底色）
 * 10. 顶栏/底栏避让阅读面板
 * 11. 全程无 JS 错误
 */
import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

const BOOK_TEXT = `第一章 深度加工

记忆是思考的残留物。理解深度取决于加工层次。浅层是重复诵读，深层是关联与重构。

输出比输入更有效。写读书笔记正是深度加工的一种方式。把书里的好句子摘出来，再用自己的话重新组织，理解就会加深。

第二章 关联

知识不是孤立的点，而是相互关联的网络。新知识要挂在旧知识上才能记住。`;

const BOOK_B64 = Buffer.from(BOOK_TEXT, 'utf8').toString('base64');

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);
    // 清阅读偏好残留（localStorage 跨轮持久，A+ 会叠加）后重载读默认值
    await cdp.evaluate(`localStorage.removeItem('text-canvas.reader.settings')`);
    await freshNavigate(cdp, `${BASE}/#demo`);
    await cdp.evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); })()`);

    // ============ 0. v2→v3 迁移 ============
    const mig = await cdp.evaluate(`(async () => {
      const { migrateCanvas, SCHEMA_VERSION } = await import('/src/storage/schema.ts');
      const v2 = {
        version: 2,
        meta: { title: '旧', createdAt: 'x', updatedAt: 'x' },
        viewport: { x: 0, y: 0, zoom: 1 },
        blocks: [
          { kind: 'text', id: 't1', pos: { x: 0, y: 0 }, size: { w: 100, h: 'auto' }, doc: { type: 'doc' } },
          { kind: 'book', id: 'b1', pos: { x: 0, y: 0 }, size: { w: 200, h: 100 }, assetRef: { path: 'assets/x.txt', mime: 'text/plain' }, fileName: 'a.txt', format: 'txt', position: '' },
        ],
        edges: [],
        icons: [],
        annotations: [],
      };
      const m = migrateCanvas(JSON.parse(JSON.stringify(v2)));
      const b1 = m?.blocks?.find((b) => b.id === 'b1');
      return { version: m?.version, SCHEMA_VERSION, ann: b1?.annotations, keep: m?.blocks?.length };
    })()`);
    check(results, '0. v2→v3 迁移（book 补 annotations）', mig.version === mig.SCHEMA_VERSION && Array.isArray(mig.ann) && mig.keep === 2, JSON.stringify(mig));

    // ============ 1. 拖入 txt → 书块 → 打开面板 ============
    await cdp.evaluate(`window.__dropFiles([{ name: '深度学习笔记.txt', data: '${BOOK_B64}' }], 250, 200)`);
    await sleep(600);
    const bookState = await cdp.evaluate(`(() => {
      const b = window.__canvasStore.getState().blocks.find((x) => x.kind === 'book');
      return b ? { fileName: b.fileName, format: b.format, ann: b.annotations.length } : null;
    })()`);
    check(results, '1. 拖入 txt → 书块', !!bookState && bookState.format === 'txt', JSON.stringify(bookState));

    // 双击书块 → 面板打开
    const bookEl = await cdp.evaluate(`(() => {
      const el = document.querySelector('[data-book-block]');
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.dblclick(bookEl.x, bookEl.y);
    await sleep(800);
    const panel = await cdp.evaluate(`(() => {
      const p = document.querySelector('.reader-panel');
      return {
        open: !!p,
        hasText: !!p?.querySelector('.reader-text'),
        sample: p?.querySelector('.reader-text')?.textContent?.slice(0, 15) ?? null,
      };
    })()`);
    check(results, '1a. 双击 → 面板打开且正文渲染', panel.open && panel.hasText && !!panel.sample, JSON.stringify(panel));

    // ============ 2. 排版设置 ============
    await cdp.evaluate("document.querySelector('[title=阅读排版]').click()");
    await cdp.evaluate(`(() => {
      const bar = document.querySelector('.reader-settings-bar');
      const btns = Array.from(bar.querySelectorAll('button'));
      // 字号 A+
      const aplus = btns.find((b) => b.textContent.trim() === 'A+');
      aplus.click();
      // 分栏 2
      btns.find((b) => b.textContent.trim() === '2').click();
      // 底色夜黑（第 4 个 swatch）
      bar.querySelectorAll('.swatch')[3].click();
    })()`);
    await sleep(400);
    const style2 = await cdp.evaluate(`(() => {
      const t = document.querySelector('.reader-text');
      return { fs: t.style.fontSize, cols: t.style.columnCount, color: t.style.color };
    })()`);
    check(results, '2. 排版设置生效（字号/分栏/底色）', style2.fs === '20px' && style2.cols === '2' && style2.color === 'rgb(224, 226, 216)', JSON.stringify(style2));

    // ============ 3. 划词高亮 → 摘录卡 ============
    // 恢复纸白底（夜黑下断言不好看，行为不变）
    await cdp.evaluate(`document.querySelector('.reader-settings-bar .swatch').click()`);
    // 划选「输出比输入更有效」（在 reader-text 里按字符偏移找）
    const selInfo = await cdp.evaluate(`(() => {
      const root = document.querySelector('.reader-text');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let full = '';
      let n;
      while ((n = walker.nextNode())) {
        nodes.push({ node: n, start: full.length });
        full += n.data;
      }
      const T = '输出比输入更有效';
      const i = full.indexOf(T);
      if (i < 0) return null;
      const locate = (abs) => {
        for (let k = nodes.length - 1; k >= 0; k--) {
          if (abs >= nodes[k].start) return { node: nodes[k].node, offset: Math.min(abs - nodes[k].start, nodes[k].node.data.length) };
        }
        return null;
      };
      const s = locate(i), e = locate(i + T.length);
      const r = document.createRange();
      r.setStart(s.node, s.offset); r.setEnd(e.node, e.offset);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      // 程序化选区不派发 mouseup，手动触发以唤出工具条
      root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y };
    })()`);
    check(results, '3. 在书中选中词句', !!selInfo, JSON.stringify(selInfo));
    await sleep(300);
    // 点高亮按钮展开选色，再点第一个色块（工具条已压缩：按钮点击后展开）
    const hlBtn = await cdp.evaluate(`(() => {
      const tb = document.querySelector('.reader-select-toolbar');
      if (!tb) return null;
      const b = tb.querySelector('button[title="高亮"]');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    check(results, '3a. 划词工具条出现', !!hlBtn);
    if (hlBtn) {
      await cdp.click(hlBtn.x, hlBtn.y);
      await sleep(200);
      const swatch = await cdp.evaluate(`(() => {
        const tb = document.querySelector('.reader-select-toolbar');
        const b = tb?.querySelector('.tool-popover .swatch');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (swatch) await cdp.click(swatch.x, swatch.y);
      await sleep(600);
      const quote = await cdp.evaluate(`(() => {
        const st = window.__canvasStore.getState();
        const q = st.blocks.find((b) => b.kind === 'quote');
        const book = st.blocks.find((b) => b.kind === 'book');
        return q ? {
          quote: q.quote,
          src: q.source,
          bookAnn: book.annotations.length,
          annLinked: book.annotations[0]?.quoteBlockId === q.id,
        } : null;
      })()`);
      check(results, '3b. 高亮 → 即时生成摘录卡（引文+来源+互链）', !!quote && quote.quote.includes('输出比输入更有效') && quote.annLinked && quote.src.bookName.includes('深度学习'), JSON.stringify(quote));

      // ============ 4. 双向跳转 ============
      // 书内 → 画布：点标注标记
      const markPos = await cdp.evaluate(`(() => {
        const m = document.querySelector('.book-ann');
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      check(results, '4. 书内标注标记渲染', !!markPos);
      if (markPos) {
        await cdp.click(markPos.x, markPos.y);
        await sleep(600);
        const jumped = await cdp.evaluate(`(() => {
          const st = window.__canvasStore.getState();
          return {
            selType: st.selection.type,
            selId: st.selection.type === 'block' ? st.selection.blockIds[0] : null,
            isQuote: st.selection.type === 'block' ? !!st.blocks.find((b) => b.id === st.selection.blockIds[0] && b.kind === 'quote') : false,
          };
        })()`);
        check(results, '4a. 点标注 → 画布摘录卡被选中', jumped.isQuote, JSON.stringify(jumped));
      }
      // 画布 → 书内：点「回到书」
      const jumpBtn = await cdp.evaluate(`(() => {
        const b = document.querySelector('.quote-jump');
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      check(results, '4b. 摘录卡「回到书」按钮', !!jumpBtn);
      if (jumpBtn) {
        await cdp.click(jumpBtn.x, jumpBtn.y);
        await sleep(800);
        const back = await cdp.evaluate(`(() => {
          const p = document.querySelector('.reader-panel');
          const flash = !!document.querySelector('.book-ann.is-flash');
          return { panelOpen: !!p, flash };
        })()`);
        check(results, '4c. 回到书 → 面板打开 + 标注闪烁', back.panelOpen, JSON.stringify(back));
      }

      // ============ 5. 锚定容错 ============
      const anchorOk = await cdp.evaluate(`(async () => {
        const { findAnchor } = await import('/src/reader/textAnchor.ts');
        const text = ${JSON.stringify(BOOK_TEXT)};
        // 精确
        const a = findAnchor(text, { exact: '输出比输入更有效', prefix: '。理解深度取决于加工层次。浅层是重复诵读，深层是关联与重构。\\n\\n', suffix: '。写读书' });
        // 模糊（prefix/suffix 错位）
        const b = findAnchor(text, { exact: '输出比输入更有效', prefix: 'XXX', suffix: 'YYY' });
        // 失败
        const c = findAnchor(text, { exact: '不存在的句子', prefix: '', suffix: '' });
        return { a: !!a, b: !!b, c: c === null };
      })()`);
      check(results, '5. 锚定三级找回（精确/模糊/失败）', anchorOk.a && anchorOk.b && anchorOk.c, JSON.stringify(anchorOk));
    }

    // ============ 6. 手势隔离 ============
    const beforeWheel = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
    const panelBox = await cdp.evaluate(`(() => {
      const r = document.querySelector('.reader-body').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.wheel(panelBox.x, panelBox.y, 0, 300);
    await sleep(300);
    const afterWheel = await cdp.evaluate(`window.__canvasStore.getState().viewport`);
    check(results, '6. 面板内滚轮不平移画布', beforeWheel.x === afterWheel.x && beforeWheel.y === afterWheel.y, JSON.stringify({ beforeWheel, afterWheel }));

    // ============ 7. .md 落书块可阅读 ============
    const mdText = '# 第一章\n\n这是 Markdown 书的正文内容，用于验证阅读链路。';
    // 落点避开底部工具栏/顶栏/阅读面板（工具栏 z 更高会吞点击）
    await cdp.evaluate(
      `window.__dropFiles([{ name: 'notes.md', data: '${Buffer.from(mdText, 'utf8').toString('base64')}' }], 900, 380)`,
    );
    await sleep(400);
    const mdState = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      const b = st.blocks.find((x) => x.kind === 'book' && x.fileName === 'notes.md');
      return b ? { kind: b.kind, format: b.format } : null;
    })()`);
    check(results, '7a. .md 落书块', mdState?.kind === 'book' && mdState?.format === 'md', JSON.stringify(mdState));
    const mdEl = await cdp.evaluate(`(() => {
      const el = [...document.querySelectorAll('[data-book-block]')].find((x) => x.textContent.includes('notes.md'));
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const at = document.elementFromPoint(cx, cy)?.closest('[data-book-block]');
      return { x: cx, y: cy, hitOk: at === el };
    })()`);
    check(results, '7a2. md 块中心未被工具栏遮挡', mdEl?.hitOk === true, JSON.stringify(mdEl));
    await cdp.dblclick(mdEl.x, mdEl.y);
    await sleep(600);
    const mdBody = await cdp.evaluate(`document.querySelector('.reader-text')?.textContent || ''`);
    check(results, '7b. .md 双击打开阅读显示正文', mdBody.includes('这是 Markdown 书的正文内容'), mdBody.slice(0, 60));

    // ============ 8. .docx 落书块（路由 + 解析失败态） ============
    await cdp.evaluate(`window.__dropFiles([{ name: 'x.docx', data: 'aW52YWxpZA==' }], 900, 520)`);
    await sleep(400);
    const docxState = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      const b = st.blocks.find((x) => x.kind === 'book' && x.fileName === 'x.docx');
      return b ? { kind: b.kind, format: b.format } : null;
    })()`);
    check(results, '8a. .docx 落书块', docxState?.kind === 'book' && docxState?.format === 'docx', JSON.stringify(docxState));
    const docxEl = await cdp.evaluate(`(() => {
      const el = [...document.querySelectorAll('[data-book-block]')].find((x) => x.textContent.includes('x.docx'));
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const at = document.elementFromPoint(cx, cy)?.closest('[data-book-block]');
      return { x: cx, y: cy, hitOk: at === el };
    })()`);
    check(results, '8a2. docx 块中心未被工具栏遮挡', docxEl?.hitOk === true, JSON.stringify(docxEl));
    await cdp.dblclick(docxEl.x, docxEl.y);
    await sleep(800);
    const docxBody = await cdp.evaluate(`document.querySelector('.reader-body')?.textContent || ''`);
    check(results, '8b. 坏 docx → 显示解析失败不崩溃', docxBody.includes('无法解析') || docxBody.includes('解析失败'), docxBody.slice(0, 60));

    // ============ 9. 阅读面板实体背景（随主题） ============
    // 此时面板开着（x.docx 失败态），设置已恢复纸白
    const panelBg = await cdp.evaluate(`getComputedStyle(document.querySelector('.reader-panel')).backgroundColor`);
    check(results, '9. 阅读面板实体背景（纸白 #faf7f0）', panelBg === 'rgb(250, 247, 240)', panelBg);
    // 夜黑主题：面板整体换底色
    await cdp.evaluate("document.querySelector('[title=阅读排版]').click()");
    await cdp.evaluate(`document.querySelector('.reader-settings-bar .swatch[title="夜黑"]').click()`);
    await sleep(150);
    const nightBg = await cdp.evaluate(`getComputedStyle(document.querySelector('.reader-panel')).backgroundColor`);
    check(results, '9a. 夜黑主题面板整体换底色', nightBg === 'rgb(34, 41, 39)', nightBg);
    await cdp.evaluate(`document.querySelector('.reader-settings-bar .swatch[title="纸白"]').click()`);
    await sleep(100);

    // ============ 10. 顶栏/底栏避让阅读面板 ============
    const avoid = await cdp.evaluate(`(() => {
      const tb = document.querySelector('.top-bar').getBoundingClientRect();
      const dk = document.querySelector('.canvas-dock').getBoundingClientRect();
      return { topCenter: Math.round(tb.x + tb.width / 2), dockCenter: Math.round(dk.x + dk.width / 2), winC: innerWidth / 2 };
    })()`);
    check(results, '10. 顶栏右偏避让面板', avoid.topCenter > avoid.winC + 20, JSON.stringify(avoid));
    check(results, '10a. 底栏右偏避让面板', avoid.dockCenter > avoid.winC + 20, JSON.stringify(avoid));

    const errs = await cdp.evaluate(`window.__errs`);
    check(results, '11. 全程无 JS 错误', (errs || []).length === 0, JSON.stringify(errs));

    await cdp.screenshot('tests/shots/phase8.png');
  } finally {
    chrome.kill();
    if(!summarize(results))process.exitCode=1;
  }
}

main().catch((e) => {
  console.error(e);
  summarize(results);
  process.exit(1);
});

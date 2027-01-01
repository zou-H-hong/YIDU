/**
 * Phase 10 验收：阅读基础功能（TXT 长书）
 * 1. 拖入长篇 txt → 书块 → 双击 → 面板打开
 * 2. 导航条齐备：◀▶ 翻页、进度条+百分比、📑 目录、🔍 搜索
 * 3. 初始进度 0%（顶部）
 * 4. 翻页：PgDn/PgUp、◀▶ 按钮
 * 5. 进度条点击定位
 * 6. 目录章节跳转
 * 7. 书内搜索：命中计数、Enter/Shift+Enter 切换、CSS 高亮
 * 8. 划词 → ✎ 笔记 → 保存 → note 标注 + 摘录卡笔记
 * 9. 全程无 JS 错误
 */
import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';

// 长书：三章 + 重复关键词「记忆」（供搜索命中），总长 > 4000 字（可滚动）
const P = '记忆是思考的残留物，理解深度取决于加工层次，浅层是重复诵读，深层是关联与重构。把书里的好句子摘出来，再用自己的话重新组织，记忆就会加深。输出比输入更有效，写读书笔记正是深度加工的一种方式。';
const BOOK_TEXT = [
  '第一章 记忆的原理',
  '',
  P,
  '',
  P,
  '',
  '这一章反复强调记忆的规律：没有提取的编码是无效的。测试用短语：理解深度取决于加工层次。',
  '',
  '第二章 知识的关联',
  '',
  P,
  '',
  P,
  '',
  '知识不是孤立的点，而是相互关联的网络。新知识要挂在旧知识上才能记住。',
  '',
  '第三章 输出的力量',
  '',
  P,
  '',
  P,
  '',
  '写作是最强的输出方式。教是最好的学。至此全书完。',
].join('\n');
const MEMO_COUNT = (BOOK_TEXT.match(/记忆/g) || []).length;
const BOOK_B64 = Buffer.from(BOOK_TEXT, 'utf8').toString('base64');

const keyTap = async (cdp, key, code, modifiers = 0) => {
  await cdp.key('keyDown', key, code, modifiers);
  await cdp.key('keyUp', key, code, modifiers);
};

async function main() {
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);
    // 清 localStorage 残留（阅读偏好/图层跨轮持久）
    await cdp.evaluate(`localStorage.removeItem('text-canvas.reader.settings'); localStorage.removeItem('text-canvas.layers')`);
    await freshNavigate(cdp, `${BASE}/#demo`);
    await cdp.evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); })()`);

    // ============ 1. 拖入长篇 txt → 书块 → 打开 ============
    await cdp.evaluate(`window.__dropFiles([{ name: '长书.txt', data: '${BOOK_B64}' }], 250, 200)`);
    await sleep(500);
    const bookState = await cdp.evaluate(`(() => {
      const b = window.__canvasStore.getState().blocks.find((x) => x.kind === 'book');
      return b ? { fileName: b.fileName, format: b.format } : null;
    })()`);
    check(results, '1. 拖入长篇 txt → 书块', bookState?.format === 'txt', JSON.stringify(bookState));

    const bookEl = await cdp.evaluate(`(() => {
      const el = document.querySelector('[data-book-block]');
      const r = el.getBoundingClientRect();
      const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
      const at = document.elementFromPoint(cx, cy)?.closest('[data-book-block]');
      return { x: cx, y: cy, hitOk: at === el };
    })()`);
    check(results, '1a. 块中心未被工具栏遮挡', bookEl?.hitOk === true, JSON.stringify(bookEl));
    await cdp.dblclick(bookEl.x, bookEl.y);
    await sleep(900);
    const panel = await cdp.evaluate(`(() => {
      const p = document.querySelector('.reader-panel');
      return {
        open: !!p,
        hasText: !!p?.querySelector('.reader-text'),
        paras: p?.querySelectorAll('.reader-para').length ?? 0,
      };
    })()`);
    check(results, '1b. 双击 → 面板打开且正文渲染', panel.open && panel.hasText && panel.paras > 5, JSON.stringify(panel));

    // ============ 2. 导航条齐备 ============
    const nav = await cdp.evaluate(`(() => {
      const bar = document.querySelector('.reader-nav-bar');
      if (!bar) return null;
      return {
        arrows: bar.querySelectorAll('.nav-arrow').length,
        hasProgress: !!bar.querySelector('.reader-progress'),
        label: bar.querySelector('.reader-progress-label')?.textContent ?? null,
        hasToc: !!bar.querySelector('button[title="目录章节跳转"]'),
        hasSearch: !!bar.querySelector('button[title="书内搜索"]'),
      };
    })()`);
    check(results, '2. 导航条齐备（◀▶/进度条/目录/搜索）', nav && nav.arrows === 2 && nav.hasProgress && nav.hasToc && nav.hasSearch, JSON.stringify(nav));

    // ============ 3. 初始进度 0%（顶部） ============
    await sleep(300);
    const initProg = await cdp.evaluate(`(() => {
      const sc = document.querySelector('.txt-scroll');
      const label = document.querySelector('.reader-progress-label')?.textContent ?? '';
      return { top: Math.round(sc.scrollTop), label, max: sc.scrollHeight - sc.clientHeight };
    })()`);
    check(results, '3. 初始进度 0%（长书顶部）', initProg.max > 500 && initProg.top === 0 && initProg.label === '0%', JSON.stringify(initProg));

    // ============ 4. 翻页 ============
    await keyTap(cdp, 'PageDown', 'PageDown');
    await sleep(800);
    const afterPgDn = await cdp.evaluate(`(() => {
      const sc = document.querySelector('.txt-scroll');
      return { top: Math.round(sc.scrollTop), label: document.querySelector('.reader-progress-label')?.textContent ?? '' };
    })()`);
    check(results, '4. PgDn 翻页（滚动+进度更新）', afterPgDn.top > 200 && parseInt(afterPgDn.label) > 0, JSON.stringify(afterPgDn));

    await keyTap(cdp, 'PageUp', 'PageUp');
    await sleep(800);
    const afterPgUp = await cdp.evaluate(`Math.round(document.querySelector('.txt-scroll').scrollTop)`);
    check(results, '4a. PgUp 回翻', afterPgUp < afterPgDn.top, `top=${afterPgUp}`);

    const beforeArrow = await cdp.evaluate(`Math.round(document.querySelector('.txt-scroll').scrollTop)`);
    const nextBtn = await cdp.evaluate(`(() => {
      const bs = document.querySelectorAll('.reader-nav-bar .nav-arrow');
      const r = bs[1].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(nextBtn.x, nextBtn.y);
    await sleep(800);
    const afterArrow = await cdp.evaluate(`Math.round(document.querySelector('.txt-scroll').scrollTop)`);
    check(results, '4b. ▶ 按钮翻页', afterArrow > beforeArrow, `${beforeArrow}→${afterArrow}`);

    const prevBtn = await cdp.evaluate(`(() => {
      const bs = document.querySelectorAll('.reader-nav-bar .nav-arrow');
      const r = bs[0].getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(prevBtn.x, prevBtn.y);
    await sleep(800);
    const afterPrev = await cdp.evaluate(`Math.round(document.querySelector('.txt-scroll').scrollTop)`);
    check(results, '4c. ◀ 按钮回翻', afterPrev < afterArrow, `${afterArrow}→${afterPrev}`);

    // ============ 5. 进度条点击定位 ============
    const seek = await cdp.evaluate(`(() => {
      const el = document.querySelector('.reader-progress');
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width * 0.9, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(seek.x, seek.y);
    await sleep(900);
    const afterSeek = await cdp.evaluate(`(() => {
      const sc = document.querySelector('.txt-scroll');
      return { pct: Math.round((sc.scrollTop / (sc.scrollHeight - sc.clientHeight)) * 100), label: document.querySelector('.reader-progress-label')?.textContent ?? '' };
    })()`);
    check(results, '5. 进度条点击定位（≈90%）', afterSeek.pct >= 80 && parseInt(afterSeek.label) >= 80, JSON.stringify(afterSeek));

    // ============ 6. 目录章节跳转 ============
    const tocBtn = await cdp.evaluate(`(() => {
      const b = document.querySelector('button[title="目录章节跳转"]');
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(tocBtn.x, tocBtn.y);
    await sleep(250);
    const toc = await cdp.evaluate(`(() => {
      const pop = document.querySelector('.reader-pop-toc');
      if (!pop) return null;
      return { items: [...pop.querySelectorAll('.toc-item')].map((x) => x.textContent.trim()) };
    })()`);
    check(results, '6. 目录列出章节', toc && toc.items.length === 3 && toc.items[0].includes('第一章') && toc.items[2].includes('第三章'), JSON.stringify(toc));

    const ch3 = await cdp.evaluate(`(() => {
      const b = [...document.querySelectorAll('.toc-item')].find((x) => x.textContent.includes('第三章'));
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(ch3.x, ch3.y);
    await sleep(900);
    const afterToc = await cdp.evaluate(`(() => {
      const sc = document.querySelector('.txt-scroll');
      return {
        pct: Math.round((sc.scrollTop / (sc.scrollHeight - sc.clientHeight)) * 100),
        popClosed: !document.querySelector('.reader-pop-toc'),
      };
    })()`);
    check(results, '6a. 点第三章 → 跳转到后段 + 弹层关闭', afterToc.pct >= 55 && afterToc.popClosed, JSON.stringify(afterToc));

    // ============ 7. 书内搜索 ============
    const searchBtn = await cdp.evaluate(`(() => {
      const b = document.querySelector('button[title="书内搜索"]');
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp.click(searchBtn.x, searchBtn.y);
    await sleep(250);
    const inp = await cdp.evaluate(`(() => {
      const i = document.querySelector('.search-input');
      if (!i) return null;
      const r = i.getBoundingClientRect();
      return { x: r.x + 10, y: r.y + r.height / 2 };
    })()`);
    check(results, '7a. 搜索弹层 + 输入框', !!inp, JSON.stringify(inp));
    if (inp) {
      await cdp.click(inp.x, inp.y);
      await cdp.type('记忆');
      await sleep(350);
      const s1 = await cdp.evaluate(`(() => {
        const count = document.querySelector('.search-count')?.textContent ?? '';
        const store = window.CSS?.highlights;
        const others = store?.get('book-search');
        const cur = store?.get('book-search-cur');
        return { count, others: others?.size ?? 0, cur: cur?.size ?? 0 };
      })()`);
      check(results, '7b. 命中计数 + CSS 高亮', s1.count === `1/${MEMO_COUNT}` && s1.others + s1.cur === MEMO_COUNT && s1.cur >= 1, JSON.stringify({ ...s1, MEMO_COUNT }));

      await keyTap(cdp, 'Enter', 'Enter');
      await sleep(500);
      const s2 = await cdp.evaluate(`document.querySelector('.search-count')?.textContent ?? ''`);
      check(results, '7c. Enter → 下一命中', s2 === `2/${MEMO_COUNT}`, s2);

      await keyTap(cdp, 'Enter', 'Enter', 8); // Shift=8
      await sleep(500);
      const s3 = await cdp.evaluate(`document.querySelector('.search-count')?.textContent ?? ''`);
      check(results, '7d. Shift+Enter → 上一命中', s3 === `1/${MEMO_COUNT}`, s3);

      // ↓ 按钮
      const downBtn = await cdp.evaluate(`(() => {
        const b = document.querySelector('button[title="下一个（Enter）"]');
        const r = b.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      await cdp.click(downBtn.x, downBtn.y);
      await sleep(400);
      const s4 = await cdp.evaluate(`document.querySelector('.search-count')?.textContent ?? ''`);
      check(results, '7e. ↓ 按钮下一命中', s4 === `2/${MEMO_COUNT}`, s4);
    }

    // 关闭搜索弹层，避免干扰划词
    await cdp.click(searchBtn.x, searchBtn.y);
    await sleep(200);

    // ============ 8. 划词笔记 ============
    // 先滚回顶部，保证首个命中词句在视口内（工具条按选区视口坐标定位）
    await cdp.evaluate(`(() => { const sc = document.querySelector('.txt-scroll'); sc.scrollTop = 0; })()`);
    await sleep(300);
    const selInfo = await cdp.evaluate(`(() => {
      const root = document.querySelector('.reader-text');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const nodes = [];
      let full = '';
      let n;
      while ((n = walker.nextNode())) { nodes.push({ node: n, start: full.length }); full += n.data; }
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
      root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return true;
    })()`);
    check(results, '8a. 在书中选中词句', !!selInfo);
    await sleep(350);

    const noteBtn = await cdp.evaluate(`(() => {
      const tb = document.querySelector('.reader-select-toolbar');
      const b = tb?.querySelector('button[title="笔记"]');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    check(results, '8b. 划词工具条出现', !!noteBtn, JSON.stringify(noteBtn));
    if (noteBtn) {
      await cdp.click(noteBtn.x, noteBtn.y);
      await sleep(250);
      const ta = await cdp.evaluate(`(() => {
        const ta = document.querySelector('.popover-note .note-input');
        if (!ta) return null;
        const r = ta.getBoundingClientRect();
        return { x: r.x + 8, y: r.y + 8 };
      })()`);
      check(results, '8c. 笔记输入框展开', !!ta, JSON.stringify(ta));
      if (ta) {
        await cdp.click(ta.x, ta.y);
        await cdp.type('这句话是全书核心');
        await sleep(200);
        const saveBtn = await cdp.evaluate(`(() => {
          const b = document.querySelector('.popover-note button');
          const r = b.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        })()`);
        await cdp.click(saveBtn.x, saveBtn.y);
        await sleep(600);
        const noteState = await cdp.evaluate(`(() => {
          const st = window.__canvasStore.getState();
          const book = st.blocks.find((b) => b.kind === 'book');
          const q = st.blocks.find((b) => b.kind === 'quote' && b.note);
          const mark = document.querySelector('mark[data-note]');
          return {
            annType: book?.annotations?.[0]?.type ?? null,
            annNote: book?.annotations?.[0]?.note ?? null,
            quoteNote: q?.note ?? null,
            markNote: mark?.getAttribute('data-note') ?? null,
          };
        })()`);
        check(results, '8d. 保存 → note 标注 + 摘录卡笔记', noteState.annType === 'note' && noteState.annNote === '这句话是全书核心' && noteState.quoteNote === '这句话是全书核心', JSON.stringify(noteState));
        check(results, '8e. 正文标记渲染（data-note）', noteState.markNote === '这句话是全书核心', JSON.stringify(noteState));
      }
    }

    await cdp.evaluate("document.querySelector('[title=阅读排版]').click()");
    await cdp.evaluate("document.querySelector('.reader-mode button:last-child').click()");
    await sleep(400);
    const pageWidth=await cdp.evaluate("document.querySelector('.txt-scroll').clientWidth");
    await cdp.evaluate("document.querySelector('.txt-scroll').scrollLeft=0");
    await keyTap(cdp, 'ArrowRight','ArrowRight');
    await sleep(750);
    const left=await cdp.evaluate("document.querySelector('.txt-scroll').scrollLeft");
    check(results,'8f. 翻页模式按一屏前进',Math.abs(left-pageWidth)<2,JSON.stringify({left,pageWidth}));
    await cdp.evaluate("document.querySelector('.reader-mode button:first-child').click()");
    await sleep(300);
    check(results,'8g. 切回滚动保留进度',await cdp.evaluate("document.querySelector('.txt-scroll').scrollTop>50"));
    // ============ 9. 无 JS 错误 ============
    const errs = await cdp.evaluate(`window.__errs`);
    check(results, '9. 全程无 JS 错误', (errs || []).length === 0, JSON.stringify(errs));
  } finally {
    if (!summarize(results)) process.exitCode=1;
    chrome.kill();
  }
}

main().catch((e) => {
  console.error('ERR', e);
  process.exit(1);
});

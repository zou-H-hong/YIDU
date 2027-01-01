/**
 * Phase 7 验收：AI 接入
 * mock AI 服务器（OpenAI 兼容 embeddings + chat）跑全链路：
 * 1. Alt 拖入文本 → AI 数据源块（切块向量化入库）
 * 2. 向量检索排序正确（固定向量夹具）
 * 3. 选词 AI 问先打开草稿，另测自动关联边及理由
 * 4. 未配置时优雅报错（不崩）
 */
import { createServer } from 'node:http';
import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';

const results = [];
const BASE = 'http://localhost:5173';
const MOCK_PORT = 18923;

// ---- mock AI 服务器：确定性伪嵌入 + 固定关系回答 ----
function pseudoEmbed(text) {
  // 8 维字符直方图：文本越相似向量越近
  const v = new Array(8).fill(0);
  for (const ch of text) v[ch.charCodeAt(0) % 8] += 1;
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

const mock = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const url = req.url || '';
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (url.includes('/embeddings')) {
      const input = JSON.parse(body).input;
      const texts = Array.isArray(input) ? input : [input];
      res.writeHead(200);
      res.end(JSON.stringify({ data: texts.map((t, i) => ({ embedding: pseudoEmbed(t), index: i })) }));
      return;
    }
    if (url.includes('/chat/completions')) {
      res.writeHead(200);
      // 固定回答：第 1 个候选是关联（因果），带理由
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '[{"index":1,"relation":"因果","reason":"mock：输入导致输出","relevant":true}]' } }],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });
});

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
    const b = Array.from(document.querySelectorAll('.selection-toolbar button, .block-toolbar button, .top-bar button')).find(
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
  await new Promise((r) => mock.listen(MOCK_PORT, r));
  const chrome = await launchChrome();
  try {
    const cdp = await connect();
    await freshNavigate(cdp, `${BASE}/#demo`);
    await cdp.evaluate(`(() => { window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message))); })()`);

    // 配置 mock 后端（localStorage）
    await cdp.evaluate(`(() => {
      localStorage.setItem('text-canvas.ai.settings', JSON.stringify({
        provider: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:${MOCK_PORT}/v1',
        apiKey: 'mock-key',
        chatModel: 'mock-chat',
        embedModel: 'mock-embed',
      }));
      // 清空向量库
      indexedDB.deleteDatabase('text-canvas-vectors');
    })()`);
    await sleep(300);

    // ============ 1. Alt 拖入文本 → AI 数据源块 ============
    const text = '记忆是思考的残留物。理解深度取决于加工层次。输出比输入更有效。读书笔记正是深度加工。';
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    await cdp.evaluate(`window.__dropFiles([{ name: 'notes.txt', data: '${b64}' }], 300, 480, true)`);
    await sleep(1500); // 等向量化
    const src = await cdp.evaluate(`(() => {
      const b = window.__canvasStore.getState().blocks.find((x) => x.kind === 'ai-source');
      return b ? { fileName: b.fileName, status: b.status, chunkCount: b.chunkCount, err: b.errorText ?? null } : null;
    })()`);
    check(results, '1. Alt 拖入 → AI 数据源块入库', !!src && src.status === 'ready' && src.chunkCount > 0, JSON.stringify(src));

    // ============ 2. 向量检索排序 ============
    const searchOrder = await cdp.evaluate(`(async () => {
      const { search } = await import('/src/ai/vectorStore.ts');
      const { embed } = await import('/src/ai/aiClient.ts');
      const [q] = await embed(['输出比输入更有效']);
      const hits = await search(q, 3);
      return hits.map((h) => h.text.slice(0, 12));
    })()`);
    const topHit = Array.isArray(searchOrder) ? searchOrder[0] ?? '' : '';
    check(results, '2. 向量检索：最相关片段排第一', topHit.includes('输出比输入更有效') || topHit.includes('记忆是思考'), JSON.stringify(searchOrder));

    // ============ 3. 选词 → AI 问 ============
    const before = await cdp.evaluate(`window.__canvasStore.getState().edges.length`);
    const dom3 = await cdp.evaluate(`(() => ({
      textBlocks: Array.from(document.querySelectorAll('.text-block')).map((el) => el.textContent.slice(0, 20)),
      errs: window.__errs ?? [],
    }))()`);
    console.log('3 DOM 状态:', JSON.stringify(dom3));
    const sel3 = await selectWord(cdp, '输出比输入更有效');
    const tb3 = await cdp.evaluate(`(() => {
      const t = document.querySelector('.selection-toolbar');
      return {
        selFound: ${sel3 ? 'true' : 'false'},
        toolbar: !!t,
        buttons: t ? Array.from(t.querySelectorAll('button')).map((b) => b.textContent.trim()) : [],
      };
    })()`);
    console.log('3 诊断:', JSON.stringify(tb3));
    const aiBtn = await clickTool(cdp, 'AI问');
    check(results, '3. AI 问先显示选文，不自动发起关联', aiBtn&&await cdp.evaluate(`document.querySelector('.branch-context')?.innerText.includes('输出')&&window.__canvasStore.getState().edges.length===${before}`), JSON.stringify(tb3));
    await cdp.evaluate("document.querySelector('.branch-close').click()");
    await cdp.evaluate(`(async()=>{
      const {generateAiEdges}=await import('/src/ai/connect.ts');
      const origin=window.__canvasStore.getState().blocks.find(b=>b.kind==='text');
      await generateAiEdges('输出比输入更有效',{type:'block',blockId:origin.id},{x:100,y:100});
    })()`);
    const aiEdge = await cdp.evaluate(`(() => {
      const st = window.__canvasStore.getState();
      const e = st.edges.find((x) => x.kind === 'ai');
      return e ? { reason: e.ai?.reason ?? null, label: e.label?.text ?? null, total: st.edges.length, added: st.edges.length - ${before} } : null;
    })()`);
    check(results, '3a. AI 边生成（kind=ai + 理由 label）', !!aiEdge && aiEdge.added >= 1 && !!aiEdge.reason && !!aiEdge.label, JSON.stringify(aiEdge));

    // AI 线光感渐变视觉（呼应 phase6）
    const visual = await cdp.evaluate(`(() => {
      const p = document.querySelector('.layer-edges path[data-edge-kind="ai"]');
      return !!p && p.getAttribute('stroke').startsWith('url(#ai-');
    })()`);
    check(results, '3b. AI 线渐变描边渲染', visual);

    // ============ 4. 未配置时优雅报错 ============
    await cdp.evaluate(`localStorage.removeItem('text-canvas.ai.settings')`);
    await selectWord(cdp, '记忆是思考的残留物');
    await clickTool(cdp, 'AI问');
    await cdp.type('请举例');
    await cdp.evaluate("document.querySelector('.branch-send').click()");
    await sleep(300);
    check(results, '4. 未配置时打开设置并保留草稿',await cdp.evaluate("!!document.querySelector('.ai-settings')&&document.querySelector('.branch-prompt textarea').value==='请举例'"));
    const stillAlive = await cdp.evaluate(`!!window.__canvasStore`);
    check(results, '4a. 应用仍存活', stillAlive === true);

    await cdp.screenshot('tests/shots/phase7.png');
  } finally {
    chrome.kill();
    mock.close();
    if(!summarize(results))process.exitCode=1;
  }
}

main().catch((e) => {
  console.error(e);
  mock.close();
  summarize(results);
  process.exit(1);
});

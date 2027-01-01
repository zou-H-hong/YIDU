import { startActivity } from './activity';
/**
 * AI 连线管线：选中词句 → 向量检索 top-k 相关片段 → chat 判定关系+理由 → 落 kind:'ai' 边。
 * prompt 输出严格 JSON，解析失败重试 1 次后放弃。
 */
import { chat, AiError } from './aiClient';
import { currentService, loadSettings, isConfigured } from './services';
import { useLibrary } from '../storage/useAutosave';
import { retrieve, type VecChunk } from './vectorStore';
import { useCanvasStore } from '../store/canvasStore';
import type { AnchorTarget, BlockId, Vec2 } from '../store/types';

export interface AiRelation {
  /** 目标片段文本 */
  targetText: string;
  /** 目标所在块（有则连线到块，无则到点） */
  targetBlockId?: BlockId;
  relation: string;
  reason: string;
}

const PROMPT = (source: string, candidates: string) => `你是读书笔记助手。下面有一段"源文字"和若干"候选片段"。
请判断源文字与每个候选片段之间的关联（因果/包含/例证/对立/延伸/无关联），并给出一句话理由。

源文字：
${source}

候选片段：
${candidates}

只输出 JSON 数组，不要其他文字，格式：
[{"index": 候选序号, "relation": "关系", "reason": "一句话理由", "relevant": true/false}]
只包含 relevant=true 的项。`;

function parseRelations(raw: string, chunks: VecChunk[]): AiRelation[] {
  // 容忍 ```json 包裹和前后杂文
  const m = raw.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let arr: Array<{ index: number; relation: string; reason: string; relevant?: boolean }>;
  try {
    arr = JSON.parse(m[0]);
  } catch {
    return [];
  }
  const out: AiRelation[] = [];
  for (const item of arr) {
    if (item.relevant === false) continue;
    const chunk = chunks[item.index - 1]; // prompt 里序号从 1 开始
    if (!chunk) continue;
    out.push({
      targetText: chunk.text.slice(0, 40),
      targetBlockId: chunk.sourceId,
      relation: String(item.relation ?? '关联'),
      reason: String(item.reason ?? ''),
    });
  }
  return out;
}

/**
 * 对一段文字生成 AI 连线。
 * source：源文字；sourceTarget：连线源端（锚点/块/点）。
 */
export async function generateAiEdges(source: string, sourceTarget: AnchorTarget, fromPoint: Vec2): Promise<number> {
  const config=loadSettings();
  const settings=currentService(config,'chat');
  if(!isConfigured(settings))throw new AiError('请在「更多 → AI 接入设置」中选择对话模型。');
  const active=useLibrary.getState().active;
  const trace=startActivity('AI 连线','查找相关材料');
  try{
    const chunks=await retrieve(source,currentService(config,'embedding'),sourceTarget.type==='point'?undefined:sourceTarget.blockId,trace);
    trace.update({sources:chunks.length});
    if(!chunks.length)throw new AiError('没有匹配的材料。可以换一个关键词，或按 Alt 拖入相关文本作为数据源。');
    if(useLibrary.getState().active!==active){trace.finish('已停止');return 0}

    const candidates = chunks.map((c, i) => `[${i + 1}] ${c.text.slice(0, 160)}`).join('\n');
    const prompt = PROMPT(source.slice(0, 300), candidates);

    let relations: AiRelation[] = [];
    for (let attempt = 0; attempt < 2 && relations.length === 0; attempt++) {
      trace.update({stage:attempt?'重新判断关联':'判断材料关联'});
      const raw = await chat(prompt, settings,undefined,trace);
      if (/^\s*\[\s*\]\s*$/.test(raw))throw new AiError('未找到合适的关联。');
      relations = parseRelations(raw, chunks);
    }
    if (!relations.length) throw new AiError('AI 未能给出有效关联（解析失败或无关联）');

    if(useLibrary.getState().active!==active){trace.finish('已停止');return 0}
    const st = useCanvasStore.getState();
    let n = 0;
    for (const rel of relations) {
      const toTarget: AnchorTarget = rel.targetBlockId
        ? { type: 'block', blockId: rel.targetBlockId, side: 'auto' }
        : { type: 'point', pos: { x: fromPoint.x + 200, y: fromPoint.y + 100 } };
      st.addEdge({
        kind: 'ai',
        from: { target: sourceTarget },
        to: { target: toTarget },
        directed: true,
        ai: { reason: rel.reason || rel.relation },
        label: { text: rel.relation, t: 0.5, mode: 'midpoint', rotate: false },
      });
      n++;
    }
    trace.finish('完成');
    return n;
  }catch(error){trace.finish('失败');throw error}
}

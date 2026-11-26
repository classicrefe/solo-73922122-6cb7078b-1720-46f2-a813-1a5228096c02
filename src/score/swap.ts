import { expandScore } from './expand';
import {
  BODY_KEYS,
  ENDINGS_KEYS,
  NOTES_KEYS,
  PASSES_KEYS,
  WRAPPER_KEYS,
  parseScoreText,
  rawJsonHelpers,
} from './parse';
import type {
  Ending,
  LayerPass,
  LoopMarks,
  PerfEvent,
  RepeatNode,
  Score,
  ScoreNode,
} from './types';

const { isRecord, pick, pickArray } = rawJsonHelpers;

/** 执行互换所需的原状态切片 */
export interface SwapInput {
  /** 当前生效的 JSON 原文（改动要写回其中） */
  source: string;
  score: Score;
  events: PerfEvent[];
  index: number;
  marks: LoopMarks;
}

export interface SwapResult {
  /** 写回尾句改动后的 JSON 文本 */
  source: string;
  score: Score;
  events: PerfEvent[];
  /** 当前页跟随原小节后的新下标 */
  index: number;
  /** 循环端点跟随原小节后的新标记（顺序由 resolveLoopRange 归一化） */
  marks: LoopMarks;
  /** 成功提示摘要 */
  summary: string;
}

/** 谱树中一个反复段的展示信息（供选择器使用） */
export interface RepeatInfo {
  id: string;
  label: string;
  times: number;
  /** 嵌套深度，外层为 0 */
  depth: number;
  endings: Ending[];
}

/** 按文档顺序（先外后内）列出所有反复段 */
export function listRepeats(score: Score): RepeatInfo[] {
  const out: RepeatInfo[] = [];
  const walk = (nodes: ScoreNode[], depth: number): void => {
    for (const node of nodes) {
      if (node.kind !== 'repeat') continue;
      out.push({ id: node.id, label: node.label, times: node.times, depth, endings: node.endings });
      walk(node.body, depth + 1);
      for (const ending of node.endings) walk(ending.body, depth + 1);
    }
  };
  walk(score.body, 0);
  return out;
}

export function findRepeat(score: Score, repeatId: string): RepeatNode | null {
  return findRepeatIn(score.body, repeatId);
}

function findRepeatIn(nodes: ScoreNode[], repeatId: string): RepeatNode | null {
  for (const node of nodes) {
    if (node.kind !== 'repeat') continue;
    if (node.id === repeatId) return node;
    const inBody = findRepeatIn(node.body, repeatId);
    if (inBody) return inBody;
    for (const ending of node.endings) {
      const inEnding = findRepeatIn(ending.body, repeatId);
      if (inEnding) return inEnding;
    }
  }
  return null;
}

/** 某一遍当前绑定的尾句（该遍没有尾句时为 null） */
export function endingOfPass(repeat: Pick<RepeatNode, 'endings'>, pass: number): Ending | null {
  return repeat.endings.find((e) => e.passes.includes(pass)) ?? null;
}

export type SwapCheck = { ok: true; e1: Ending; e2: Ending } | { ok: false; reason: string };

/**
 * 互换前置校验（不抛异常版）：
 * 只有“同一个反复段里两个不同的遍次、各自绑定了不同的尾句”才可互换。
 */
export function checkSwap(
  repeat: Pick<RepeatNode, 'label' | 'times' | 'endings'>,
  passA: number,
  passB: number,
): SwapCheck {
  if (passA === passB) {
    return { ok: false, reason: '请选择两个不同的遍次。' };
  }
  for (const pass of [passA, passB]) {
    if (!Number.isInteger(pass) || pass < 1 || pass > repeat.times) {
      return { ok: false, reason: `遍次必须在 1–${repeat.times} 之间，收到第 ${pass} 遍。` };
    }
  }
  const e1 = endingOfPass(repeat, passA);
  const e2 = endingOfPass(repeat, passB);
  if (!e1) {
    return {
      ok: false,
      reason: `「${repeat.label}」第 ${passA} 遍没有尾句：只有两遍各自绑定了不同尾句时才能互换。`,
    };
  }
  if (!e2) {
    return {
      ok: false,
      reason: `「${repeat.label}」第 ${passB} 遍没有尾句：只有两遍各自绑定了不同尾句时才能互换。`,
    };
  }
  if (e1 === e2) {
    return {
      ok: false,
      reason: `第 ${passA} 遍和第 ${passB} 遍共用同一条尾句「${e1.label}」，没有两条不同的尾句可互换。`,
    };
  }
  return { ok: true, e1, e2 };
}

/**
 * 互换一个反复段中两个遍次的尾句，并把改动写回 JSON 原文。
 *
 * 语义：
 * - 只交换这两个遍次绑定的尾句；尾句若还服务其他遍次，那些遍次安排照旧。
 * - 内层反复被修改后，外层每一遍重新展开时自然都按新顺序演奏。
 * - 当前页与循环端点“跟着原小节走”：落在被换两条尾句里的事件随尾句换遍，
 *   其他反复层的遍次保持不变；循环两端若因此调换先后，由 resolveLoopRange 按新演奏次序归一化。
 *
 * 任何一步失败都抛出中文错误，调用方保持原状态不变。
 */
export function swapRepeatEndings(
  input: SwapInput,
  repeatId: string,
  passA: number,
  passB: number,
): SwapResult {
  const repeat = findRepeat(input.score, repeatId);
  if (!repeat) {
    throw new Error('没有在谱中找到目标反复段（可能刚刚换过谱），请重新选择。');
  }

  const check = checkSwap(repeat, passA, passB);
  if (!check.ok) throw new Error(check.reason);
  const { e1, e2 } = check;

  // 新的遍次归属：仅把 passA/passB 在两条尾句之间对调，其余遍次原样保留
  const movePass = (passes: number[], from: number, to: number): number[] =>
    Array.from(new Set([...passes.filter((p) => p !== from), to])).sort((a, b) => a - b);
  const newPasses1 = movePass(e1.passes, passA, passB);
  const newPasses2 = movePass(e2.passes, passB, passA);

  // ---- 在原始 JSON 上做最小改动（保留别名写法与未知字段）----
  let raw: unknown;
  try {
    raw = JSON.parse(input.source);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`当前 JSON 原文无法解析，未做任何改动：${msg}`);
  }
  const rawRepeat = locateRawRepeat(input.score.body, resolveRawBody(raw), repeat.id);
  if (!rawRepeat) {
    throw new Error('未能在 JSON 原文中定位该反复段，未做任何改动。');
  }
  const rawEndings = pickArray(rawRepeat, ENDINGS_KEYS) ?? [];
  const i1 = repeat.endings.indexOf(e1);
  const i2 = repeat.endings.indexOf(e2);
  const rawE1 = rawEndings[i1];
  const rawE2 = rawEndings[i2];
  if (!isRecord(rawE1) || !isRecord(rawE2)) {
    throw new Error('未能在 JSON 原文中定位两条尾句，未做任何改动。');
  }
  writeRawPasses(rawE1, newPasses1);
  writeRawPasses(rawE2, newPasses2);

  const newSource = JSON.stringify(raw, null, 2);

  // 重新解析 + 展开；若意外失败，异常上抛、状态不变
  const score = parseScoreText(newSource);
  const events = expandScore(score);

  // ---- 当前页 / 循环端点跟随原小节 ----
  const indexBySig = new Map<string, number>();
  events.forEach((ev, i) => indexBySig.set(eventSig(ev.nodeId, ev.path), i));

  const mapLayer = (layer: LayerPass): LayerPass => {
    if (layer.repeatId !== repeat.id) return layer;
    if (layer.pass === passA && layer.endingId === e1.id) return { ...layer, pass: passB };
    if (layer.pass === passB && layer.endingId === e2.id) return { ...layer, pass: passA };
    return layer;
  };

  const oldByOcc = new Map(input.events.map((ev) => [ev.occId, ev]));
  const remapIndex = (occId: string): number | null => {
    const oldEv = oldByOcc.get(occId);
    if (!oldEv) return null;
    const sig = eventSig(oldEv.nodeId, oldEv.path.map(mapLayer));
    return indexBySig.get(sig) ?? null;
  };

  const current = input.events[input.index];
  const index = current
    ? (remapIndex(current.occId) ?? Math.min(input.index, events.length - 1))
    : 0;

  const remapOcc = (occId: string | null): string | null => {
    if (!occId) return null;
    const ni = remapIndex(occId);
    return ni === null ? null : events[ni].occId;
  };
  const marks: LoopMarks = {
    startOccId: remapOcc(input.marks.startOccId),
    endOccId: remapOcc(input.marks.endOccId),
  };

  return {
    source: newSource,
    score,
    events,
    index,
    marks,
    summary: `已互换「${repeat.label}」第 ${passA} 遍与第 ${passB} 遍的尾句（${e1.label} ⇄ ${e2.label}），改动已写回 JSON；当前页与循环已跟随原小节。`,
  };
}

/** 事件签名：源小节 + 各层（反复段 id、遍次、尾句 id），在展开序列中唯一 */
function eventSig(nodeId: string, path: LayerPass[]): string {
  return JSON.stringify([nodeId, path.map((l) => [l.repeatId, l.pass, l.endingId])]);
}

/** 复刻 parse 的顶层解析，定位原始 JSON 中的 body 数组 */
function resolveRawBody(data: unknown): unknown[] {
  let root: unknown = data;
  if (isRecord(root)) {
    const wrapper = pick(root, WRAPPER_KEYS);
    if ((isRecord(wrapper) || Array.isArray(wrapper)) && pickArray(root, BODY_KEYS) === undefined) {
      root = wrapper;
    }
  }
  if (Array.isArray(root)) return root;
  if (isRecord(root)) {
    const body = pickArray(root, BODY_KEYS);
    if (body) return body;
    if (pick(root, NOTES_KEYS) !== undefined) return [root];
  }
  return [];
}

/**
 * 规范化树与原始 JSON 树按相同顺序平行遍历（解析保证两边数组等长同序），
 * 找到与目标反复段对应的原始对象。
 */
function locateRawRepeat(
  scoreNodes: ScoreNode[],
  rawNodes: unknown[],
  targetId: string,
): Record<string, unknown> | null {
  for (let i = 0; i < scoreNodes.length; i += 1) {
    const sn = scoreNodes[i];
    const rn = rawNodes[i];
    if (sn.kind !== 'repeat' || !isRecord(rn)) continue;
    if (sn.id === targetId) return rn;

    const hit = locateRawRepeat(sn.body, pickArray(rn, BODY_KEYS) ?? [], targetId);
    if (hit) return hit;

    const rawEndings = pickArray(rn, ENDINGS_KEYS) ?? [];
    for (let e = 0; e < sn.endings.length; e += 1) {
      const rawEnding = rawEndings[e];
      if (!isRecord(rawEnding)) continue;
      const inEnding = locateRawRepeat(
        sn.endings[e].body,
        pickArray(rawEnding, BODY_KEYS) ?? [],
        targetId,
      );
      if (inEnding) return inEnding;
    }
  }
  return null;
}

/** 把新的遍次写回尾句对象：沿用原文使用的字段名；原本缺省（隐式最后一遍）时补写 passes */
function writeRawPasses(rawEnding: Record<string, unknown>, passes: number[]): void {
  for (const key of PASSES_KEYS) {
    if (rawEnding[key] !== undefined) {
      rawEnding[key] = passes;
      return;
    }
  }
  rawEnding.passes = passes;
}

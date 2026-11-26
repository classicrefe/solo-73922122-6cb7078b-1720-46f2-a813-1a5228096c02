import { describe, expect, it } from 'vitest';
import { expandScore, resolveLoopRange } from './expand';
import { parseScoreText } from './parse';
import { examples } from './examples';
import { checkSwap, endingOfPass, findRepeat, listRepeats, swapRepeatEndings } from './swap';
import type { LoopMarks } from './types';

const nestedJson = examples[0].json;

function nestedInput(index = 0, marks: LoopMarks = { startOccId: null, endOccId: null }) {
  const score = parseScoreText(nestedJson);
  return { source: nestedJson, score, events: expandScore(score), index, marks };
}

function innerRepeatId(source: string): string {
  const score = parseScoreText(source);
  const inner = listRepeats(score).find((r) => r.label.includes('内层'));
  if (!inner) throw new Error('测试谱缺少内层反复');
  return inner.id;
}

describe('尾句互换：展开顺序', () => {
  it('互换内层反复的两个尾句后，外层每一遍都按新顺序演奏', () => {
    const input = nestedInput();
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);

    // 旧顺序: 1,2,3,4,3,5,6,7, 2,3,4,3,5,6,8, 9
    // 新顺序: 两遍外层都变成 3→第二尾句(m5)→3→第一尾句(m4)
    expect(result.events.map((e) => e.measureNo)).toEqual([
      1, 2, 3, 5, 3, 4, 6, 7, 2, 3, 5, 3, 4, 6, 8, 9,
    ]);

    // 外层第 2 遍里的内层同样接反后的顺序（#11 = m5、#13 = m4）
    expect(result.events[10].measureNo).toBe(5);
    expect(result.events[10].path[1].endingLabel).toContain('第二尾句');
    expect(result.events[12].measureNo).toBe(4);
    expect(result.events[12].path[1].endingLabel).toContain('第一尾句');
  });

  it('互换外层反复的两个尾句', () => {
    const input = nestedInput();
    const outerId = listRepeats(input.score)[0].id;
    const result = swapRepeatEndings(input, outerId, 1, 2);
    expect(result.events.map((e) => e.measureNo)).toEqual([
      1, 2, 3, 4, 3, 5, 6, 8, 2, 3, 4, 3, 5, 6, 7, 9,
    ]);
  });

  it('尾句还用于其他遍次时，那些遍次安排照旧', () => {
    const source = JSON.stringify({
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 3,
          body: [{ no: 1, notes: '1' }],
          endings: [
            { passes: [1, 3], label: '甲', body: [{ no: 2, notes: '2' }] },
            { passes: [2], label: '乙', body: [{ no: 3, notes: '3' }] },
          ],
        },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    const repeatId = listRepeats(score)[0].id;
    const result = swapRepeatEndings(input, repeatId, 1, 2);

    // 甲: [1,3] -> [2,3]；乙: [2] -> [1]；第 3 遍仍然接甲
    expect(result.events.map((e) => e.measureNo)).toEqual([1, 3, 1, 2, 1, 2]);
    const reparsed = parseScoreText(result.source);
    const repeat = listRepeats(reparsed)[0];
    expect(endingOfPass(repeat, 1)?.label).toBe('乙');
    expect(endingOfPass(repeat, 2)?.label).toBe('甲');
    expect(endingOfPass(repeat, 3)?.label).toBe('甲');
  });

  it('两条尾句长度不同时，后续事件下标相应平移', () => {
    const source = JSON.stringify({
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 2,
          body: [{ no: 1, notes: '1' }],
          endings: [
            { passes: [1], label: '长', body: [{ no: 2, notes: '2' }, { no: 3, notes: '3' }] },
            { passes: [2], label: '短', body: [{ no: 4, notes: '4' }] },
          ],
        },
        { no: 5, notes: '5' },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    const result = swapRepeatEndings(input, listRepeats(score)[0].id, 1, 2);
    expect(result.events.map((e) => e.measureNo)).toEqual([1, 4, 1, 2, 3, 5]);
  });
});

describe('尾句互换：写回 JSON 原文', () => {
  it('改动写回 source，且保留标题等其他字段', () => {
    const input = nestedInput();
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);

    const reparsed = parseScoreText(result.source);
    expect(reparsed.title).toBe('嵌套反复示例曲');
    const inner = listRepeats(reparsed).find((r) => r.label.includes('内层'))!;
    // 尾句跟着名字走：第一尾句改到第 2 遍，第二尾句改到第 1 遍
    const first = inner.endings.find((e) => e.label.includes('第一尾句'))!;
    const second = inner.endings.find((e) => e.label.includes('第二尾句'))!;
    expect(first.passes).toEqual([2]);
    expect(second.passes).toEqual([1]);
  });

  it('沿用原文的别名字段（voltas / pass），保留未知字段', () => {
    const source = JSON.stringify({
      title: '别名谱',
      'x-custom': { keep: true },
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 2,
          body: [{ no: 1, notes: '1' }],
          voltas: [
            { pass: 1, label: '甲', body: [{ no: 2, notes: '2', 'x-extra': 'yes' }] },
            { pass: 2, label: '乙', body: [{ no: 3, notes: '3' }] },
          ],
        },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    const result = swapRepeatEndings(input, listRepeats(score)[0].id, 1, 2);

    const raw = JSON.parse(result.source);
    expect(raw['x-custom']).toEqual({ keep: true });
    expect(raw.body[0].voltas[0].pass).toEqual([2]);
    expect(raw.body[0].voltas[1].pass).toEqual([1]);
    expect(raw.body[0].voltas[0].body[0]['x-extra']).toBe('yes');
    // 互换后演奏顺序：第 1 遍接乙(m3)，第 2 遍接甲(m2)
    expect(result.events.map((e) => e.measureNo)).toEqual([1, 3, 1, 2]);
  });

  it('尾句原本省略 passes（隐式最后一遍）时，互换后补写显式 passes', () => {
    const source = JSON.stringify({
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 2,
          body: [{ no: 1, notes: '1' }],
          endings: [
            { passes: [1], label: '甲', body: [{ no: 2, notes: '2' }] },
            { label: '乙', body: [{ no: 3, notes: '3' }] },
          ],
        },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    const result = swapRepeatEndings(input, listRepeats(score)[0].id, 1, 2);

    const raw = JSON.parse(result.source);
    expect(raw.body[0].endings[0].passes).toEqual([2]);
    expect(raw.body[0].endings[1].passes).toEqual([1]);
    expect(result.events.map((e) => e.measureNo)).toEqual([1, 3, 1, 2]);
  });
});

describe('尾句互换：当前页与循环跟随原小节', () => {
  it('落在被换尾句里的当前页随尾句换遍', () => {
    // 当前在 #4（m4，外1 内1 第一尾句）
    const input = nestedInput(3);
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);

    // m4 改到内层第 2 遍 => 新位置 #6
    expect(result.index).toBe(5);
    const ev = result.events[result.index];
    expect(ev.measureNo).toBe(4);
    expect(ev.path[1].pass).toBe(2);
    expect(ev.path[1].endingLabel).toContain('第一尾句');
  });

  it('不在被换尾句里的当前页保持原遍次', () => {
    // 当前在 #3（m3，外1 内1 主体）
    const input = nestedInput(2);
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);
    expect(result.index).toBe(2);
    expect(result.events[result.index].measureNo).toBe(3);
    expect(result.events[result.index].path[1].pass).toBe(1);
  });

  it('循环端点跟着原小节走；两端换了先后时按新演奏次序归一化', () => {
    // 循环：#4(m4 第一尾句) ↔ #6(m5 第二尾句)
    const marks: LoopMarks = { startOccId: 'occ-3', endOccId: 'occ-5' };
    const input = nestedInput(3, marks);
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);

    // m4 挪到 #6、m5 挪到 #4：两端先后对调，resolveLoopRange 按新顺序归一化
    const range = resolveLoopRange(result.marks, result.events)!;
    expect(range).not.toBeNull();
    expect(range.startIndex).toBe(3);
    expect(range.endIndex).toBe(5);
    expect(result.events[range.startIndex].measureNo).toBe(5);
    expect(result.events[range.endIndex].measureNo).toBe(4);
  });

  it('循环端点在不相关小节上时保持原位置', () => {
    const marks: LoopMarks = { startOccId: 'occ-0', endOccId: 'occ-15' };
    const input = nestedInput(0, marks);
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);
    expect(result.marks.startOccId).toBe('occ-0');
    expect(result.marks.endOccId).toBe('occ-15');
    const range = resolveLoopRange(result.marks, result.events)!;
    expect(range.startIndex).toBe(0);
    expect(range.endIndex).toBe(15);
  });

  it('外层第 2 遍里的事件也跟随内层尾句换遍', () => {
    // 当前在 #11（m4，外2 内1 第一尾句）
    const input = nestedInput(10);
    const result = swapRepeatEndings(input, innerRepeatId(nestedJson), 1, 2);
    // m4 在外层第 2 遍里改到内层第 2 遍 => #13
    expect(result.index).toBe(12);
    expect(result.events[result.index].path[0].pass).toBe(2);
    expect(result.events[result.index].path[1].pass).toBe(2);
  });
});

describe('尾句互换：非法选择报错且不改状态', () => {
  it('同一个反复段里同一遍不能与自己互换', () => {
    const input = nestedInput();
    const id = innerRepeatId(nestedJson);
    expect(() => swapRepeatEndings(input, id, 1, 1)).toThrow(/不同的遍次/);
  });

  it('没有尾句的遍次不可互换', () => {
    const source = JSON.stringify({
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 3,
          body: [{ no: 1, notes: '1' }],
          endings: [
            { passes: [1], label: '甲', body: [{ no: 2, notes: '2' }] },
            { passes: [2], label: '乙', body: [{ no: 3, notes: '3' }] },
          ],
        },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    const id = listRepeats(score)[0].id;
    expect(() => swapRepeatEndings(input, id, 2, 3)).toThrow(/第 3 遍没有尾句/);
    expect(() => swapRepeatEndings(input, id, 3, 1)).toThrow(/第 3 遍没有尾句/);
  });

  it('两遍共用同一条尾句时不可互换', () => {
    const source = JSON.stringify({
      body: [
        {
          type: 'repeat',
          label: 'R',
          times: 2,
          body: [{ no: 1, notes: '1' }],
          endings: [{ passes: [1, 2], label: '共用', body: [{ no: 2, notes: '2' }] }],
        },
      ],
    });
    const score = parseScoreText(source);
    const input = { source, score, events: expandScore(score), index: 0, marks: { startOccId: null, endOccId: null } };
    expect(() => swapRepeatEndings(input, listRepeats(score)[0].id, 1, 2)).toThrow(/共用同一条尾句/);
  });

  it('反复段不存在时报错', () => {
    const input = nestedInput();
    expect(() => swapRepeatEndings(input, 'no-such-repeat', 1, 2)).toThrow(/没有找到|没有在谱中找到/);
  });

  it('checkSwap 非抛出版返回原因', () => {
    const input = nestedInput();
    const repeat = findRepeat(input.score, innerRepeatId(nestedJson))!;
    expect(checkSwap(repeat, 1, 2).ok).toBe(true);
    const same = checkSwap(repeat, 2, 2);
    expect(same.ok).toBe(false);
    if (!same.ok) expect(same.reason).toMatch(/不同的遍次/);
  });
});

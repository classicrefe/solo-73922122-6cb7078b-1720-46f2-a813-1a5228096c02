import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from './App';
import { examples } from './score/examples';

function row(index: number): HTMLElement {
  const rows = screen.getAllByTestId('seq-row');
  return rows[index];
}

function positionText(): string {
  return screen.getByTestId('position-label').textContent ?? '';
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('翻谱器网页交互（jsdom 集成）', () => {
  it('首屏载入嵌套示例：16 个演奏位置，当前为第 1 小节', () => {
    render(<App />);
    expect(screen.getByTestId('score-title')).toHaveTextContent('嵌套反复示例曲');
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('1');
    expect(positionText()).toMatch(/1\s*\/\s*16/);
    expect(screen.getAllByTestId('seq-row')).toHaveLength(16);
  });

  it('逐页前后翻：能看到小节号与各层反复遍次 / 尾句', () => {
    render(<App />);
    const next = screen.getByTestId('btn-next');
    const prev = screen.getByTestId('btn-prev');

    fireEvent.click(next); // #2 m2 外1
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('2');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('第 1/2 遍');
    expect(screen.getByTestId('pass-badges')).not.toHaveTextContent('尾句');

    fireEvent.click(next); // #3 m3 外1内1
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('3');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('A 段（外层） · 第 1/2 遍');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('B 句（内层） · 第 1/2 遍');

    fireEvent.click(next); // #4 m4 内1尾句
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第一尾句');

    fireEvent.click(next); // #5 m3 内2
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('3');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('B 句（内层） · 第 2/2 遍');

    // 一直翻到外层第二遍，确认内层重置为第 1 遍
    for (let i = 0; i < 5; i += 1) fireEvent.click(next); // #6..#10 => index9 (#10)
    expect(positionText()).toMatch(/10\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('3');
    const badges = screen.getByTestId('pass-badges').textContent ?? '';
    expect(badges).toContain('A 段（外层） · 第 2/2 遍');
    expect(badges).toContain('B 句（内层） · 第 1/2 遍');

    fireEvent.click(prev); // #9 m2
    expect(positionText()).toMatch(/9\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('2');
  });

  it('循环：选 m3 的两个不同遍作首尾，前后翻双向回绕；退出后从原地继续整首翻', () => {
    render(<App />);

    // 选 #3 (index2, m3 外1内1) 为首
    fireEvent.click(row(2));
    expect(positionText()).toMatch(/3\s*\/\s*16/);
    fireEvent.click(screen.getByTestId('btn-mark-start'));

    // 选 #5 (index4, m3 外1内2) 为尾 —— 同一小节的另一遍
    fireEvent.click(row(4));
    fireEvent.click(screen.getByTestId('btn-mark-end'));

    expect(screen.getByTestId('loop-range')).toHaveTextContent('#3 第3小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#5 第3小节');

    // 尾 -> 下一页 回绕到首
    fireEvent.click(screen.getByTestId('btn-next'));
    expect(positionText()).toMatch(/3\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('3');
    expect(screen.getByTestId('loop-laps')).toHaveTextContent('已回绕 1 次');

    // 首 -> 上一页 反向回绕到尾
    fireEvent.click(screen.getByTestId('btn-prev'));
    expect(positionText()).toMatch(/5\s*\/\s*16/);
    expect(screen.getByTestId('loop-laps')).toHaveTextContent('已回绕 2 次');

    // 退出循环：位置保持 #5
    fireEvent.click(screen.getByTestId('btn-exit-loop'));
    expect(screen.queryByTestId('loop-range')).toBeNull();
    expect(positionText()).toMatch(/5\s*\/\s*16/);

    // 从所在位置继续按整首谱：#5 -> #6 (m5 第二尾句)
    fireEvent.click(screen.getByTestId('btn-next'));
    expect(positionText()).toMatch(/6\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('5');
  });

  it('键盘方向键也能翻页', () => {
    render(<App />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(positionText()).toMatch(/2\s*\/\s*16/);
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(positionText()).toMatch(/1\s*\/\s*16/);
  });

  it('换谱输入有误：提示错误，且原谱、位置、循环都保留', () => {
    render(<App />);

    // 先建立循环 #1..#3
    fireEvent.click(row(0));
    fireEvent.click(screen.getByTestId('btn-mark-start'));
    fireEvent.click(row(2));
    fireEvent.click(screen.getByTestId('btn-mark-end'));
    expect(screen.getByTestId('loop-range')).toBeInTheDocument();

    // 打开换谱框，输入非法 JSON 并应用
    fireEvent.click(screen.getByTestId('btn-open-json'));
    const editor = screen.getByTestId('json-editor') as HTMLTextAreaElement;
    fireEvent.change(editor, { target: { value: '{ "body": [???' } });
    fireEvent.click(screen.getByTestId('json-apply'));

    // 出现错误提示
    const error = screen.getByTestId('json-error');
    expect(error).toBeInTheDocument();
    expect(error.textContent).toMatch(/JSON/);

    // 对话框仍在；背后原谱 / 位置 / 循环未变
    expect(screen.getByTestId('json-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('score-title')).toHaveTextContent('嵌套反复示例曲');
    expect(positionText()).toMatch(/3\s*\/\s*16/);
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#1 第1小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#3 第3小节');

    // 再换成合法的小星星：成功关闭并重置为 9 个位置
    fireEvent.change(editor, { target: { value: examples[1].json } });
    fireEvent.click(screen.getByTestId('json-apply'));
    expect(screen.queryByTestId('json-dialog')).toBeNull();
    expect(screen.getByTestId('score-title')).toHaveTextContent('小星星');
    expect(positionText()).toMatch(/1\s*\/\s*9/);
  });

  it('示例下拉可直接载入小星星', () => {
    render(<App />);
    const select = screen.getByTestId('example-select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'twinkle' } });
    expect(screen.getByTestId('score-title')).toHaveTextContent('小星星');
    expect(screen.getAllByTestId('seq-row')).toHaveLength(9);
  });

  it('演奏顺序列表点击可跳转，当前行被高亮且带 aria-selected', () => {
    render(<App />);
    fireEvent.click(row(7));
    expect(positionText()).toMatch(/8\s*\/\s*16/);
    const selected = within(screen.getByTestId('sequence-list')).getByRole('option', {
      selected: true,
    });
    expect(selected.getAttribute('data-index')).toBe('7');
  });
});

describe('尾句互换（改谱）', () => {
  function openSwapAndPickInner() {
    fireEvent.click(screen.getByTestId('btn-open-swap'));
    const select = screen.getByTestId('swap-repeat-select') as HTMLSelectElement;
    const opt = Array.from(select.options).find((o) => o.textContent?.includes('内层'));
    expect(opt).toBeTruthy();
    fireEvent.change(select, { target: { value: opt!.value } });
  }

  it('互换内层反复的两个尾句：新顺序生效、当前页与循环跟随原小节、改动写回 JSON', () => {
    render(<App />);

    // 当前页停在 #4（m4，外1 内1 第一尾句），循环 #4 ↔ #6（两条内层尾句）
    fireEvent.click(row(3));
    fireEvent.click(screen.getByTestId('btn-mark-start'));
    fireEvent.click(row(5));
    fireEvent.click(screen.getByTestId('btn-mark-end'));
    fireEvent.click(row(3));
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#4 第4小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#6 第5小节');

    openSwapAndPickInner();
    expect(screen.getByTestId('swap-preview')).toHaveTextContent('可以互换');
    fireEvent.click(screen.getByTestId('swap-apply'));

    // 对话框关闭 + 成功提示
    expect(screen.queryByTestId('swap-dialog')).toBeNull();
    expect(screen.getByTestId('notice')).toHaveTextContent('已互换');
    expect(screen.getByTestId('notice')).toHaveTextContent('写回 JSON');

    // 当前页跟着 m4 挪到 #6（内层第 2 遍的第一尾句）
    expect(positionText()).toMatch(/6\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('B 句（内层） · 第 2/2 遍');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第一尾句');

    // 循环两端换了先后，按新演奏次序归一化：#4 第5小节 ↔ #6 第4小节
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#4 第5小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#6 第4小节');

    // 新的演奏顺序：外层两遍都是 3→第二尾句(m5)→3→第一尾句(m4)
    fireEvent.click(row(3));
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('5');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第二尾句');
    fireEvent.click(row(10)); // 外层第 2 遍的内层第 1 遍尾句
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('5');
    expect(screen.getByTestId('pass-badges')).toHaveTextContent('A 段（外层） · 第 2/2 遍');
    fireEvent.click(row(12));
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第一尾句');

    // 改动已写回 JSON 原文
    fireEvent.click(screen.getByTestId('btn-open-json'));
    const editor = screen.getByTestId('json-editor') as HTMLTextAreaElement;
    const doc = JSON.parse(editor.value);
    const inner = doc.body[1].body[1];
    expect(inner.endings[0].passes).toEqual([2]);
    expect(inner.endings[1].passes).toEqual([1]);
    fireEvent.click(screen.getByTestId('json-cancel'));
  });

  it('选错时提示原因，原谱、当前页和循环都保留', () => {
    render(<App />);

    // 建立位置 #5 与循环 #3 ↔ #5
    fireEvent.click(row(2));
    fireEvent.click(screen.getByTestId('btn-mark-start'));
    fireEvent.click(row(4));
    fireEvent.click(screen.getByTestId('btn-mark-end'));
    expect(positionText()).toMatch(/5\s*\/\s*16/);

    // 打开互换对话框，把遍次 B 也选成第 1 遍（与 A 相同）
    fireEvent.click(screen.getByTestId('btn-open-swap'));
    const passB = screen.getByTestId('swap-pass-b') as HTMLSelectElement;
    fireEvent.change(passB, { target: { value: '1' } });

    // 预览给出原因，确认按钮被禁用
    expect(screen.getByTestId('swap-preview')).toHaveTextContent('请选择两个不同的遍次');
    expect(screen.getByTestId('swap-apply')).toBeDisabled();

    // 关闭对话框：原谱、当前页、循环全部保持
    fireEvent.click(screen.getByTestId('swap-cancel'));
    expect(screen.getByTestId('score-title')).toHaveTextContent('嵌套反复示例曲');
    expect(positionText()).toMatch(/5\s*\/\s*16/);
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#3 第3小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#5 第3小节');
    // 演奏顺序未变：#4 仍是 m4
    fireEvent.click(row(3));
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
  });

  it('刷新（重新挂载）后恢复互换后的谱、当前页与循环', () => {
    const { unmount } = render(<App />);

    // 当前页 #4（m4），循环 #4 ↔ #6，然后互换内层尾句
    fireEvent.click(row(3));
    fireEvent.click(screen.getByTestId('btn-mark-start'));
    fireEvent.click(row(5));
    fireEvent.click(screen.getByTestId('btn-mark-end'));
    fireEvent.click(row(3));
    openSwapAndPickInner();
    fireEvent.click(screen.getByTestId('swap-apply'));
    expect(positionText()).toMatch(/6\s*\/\s*16/);

    // 模拟刷新：卸载后重新挂载（localStorage 保留）
    unmount();
    render(<App />);

    // 恢复互换后的当前页：#6 m4（第一尾句已挪到内层第 2 遍）
    expect(screen.getByTestId('score-title')).toHaveTextContent('嵌套反复示例曲');
    expect(screen.getAllByTestId('seq-row')).toHaveLength(16);
    expect(positionText()).toMatch(/6\s*\/\s*16/);
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('4');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第一尾句');

    // 恢复互换后的循环：#4 第5小节 ↔ #6 第4小节
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#4 第5小节');
    expect(screen.getByTestId('loop-range')).toHaveTextContent('#6 第4小节');

    // 改好的谱生效：#4 现在是 m5（第二尾句挪到内层第 1 遍）
    fireEvent.click(row(3));
    expect(screen.getByTestId('current-measure-no')).toHaveTextContent('5');
    expect(screen.getByTestId('ending-badge')).toHaveTextContent('第二尾句');
  });
});

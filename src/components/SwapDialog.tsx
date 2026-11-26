import { useEffect, useMemo, useState } from 'react';
import { checkSwap, endingOfPass, listRepeats } from '../score/swap';
import type { Score } from '../score/types';

interface SwapDialogProps {
  score: Score;
  /** 当前页所在的最内层反复段 id（打开时预选），可为 null */
  preferredRepeatId: string | null;
  onClose: () => void;
  /** 返回 null 表示互换成功；返回字符串为失败原因（原谱 / 当前页 / 循环均不变） */
  onApply: (repeatId: string, passA: number, passB: number) => string | null;
}

/** 对话框只在打开时挂载（App 条件渲染），因此 useState 初始值就是每次打开时的重置状态 */
export function SwapDialog({ score, preferredRepeatId, onClose, onApply }: SwapDialogProps) {
  const repeats = useMemo(() => listRepeats(score), [score]);
  const [repeatId, setRepeatId] = useState<string>(
    () =>
      (preferredRepeatId && repeats.find((r) => r.id === preferredRepeatId)?.id) ||
      repeats[0]?.id ||
      '',
  );
  const [passA, setPassA] = useState(1);
  const [passB, setPassB] = useState(2);
  const [error, setError] = useState<string | null>(null);

  const repeat = repeats.find((r) => r.id === repeatId) ?? null;

  // 反复段切换后，遍次选择可能超出新段的遍数：夹回合法范围
  useEffect(() => {
    if (!repeat) return;
    setPassA((p) => Math.min(Math.max(1, p), repeat.times));
    setPassB((p) => Math.min(Math.max(1, p), repeat.times));
  }, [repeat]);

  const check = repeat ? checkSwap(repeat, passA, passB) : null;
  const endingA = repeat ? endingOfPass(repeat, passA) : null;
  const endingB = repeat ? endingOfPass(repeat, passB) : null;

  const handleApply = () => {
    if (!repeat) return;
    const err = onApply(repeat.id, passA, passB);
    if (err) setError(err);
  };

  const passOptions = repeat
    ? Array.from({ length: repeat.times }, (_, i) => i + 1)
    : [];

  return (
    <div
      className="modal-overlay"
      data-testid="swap-dialog"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="swap-dialog-title">
        <header className="modal-header">
          <h2 id="swap-dialog-title">互换尾句（改谱）</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="modal-body">
          {repeats.length === 0 ? (
            <p className="save-hint" data-testid="swap-empty">
              当前谱面没有反复段，没有可互换的尾句。请先在 JSON 中定义带 endings 的反复段。
            </p>
          ) : (
            <>
              <p className="swap-intro">
                排练时发现尾句接反了？选中同一个反复段里的两遍，交换它们各自接的尾句。
                改动会直接写回 JSON 简谱；当前页与循环标记会跟着原小节走。
              </p>

              <label className="swap-field">
                <span className="swap-label">反复段</span>
                <select
                  data-testid="swap-repeat-select"
                  value={repeatId}
                  onChange={(e) => {
                    setRepeatId(e.target.value);
                    setError(null);
                  }}
                >
                  {repeats.map((r) => (
                    <option key={r.id} value={r.id}>
                      {'　'.repeat(r.depth)}
                      {r.label}（{r.times} 遍 · {r.endings.length} 条尾句）
                    </option>
                  ))}
                </select>
              </label>

              {repeat ? (
                <div className="swap-passes">
                  <label className="swap-field">
                    <span className="swap-label">遍次 A</span>
                    <select
                      data-testid="swap-pass-a"
                      value={passA}
                      onChange={(e) => {
                        setPassA(Number(e.target.value));
                        setError(null);
                      }}
                    >
                      {passOptions.map((p) => (
                        <option key={p} value={p}>
                          第 {p} 遍
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="swap-arrow" aria-hidden="true">
                    ⇄
                  </span>
                  <label className="swap-field">
                    <span className="swap-label">遍次 B</span>
                    <select
                      data-testid="swap-pass-b"
                      value={passB}
                      onChange={(e) => {
                        setPassB(Number(e.target.value));
                        setError(null);
                      }}
                    >
                      {passOptions.map((p) => (
                        <option key={p} value={p}>
                          第 {p} 遍
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}

              {repeat ? (
                <div
                  className={`swap-preview ${check && check.ok ? 'ok' : 'bad'}`}
                  data-testid="swap-preview"
                  role="status"
                >
                  <span>
                    第 {passA} 遍尾句：<strong>{endingA ? endingA.label : '（无尾句）'}</strong>
                  </span>
                  <span className="swap-arrow small" aria-hidden="true">
                    ⇄
                  </span>
                  <span>
                    第 {passB} 遍尾句：<strong>{endingB ? endingB.label : '（无尾句）'}</strong>
                  </span>
                  {check && check.ok ? (
                    <span className="swap-verdict ok">可以互换：两遍各有不同尾句。</span>
                  ) : (
                    <span className="swap-verdict bad">{check?.reason}</span>
                  )}
                </div>
              ) : null}

              {error ? (
                <div className="error-box" role="alert" data-testid="swap-error">
                  <strong>互换失败，已保留原谱、当前位置与循环标记。</strong>
                  <pre>{error}</pre>
                </div>
              ) : (
                <p className="save-hint">
                  若某条尾句还用于其他遍次，那些遍次的安排保持不变；改内层反复时，外层每一遍都会按新顺序演奏。
                </p>
              )}
            </>
          )}
        </div>

        <footer className="modal-footer">
          <button type="button" className="btn ghost" onClick={onClose} data-testid="swap-cancel">
            取消
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={handleApply}
            data-testid="swap-apply"
            disabled={!check || !check.ok}
            title={check && !check.ok ? check.reason : '互换两遍的尾句并写回 JSON'}
          >
            互换并写回 JSON
          </button>
        </footer>
      </div>
    </div>
  );
}

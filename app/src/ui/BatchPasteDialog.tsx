// 批量粘贴（功能 33）：复制一条标注后，一次贴到全部页 / 奇数页 / 偶数页 / 页段。
// 整批只记一条撤销命令（label「批量粘贴」），按一次 Ctrl+Z 全撤掉。
// 页码一律按人看的那套数：奇数页是 1、3、5…，不是从 0 开始的索引。
import { useMemo, useRef, useState } from "react";
import { useDoc } from "../store/doc";
import { useClipboard } from "../store/clipboard";
import { useUi } from "../store/ui";
import { useFeedback } from "./feedback";
import { parseRanges } from "../store/pageio";

type Target = "all" | "odd" | "even" | "range";
type Mode = "keep" | "center";

export function BatchPasteDialog() {
  const open = useUi((s) => s.batchOpen);
  const close = useUi((s) => s.closeBatch);
  const pageCount = useDoc((s) => s.pageCount);
  const name = useClipboard((s) => s.name);
  const ready = useClipboard((s) => s.ready);
  const toast = useFeedback((s) => s.toast);

  const [target, setTarget] = useState<Target>("even");
  const [mode, setMode] = useState<Mode>("keep");
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [result, setResult] = useState("");

  const parsed = useMemo(() => (text.trim() ? parseRanges(text, pageCount) : null), [text, pageCount]);
  const bad = parsed !== null && !parsed.ok;
  /** 点取消时立起来，正在跑的循环下一步就停（用 ref 免得重渲染把值冲掉）。 */
  const stopRef = useRef(false);

  const pages = useMemo(() => {
    const out: number[] = [];
    for (let page = 1; page <= pageCount; page++) {
      if (target === "all") out.push(page);
      else if (target === "odd" && page % 2 === 1) out.push(page);
      else if (target === "even" && page % 2 === 0) out.push(page);
    }
    if (target === "range" && parsed && parsed.ok) {
      for (const range of parsed.ranges) {
        for (let page = range.from; page <= range.to; page++) out.push(page);
      }
    }
    return [...new Set(out)].sort((a, b) => a - b);
  }, [target, pageCount, parsed]);

  if (!open) return null;

  const run = async () => {
    if (running || pages.length === 0) return;
    stopRef.current = false;
    setRunning(true);
    setDone(0);
    setTotal(pages.length);
    setResult("");
    const count = await useClipboard.getState().pasteMany(pages, mode, {
      onProgress: (n, all) => {
        setDone(n);
        setTotal(all);
      },
      isCancelled: () => stopRef.current,
    });
    setRunning(false);
    setResult(`已贴到 ${count} 页`);
    toast(`已贴到 ${count} 页`, count > 0 ? "done" : "warn");
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && !running && close()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">批量粘贴</h3>
        {!ready ? (
          <p className="modal-hint" data-batch-empty="1">
            还没有复制任何标注。先在纸上选中一条，按 Ctrl+C，再回来贴。
          </p>
        ) : (
          <>
            <p className="modal-hint">现在复制的是：{name || "一条标注"}。这份文档共 {pageCount} 页。</p>

            <p className="modal-hint">贴到哪儿</p>
            <div className="tool-row">
              {(
                [
                  ["all", `全部页（${pageCount} 页）`],
                  ["odd", "奇数页"],
                  ["even", "偶数页"],
                  ["range", "页段"],
                ] as [Target, string][]
              ).map(([id, label]) => (
                <label key={id} className="modal-check" style={{ flex: "0 0 auto" }}>
                  <input
                    type="radio"
                    name="batch-target"
                    checked={target === id}
                    data-target={id}
                    onChange={() => setTarget(id)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {target === "range" && (
              <>
                <input
                  className={`tool-input${bad ? " is-bad" : ""}`}
                  value={text}
                  placeholder="页段，例如 1-5, 8"
                  data-batch-range="1"
                  onChange={(e) => setText(e.target.value)}
                />
                {parsed && (
                  <p className={`tool-msg${bad ? " is-bad" : " is-ok"}`} data-batch-range-msg={bad ? "bad" : "ok"}>
                    {parsed.ok ? `看清了：${pages.length} 页` : parsed.error}
                  </p>
                )}
              </>
            )}

            <p className="modal-hint">位置</p>
            <div className="tool-row">
              {(
                [
                  ["keep", "保持原位置"],
                  ["center", "每页居中"],
                ] as [Mode, string][]
              ).map(([id, label]) => (
                <label key={id} className="modal-check" style={{ flex: "0 0 auto" }}>
                  <input
                    type="radio"
                    name="batch-mode"
                    checked={mode === id}
                    data-mode={id}
                    onChange={() => setMode(id)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <p className="modal-hint" data-batch-pages={pages.length}>
              会贴到 {pages.length} 页：{pages.slice(0, 12).join("、")}
              {pages.length > 12 ? "…" : ""}
            </p>

            {running && (
              <>
                <div className="tool-bar">
                  <span style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 5}%` }} />
                </div>
                <p className="modal-hint" data-batch-progress={done}>
                  第 {done}/共 {total} 页
                </p>
              </>
            )}

            {result && (
              <p className="modal-hint is-warn" data-batch-result="1">
                {result}。按一次 Ctrl+Z 就能整批撤掉。
              </p>
            )}
          </>
        )}

        <div className="modal-actions">
          <button className="btn" onClick={close}>
            关掉
          </button>
          {running && (
            <button
              className="btn"
              data-act="batch-cancel"
              onClick={() => {
                stopRef.current = true;
              }}
            >
              取消
            </button>
          )}
          <button
            className="btn is-primary"
            disabled={!ready || running || pages.length === 0}
            data-act="batch-run"
            onClick={() => void run()}
          >
            {running ? "正在贴…" : `贴到 ${pages.length} 页`}
          </button>
        </div>
      </div>
    </div>
  );
}

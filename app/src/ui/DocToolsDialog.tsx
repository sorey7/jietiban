// 「文档工具」浮层：合并 / 拆分 / 提取 三个页签（功能 40）。
// 三个操作都给进度（第 N/共 M 页）、能取消、失败给中文提示，结果直接进资料库。
import { useEffect, useMemo, useState } from "react";
import { useLibrary } from "../store/library";
import { useDoc } from "../store/doc";
import { useDocTools } from "../store/docTools";
import { useUi } from "../store/ui";
import { parseRanges, rangeLabel } from "../store/pageio";

type Tab = "merge" | "split" | "extract";

export function DocToolsDialog() {
  const open = useUi((s) => s.docToolsOpen);
  const close = useUi((s) => s.closeDocTools);
  const entries = useLibrary((s) => s.entries);
  const doc = useDoc((s) => s.id);
  const title = useDoc((s) => s.title);
  const pageCount = useDoc((s) => s.pageCount);
  const running = useDocTools((s) => s.running);
  const done = useDocTools((s) => s.done);
  const total = useDocTools((s) => s.total);
  const message = useDocTools((s) => s.message);
  const results = useDocTools((s) => s.results);
  const cancel = useDocTools((s) => s.cancel);
  const reset = useDocTools((s) => s.reset);

  const [tab, setTab] = useState<Tab>("merge");
  const [picked, setPicked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) reset();
  }, [open, reset]);

  const parsed = useMemo(() => (touched ? parseRanges(text, pageCount) : null), [touched, text, pageCount]);
  const bad = parsed !== null && !parsed.ok;

  if (!open) return null;

  const toggle = (id: string) =>
    setPicked((list) => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]));

  const run = () => {
    if (running) return;
    const tools = useDocTools.getState();
    if (tab === "merge") void tools.merge(picked);
    else if (tab === "split") void tools.split(text);
    else void tools.extract(text);
  };

  const canRun = tab === "merge" ? picked.length >= 2 : parsed !== null && parsed.ok;

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal-card tool-modal" role="dialog" aria-modal="true">
        <h3 className="modal-title">文档工具</h3>
        <div className="tool-tabs" role="tablist">
          {(
            [
              ["merge", "合并"],
              ["split", "拆分"],
              ["extract", "提取"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={`tool-tab${tab === id ? " is-on" : ""}`}
              data-tab={id}
              onClick={() => {
                setTab(id);
                setTouched(false);
                setText("");
                reset();
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="tool-body">
          {tab === "merge" && (
            <>
              <p className="tool-hint">
                勾几份文档（按点击的先后接起来），合成一份新的存进资料库。每页的尺寸、方向、笔迹、批注都跟着走。
              </p>
              <div className="tool-docs">
                {entries.length === 0 && <div className="fav-empty">资料库里还没有文档。</div>}
                {entries.map((entry) => {
                  const order = picked.indexOf(entry.id);
                  return (
                    <label key={entry.id} className="tool-doc">
                      <input
                        type="checkbox"
                        checked={order >= 0}
                        data-pick={entry.id}
                        onChange={() => toggle(entry.id)}
                      />
                      <span>
                        {entry.fileName} · {entry.pageCount} 页
                      </span>
                      {order >= 0 && <span className="tool-doc-order">第 {order + 1} 份</span>}
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {(tab === "split" || tab === "extract") && (
            <>
              <p className="tool-hint">
                {doc
                  ? tab === "split"
                    ? `把《${title}》（共 ${pageCount} 页）按页段拆成几份，每段一个文件。原文档不动。`
                    : `把《${title}》（共 ${pageCount} 页）里的这几页单独另存成一份，原文档不动。`
                  : "先打开要处理的那份文档。"}
              </p>
              <div className="tool-row">
                <input
                  className={`tool-input${bad ? " is-bad" : ""}`}
                  value={text}
                  placeholder="页段，例如 1-5, 6-10, 11"
                  data-range={tab}
                  onChange={(e) => {
                    setTouched(true);
                    setText(e.target.value);
                  }}
                />
              </div>
              {parsed && (
                <p className={`tool-msg${bad ? " is-bad" : " is-ok"}`} data-range-msg={bad ? "bad" : "ok"}>
                  {parsed.ok
                    ? `看懂了：${parsed.ranges.map((r) => `第 ${rangeLabel(r)} 页`).join("、")}`
                    : parsed.error}
                </p>
              )}
            </>
          )}

          {running && (
            <>
              <div className="tool-bar">
                <span style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 5}%` }} />
              </div>
              <p className="tool-hint" data-progress={done}>
                第 {done}/共 {total || "?"} 页
              </p>
            </>
          )}

          {!running && message && (
            <p
              className={`tool-msg${message.startsWith("合并好了") || message.startsWith("拆分好了") || message.startsWith("提取好了") ? " is-ok" : " is-bad"}`}
              data-tools-msg="1"
            >
              {message}
            </p>
          )}

          {results.length > 0 && (
            <ul className="tool-list" data-tools-results={results.length}>
              {results.map((one) => (
                <li key={one}>{one}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="modal-actions">
          <button className="btn" onClick={close}>
            关掉
          </button>
          {running && (
            <button className="btn" data-act="cancel" onClick={cancel}>
              取消
            </button>
          )}
          <button className="btn is-primary" disabled={!canRun || running} data-act="run" onClick={run}>
            {running ? "正在做…" : tab === "merge" ? "开始合并" : tab === "split" ? "开始拆分" : "另存为新文档"}
          </button>
        </div>
      </div>
    </div>
  );
}

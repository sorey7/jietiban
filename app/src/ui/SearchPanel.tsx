// 搜索面板：全文档找字，每条带页码和前后一小段原文，点一条跳过去并高亮。
// 逐页扫的时候有一根进度条和一个「停止」按钮，界面不会僵在那儿。
import { useState } from "react";
import { useSearch } from "../store/search";

export function SearchPanel() {
  const query = useSearch((s) => s.query);
  const hits = useSearch((s) => s.hits);
  const active = useSearch((s) => s.active);
  const running = useSearch((s) => s.running);
  const scanned = useSearch((s) => s.scanned);
  const total = useSearch((s) => s.total);
  const cancelled = useSearch((s) => s.cancelled);
  const run = useSearch((s) => s.run);
  const cancel = useSearch((s) => s.cancel);
  const step = useSearch((s) => s.step);
  const setActive = useSearch((s) => s.setActive);
  const [text, setText] = useState(query);

  const start = () => void run(text);
  const percent = total > 0 ? Math.min(100, Math.round((scanned / total) * 100)) : 0;

  return (
    <div className="nav-body">
      <div className="nav-search">
        <input
          className="nav-input"
          autoFocus
          value={text}
          placeholder="要找的字或词"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") start();
            if (e.key === "Escape") setText("");
          }}
        />
        <button className="nav-go" onClick={start}>
          搜
        </button>
      </div>

      {running && (
        <div className="nav-progress" data-progress={`${scanned}/${total}`}>
          <p className="nav-note">
            正在找第 {Math.max(1, scanned)} 页，共 {total} 页……
          </p>
          <div className="nav-bar">
            <span style={{ width: `${Math.max(2, percent)}%` }} />
          </div>
          <button className="nav-step" onClick={cancel}>
            停止
          </button>
        </div>
      )}

      {!running && query && (
        <p className="nav-note">
          {hits.length === 0
            ? cancelled
              ? `已停在${scanned} 页，「${query}」还没找到。`
              : `没找到「${query}」。`
            : `${cancelled ? `扫到第 ${scanned} 页停下的，` : ""}「${query}」找到 ${hits.length} 处，第 ${
                active + 1
              } 处。`}
        </p>
      )}

      {hits.length > 0 && (
        <div className="nav-steps">
          <button className="nav-step" onClick={() => step(-1)}>
            上一个
          </button>
          <button className="nav-step" onClick={() => step(1)}>
            下一个
          </button>
        </div>
      )}

      <ul className="nav-list">
        {hits.map((hit, index) => (
          <li key={hit.id} className={index === active ? "nav-row is-here" : "nav-row"}>
            <button className="nav-jump" onClick={() => setActive(index)}>
              <span className="nav-page">{hit.page}</span>
              <span className="nav-title">{hit.snippet}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 「历史版本…」对话框：列出每点一次「保存」留下来的那些版本，点一条就能整份退回去。
//
// 恢复要做四件事，缺一件都会变成假恢复（见 _验收/方案_历史版本.md 2026-12-09 定稿 §2.5）：
// ① 先把「现在这份」存一版（恢复错了还能退回来）；
// ② 把所选版本抄进 原文.pdf **和原件两处**（打开文档时优先读原件，只抄副本等于没恢复）；
// ③ 重记原件的基准（否则下一次保存会把自己的恢复认成「被别的程序改过」而拒写）；
// ④ 关掉标签再重新打开（必须 discard，否则会先把内存里那份坏笔迹回写进 笔迹.json）。
import { useEffect, useState } from "react";
import { useDoc } from "../store/doc";
import { useLibrary } from "../store/library";
import { useTabs } from "../store/tabs";
import { useUi } from "../store/ui";
import { keepCount, listVersions, restoreVersion, type VersionItem } from "../pdf/versions";
import { docFilePath, saveCurrent } from "./useSave";
import { openFromLibrary } from "./useOpenDoc";
import { useFeedback } from "./feedback";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** 1796234123000 → 「12-09 00:35:23」。今年的一律不写年份，短一点好读。 */
function timeText(at: number): string {
  if (!at) return "时间不明";
  const d = new Date(at);
  const hms = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const now = new Date();
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (d.getFullYear() === now.getFullYear()) return `${md} ${hms}`;
  return `${d.getFullYear()}-${md} ${hms}`;
}

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function HistoryDialog() {
  const open = useUi((s) => s.historyOpen);
  const close = useUi((s) => s.closeHistory);
  const docId = useDoc((s) => s.id);
  const title = useDoc((s) => s.title);
  const pageCount = useDoc((s) => s.pageCount);
  const toast = useFeedback((s) => s.toast);

  const [items, setItems] = useState<VersionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [ask, setAsk] = useState<VersionItem | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = async (id: string) => {
    setLoading(true);
    try {
      setItems(await listVersions(id));
    } catch {
      setItems([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    if (!open) {
      setAsk(null);
      setBusy(false);
      return;
    }
    if (docId) void refresh(docId);
  }, [open, docId]);

  if (!open) return null;

  const doRestore = async (one: VersionItem) => {
    if (!docId || busy) return;
    setBusy(true);
    // ①-a 先把「现在」存到盘上：纸上还有没写进 PDF 的笔迹时先保存一次，
    // 这样 restoreVersion 里「先存一版」抄到的才是他现在看到的样子。
    // 保存过就不再让 restoreVersion 抄第二遍（`alreadyBackedUp`），一次恢复只吃一版。
    let preSaved = false;
    if (docFilePath()) {
      const doc = useDoc.getState();
      if (doc.fileDirty || doc.dirty > 0) {
        const pre = await saveCurrent();
        preSaved = pre.ok;
      }
    }
    const result = await restoreVersion(docId, one.name, pageCount, { alreadyBackedUp: preSaved });
    if (!result.ok) {
      setBusy(false);
      toast(`没能恢复到这一版：${result.error ?? "原因不明"}。文件没有改动。`, "error");
      return;
    }
    const entry = useLibrary.getState().entries.find((e) => e.id === docId);
    // ④ 关掉再重开：discard 是必须的，不然会把内存里那份坏笔迹先写回 笔迹.json。
    useTabs.getState().closeTab(docId, { discard: true });
    if (entry) {
      await openFromLibrary(entry);
      toast(
        `已恢复到 ${timeText(one.at)} 那一版；恢复前的状态已存进历史（共 ${result.count} 版）。`,
        "done",
      );
    }
    setBusy(false);
    setAsk(null);
    close();
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="modal-card ver-modal" role="dialog" aria-modal="true" aria-label="历史版本">
        <h3 className="modal-title">历史版本{title ? ` · ${title}` : ""}</h3>
        <p className="ver-note">
          每点一次「保存」，就把那一刻的整份文档（纸面 + 笔迹 + 页序）抄一份放在这里。
          点「恢复」会把文件整份换回去，换之前现在这份也会先存一版。
        </p>

        {loading && <p className="ver-empty">正在看盘上的版本…</p>}
        {!loading && items.length === 0 && (
          <p className="ver-empty" data-ver-empty="1">
            还没有历史版本。按一次 Ctrl+S（或「保存」）就会留一版；以后每存一次多一版，最多留{" "}
            {keepCount()} 版。
          </p>
        )}

        {!loading && items.length > 0 && (
          <ul className="ver-list" data-ver-count={items.length}>
            {items.map((one, at) => (
              <li className="ver-row" key={one.name} data-ver-name={one.name}>
                <span className="ver-time">{timeText(one.at)}</span>
                {at === 0 && <span className="ver-tag">最新</span>}
                <span className="ver-size">{sizeText(one.size)}</span>
                <span className="ver-pages">{one.pages ? `${one.pages} 页` : "—"}</span>
                <button
                  type="button"
                  className="btn ver-btn"
                  data-ver-restore={one.name}
                  disabled={busy}
                  onClick={() => setAsk(one)}
                >
                  恢复
                </button>
              </li>
            ))}
          </ul>
        )}

        {ask && (
          <div className="ver-confirm" data-ver-confirm="1">
            <div className="ver-confirm-text">
              要用 <b>{timeText(ask.at)}</b> 那一版换掉现在的文件吗？现在这份会先存进历史，换错了还能再退回来。
            </div>
            <div className="tool-row">
              <button
                type="button"
                className="btn"
                data-ver-cancel="1"
                disabled={busy}
                onClick={() => setAsk(null)}
              >
                先不换
              </button>
              <button
                type="button"
                className="btn is-primary"
                data-ver-confirm-yes="1"
                disabled={busy}
                onClick={() => void doRestore(ask)}
              >
                {busy ? "正在换…" : "换回这一版"}
              </button>
            </div>
          </div>
        )}

        <div className="tool-row" style={{ marginTop: 12, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>
            关掉
          </button>
        </div>
      </div>
    </div>
  );
}

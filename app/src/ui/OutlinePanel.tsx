// 目录面板：有 PDF 自带的大纲就用它，没有就按每十页分段，标题写成「第 1 到 10 页」。
// 大纲里的页码是原件页号；调过页序以后要换成屏幕第几张才是用户眼前那一页（S17a）。
// S17b 收紧的三件事：条目太多只排一屏（每屏 120 条，窗口跟着当前页走）、
// 当前页那一条自动滚到眼前、没有文档 / 没有大纲时说一句中文，不留白屏。
import { useEffect, useRef, useState } from "react";
import { readOutline, type OutlineEntry } from "../pdf/outline";
import { currentDoc } from "../pdf/session";
import { useDoc } from "../store/doc";
import { displayOfOriginal, originalOfDisplay } from "../store/pagedata";
import { jumpToPage } from "./viewScroll";

/** 一屏最多排多少条。只有超过这个数才开窗口，正常讲义（几十条）照旧全排。 */
const CHUNK = 120;

/** 把「就在这页」那一行滚到面板正中间（没这一行就什么都不做）。 */
function centerHere(body: HTMLElement | null): void {
  if (!body) return;
  const row = body.querySelector<HTMLElement>(".nav-row.is-here");
  if (!row) return;
  const rb = row.getBoundingClientRect();
  const bb = body.getBoundingClientRect();
  const delta = rb.top - bb.top - (body.clientHeight - rb.height) / 2;
  if (Math.abs(delta) < 4) return;
  body.scrollTop += delta;
}

export function OutlinePanel() {
  const docId = useDoc((s) => s.id);
  const pageCount = useDoc((s) => s.pageCount);
  const current = useDoc((s) => s.currentPage);
  const order = useDoc((s) => s.pageOrder);
  const [items, setItems] = useState<OutlineEntry[]>([]);
  const [auto, setAuto] = useState(false);
  /** 读完了没有：没读完不说「没有目录」，免得一开面板先闪一句错话。 */
  const [ready, setReady] = useState(false);
  const [from, setFrom] = useState(0);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const doc = currentDoc();
    if (!doc) {
      setItems([]);
      setReady(true);
      return;
    }
    let alive = true;
    setReady(false);
    void readOutline(doc, pageCount).then((list) => {
      if (!alive) return;
      setItems(list);
      setAuto(list.length > 0 && list[0].auto);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, [docId, pageCount]);

  const here = originalOfDisplay(order, current);
  const hereIndex = items.findIndex((entry) => entry.page === here);
  const total = items.length;

  // 换文档 / 换大纲：回到第一屏。
  useEffect(() => {
    setFrom(0);
  }, [items]);

  // 当前页那一条掉出窗口了：把窗口挪过去（只挪窗口，不跟用户抢滚动条）。
  useEffect(() => {
    if (total <= CHUNK || hereIndex < 0) return;
    setFrom((cur) => {
      if (hereIndex >= cur && hereIndex < cur + CHUNK) return cur;
      return Math.max(0, Math.min(total - CHUNK, hereIndex - Math.floor(CHUNK / 2)));
    });
  }, [hereIndex, total]);

  useEffect(() => {
    centerHere(bodyRef.current);
  }, [from, hereIndex]);

  const view = total <= CHUNK ? items : items.slice(from, from + CHUNK);
  const jump = (original: number) => {
    const display = displayOfOriginal(order, original);
    if (display) jumpToPage(display);
  };

  if (pageCount === 0) {
    return (
      <div className="nav-body" ref={bodyRef}>
        <p className="nav-empty">还没有打开 PDF。打开一份，这里会列出它的目录，点一条就跳过去。</p>
      </div>
    );
  }

  return (
    <div className="nav-body" ref={bodyRef}>
      <p className="nav-note">
        {!ready
          ? "正在读这份 PDF 的目录…"
          : total === 0
            ? "这份 PDF 没有目录，也没能按十页分段（页数太少），所以这里是空的。"
            : `${auto ? "这份 PDF 没有自带大纲，按每十页分一段。" : "读的是 PDF 自带的大纲。"}共 ${total} 条。`}
      </p>
      <ul className="nav-list">
        {view.map((entry) => (
          <li
            key={entry.id}
            className={entry.page === here ? "nav-row is-here" : "nav-row"}
            style={{ paddingLeft: 6 + entry.depth * 12 }}
          >
            <button className="nav-jump" onClick={() => jump(entry.page)} title="跳到这一段的第一页">
              <span className="nav-page">{displayOfOriginal(order, entry.page) ?? "—"}</span>
              <span className="nav-title">{entry.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {total > CHUNK && (
        <div className="nav-steps">
          <button
            className="nav-step"
            disabled={from === 0}
            style={from === 0 ? { opacity: 0.4 } : undefined}
            onClick={() => setFrom(Math.max(0, from - CHUNK))}
          >
            往前 120 条
          </button>
          <span className="nav-note" style={{ alignSelf: "center", whiteSpace: "nowrap" }}>
            第 {from + 1}–{from + view.length} 条
          </span>
          <button
            className="nav-step"
            disabled={from + CHUNK >= total}
            style={from + CHUNK >= total ? { opacity: 0.4 } : undefined}
            onClick={() => setFrom(Math.min(total - CHUNK, from + CHUNK))}
          >
            往后 120 条
          </button>
        </div>
      )}
    </div>
  );
}

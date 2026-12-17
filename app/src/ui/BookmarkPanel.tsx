// 书签面板：点一条跳过去，右边的小叉删掉，双击名字可以改名。
// 书签存的是原件页号，这里给用户看的是屏幕上第几页（S17a）。
// 面板自己要照顾三件事（S17b）：没有文档时说一句人话、当前页那条自动滚到眼前、加书签有个看得见的入口。
import { useEffect, useRef, useState } from "react";
import { useBookmarks } from "../store/bookmarks";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { displayOfOriginal, originalOfDisplay } from "../store/pagedata";
import { Icon } from "./icons";
import { jumpToPage } from "./viewScroll";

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

export function BookmarkPanel() {
  const items = useBookmarks((s) => s.items);
  const remove = useBookmarks((s) => s.remove);
  const rename = useBookmarks((s) => s.rename);
  const current = useDoc((s) => s.currentPage);
  const pageCount = useDoc((s) => s.pageCount);
  const order = useDoc((s) => s.pageOrder);
  const askName = useUi((s) => s.askBookmarkName);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const here = originalOfDisplay(order, current);
  /** 原件页号 → 屏幕上第几页；这一页被删掉了就没有可跳的地方。 */
  const show = (original: number) => displayOfOriginal(order, original);
  const jump = (original: number) => {
    const display = show(original);
    if (display) jumpToPage(display);
  };

  // 翻页 / 换文档 / 加删条之后，让高亮那一行回到眼前，不用用户自己在长列表里找。
  useEffect(() => {
    centerHere(bodyRef.current);
  }, [here, items.length]);

  if (pageCount === 0) {
    return (
      <div className="nav-body" ref={bodyRef}>
        <p className="nav-empty">还没有打开 PDF。打开一份卷子，停在哪一页就能给哪一页加书签。</p>
      </div>
    );
  }

  return (
    <div className="nav-body" ref={bodyRef}>
      <button className="nav-add" onClick={() => askName(current)} title="快捷键 Ctrl+D">
        <Icon name="bookmark" />
        <span>给第 {current} 页加书签</span>
      </button>
      {items.length === 0 && (
        <p className="nav-empty">
          这份文档还没有书签。停在第几页，点上面那颗按钮就加一条（也可以按 Ctrl+D）。
        </p>
      )}
      <ul className="nav-list">
        {items.map((b) => {
          const at = show(b.page);
          return (
            <li key={b.id} className={b.page === here ? "nav-row is-here" : "nav-row"}>
              {editing === b.id ? (
                <input
                  className="nav-rename"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => {
                    void rename(b.id, draft);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      void rename(b.id, draft);
                      setEditing(null);
                    }
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <button
                  className="nav-jump"
                  onClick={() => jump(b.page)}
                  onDoubleClick={() => {
                    setEditing(b.id);
                    setDraft(b.name);
                  }}
                  title={at ? "点一下跳过去，双击改名" : "这一页已经被删掉了，跳不过去"}
                >
                  <span className="nav-page">{at ?? "—"}</span>
                  <span className="nav-title">{b.name}</span>
                </button>
              )}
              <button className="nav-del" title="删掉这条书签" onClick={() => void remove(b.id)}>
                <Icon name="close" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

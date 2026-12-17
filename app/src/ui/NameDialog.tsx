// 加书签时给这一页起个名字。默认就叫「第 N 页」，改完回车就存。
// 存完弹一句小提示：Ctrl+D 这条路以前静悄悄的，用户不知道到底存上了没有（S17b）。
import { useEffect, useRef, useState } from "react";
import { useBookmarks } from "../store/bookmarks";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { useFeedback } from "./feedback";

export function NameDialog() {
  const page = useUi((s) => s.bookmarkPage);
  const dismiss = useUi((s) => s.dismissBookmarkName);
  const add = useBookmarks((s) => s.add);
  const current = useDoc((s) => s.currentPage);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (page === null) return;
    setText(`第 ${page} 页`);
    const timer = window.setTimeout(() => inputRef.current?.select(), 30);
    return () => window.clearTimeout(timer);
  }, [page]);

  if (page === null) return null;
  const save = () => {
    const target = page;
    const wanted = text;
    dismiss();
    void add(target, wanted).then((made) => {
      const say = useFeedback.getState().toast;
      if (made) say(`书签存好了：第 ${target} 页「${made.name}」。`, "done");
      else say("这份文档刚换过，这次没存上；回到那一页再按一次 Ctrl+D。", "warn");
    });
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && dismiss()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">给第 {page} 页加一条书签</h3>
        <input
          ref={inputRef}
          className="nav-input"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") dismiss();
          }}
        />
        <p className="modal-hint">写清楚是什么，比如「第二题 起」。现在停在第 {current} 页。</p>
        <div className="modal-actions">
          <button className="btn" onClick={dismiss}>
            取消
          </button>
          <button className="btn is-primary" onClick={save}>
            存下
          </button>
        </div>
      </div>
    </div>
  );
}

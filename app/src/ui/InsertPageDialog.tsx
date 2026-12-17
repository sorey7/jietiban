// 缩略图面板底下那个「插入空白页」按钮，和它点开的小面板。
// 全程序只有这一个入口（别再在「⋯」菜单里做一个，第 12 轮「两个缩略图入口」就是这么踩的）。
//
// 纸型和背景直接借「新建笔记」那套：五种标准纸 × 纵向/横向，七种模板（空白/横线/竖线/方格/田字格/康奈尔/点阵），
// 所以插进去的空白页跟新建的纸一模一样，格线全是矢量，导出的 PDF 里没有一张位图。
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { NOTE_DENSITIES, NOTE_TEMPLATES, templateOf } from "../note/spec";import { useDoc } from "../store/doc";
import {
  INSERT_MAX,
  INSERT_POSITIONS,
  INSERT_SIZES,
  readInsertSpec,
  type InsertPosition,
  type InsertSpec,
} from "../store/insertSpec";
import { useSettings } from "../store/settings";
import { useFeedback } from "./feedback";
import { jumpToPage } from "./viewScroll";

export function InsertBlankButton() {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        className="btn thumb-insert"
        data-insert-blank
        title="在两页之间夹一张空白页写板书，或者在卷末加一页演算"
        onClick={() => setOpen(true)}
      >
        插入空白页
      </button>
    );
  }
  return <InsertPageDialog onClose={() => setOpen(false)} />;
}

function InsertPageDialog({ onClose }: { onClose: () => void }) {
  const pageCount = useDoc((s) => s.pageCount);
  const currentPage = useDoc((s) => s.currentPage);
  const [spec, setSpec] = useState<InsertSpec>(() => readInsertSpec(useSettings.getState().values.insertPageSpec));
  const [busy, setBusy] = useState(false);

  // 页号得跟着文档走：记住的那一页可能已经超出这份卷子的页数了。
  useEffect(() => {
    setSpec((now) => ({ ...now, pageNo: Math.min(Math.max(1, now.pageNo), Math.max(1, pageCount)) }));
  }, [pageCount]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const patch = (part: Partial<InsertSpec>) => setSpec((now) => ({ ...now, ...part }));
  const template = templateOf(spec.template);

  /** 插在屏幕第几张之前（0 开始）：四种位置都换算成这一个数。 */
  const displayAt = (): number => {
    if (spec.position === "before") return currentPage - 1;
    if (spec.position === "after") return currentPage;
    if (spec.position === "at") return Math.min(Math.max(1, spec.pageNo), pageCount) - 1;
    return pageCount;
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    // 「上次用的」记在 settings.json 里，下次打开还是这一套。
    useSettings.getState().setValue("insertPageSpec", spec);
    const page = await useDoc.getState().insertBlankPages({
      displayAt: displayAt(),
      count: Math.min(INSERT_MAX, Math.max(1, Math.round(spec.count) || 1)),
      spec,
    });
    setBusy(false);
    if (page === null) return;
    jumpToPage(page);
    const where = INSERT_POSITIONS.find((one) => one.id === spec.position)?.label ?? "";
    useFeedback.getState().toast(
      `插好了：${spec.count} 张${templateOf(spec.template).label}页（${where}，第 ${page} 页）。`,
      "done",
    );
    onClose();
  };

  // 这个弹层是从缩略图面板里画出来的：那块面板是铅笔栏里的绝对定位元素，还带 transform，
  // 于是 position:fixed 的遮罩把它当成定位父级、z-index 200 也只在面板内部算数，
  // 卡片一超出面板就被 overflow:hidden 裁掉，落到底部铅笔栏上的那半截「插入 N 张」点下去点到的是放大镜。
  // 挂到 body 上就回到 body 的层叠上下文，遮罩才真的盖住整个窗口、盖住铅笔栏。
  return createPortal(
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card insert-card" role="dialog" aria-modal="true" aria-label="插入空白页">
        <h3 className="modal-title">插入空白页</h3>

        <div className="note-sec">
          <div className="note-sec-title">插在哪儿</div>
          <div className="choice-row">
            {INSERT_POSITIONS.map((one) => (
              <button
                key={one.id}
                type="button"
                data-insert-pos={one.id}
                className={`choice ${spec.position === one.id ? "is-active" : ""}`}
                onClick={() => patch({ position: one.id as InsertPosition, pageNo: currentPage })}
              >
                {one.label}
              </button>
            ))}
            {spec.position === "at" && (
              <span className="insert-page-no">
                第
                <input
                  className="nav-input insert-count"
                  type="number"
                  min={1}
                  max={pageCount}
                  data-insert-page-no
                  value={spec.pageNo}
                  aria-label="插在第几页之前"
                  onChange={(e) => patch({ pageNo: Math.min(Math.max(1, Number(e.target.value) || 1), pageCount) })}
                />
                页之前
              </span>
            )}
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">插几张（1–{INSERT_MAX}）</div>
          <div className="choice-row">
            <input
              className="nav-input insert-count"
              type="number"
              min={1}
              max={INSERT_MAX}
              step={1}
              data-insert-count
              value={spec.count}
              aria-label="插几张空白页"
              onChange={(e) => patch({ count: Math.min(INSERT_MAX, Math.max(1, Math.round(Number(e.target.value)) || 1)) })}
            />
            {[1, 2, 5, 10].map((n) => (
              <button key={n} type="button" className="choice" data-insert-quick={n} onClick={() => patch({ count: n })}>
                {n} 张
              </button>
            ))}
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">纸型</div>
          <div className="choice-row">
            {INSERT_SIZES.map((one) => (
              <button
                key={one.id}
                type="button"
                data-insert-size={one.id}
                className={`choice ${spec.size === one.id ? "is-active" : ""}`}
                onClick={() => patch({ size: one.id })}
              >
                {one.label}
              </button>
            ))}
            <button
              type="button"
              data-insert-orient
              className={`choice ${spec.landscape ? "is-active" : ""}`}
              onClick={() => patch({ landscape: !spec.landscape })}
            >
              {spec.landscape ? "横向" : "纵向"}
            </button>
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">背景（跟新建笔记那七种一样）</div>
          <div className="choice-row">
            {NOTE_TEMPLATES.map((one) => (
              <button
                key={one.id}
                type="button"
                data-insert-bg={one.id}
                title={one.note}
                className={`choice ${spec.template === one.id ? "is-active" : ""}`}
                onClick={() => patch({ template: one.id })}
              >
                {one.label}
              </button>
            ))}
          </div>
          <div className="choice-row">
            <span className="modal-hint">{template.dense ? "格线间距：" : "这个背景不跟间距走："}</span>
            {NOTE_DENSITIES.map((mm) => (
              <button
                key={mm}
                type="button"
                data-insert-density={mm}
                className={`choice ${spec.density === mm ? "is-active" : ""}`}
                disabled={!template.dense}
                onClick={() => patch({ density: mm })}
              >
                {mm}mm
              </button>
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn is-primary" data-insert-ok onClick={() => void confirm()} disabled={busy}>
            {busy ? "正在插…" : `插入 ${spec.count} 张`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

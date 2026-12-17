// 选中一笔以后冒出来的属性条（S29）：改线型（实线/虚线/波浪/删除线）、改颜色、取消选择。
//
// 插13-班1（1.0.6）补上三件：改粗细、删掉这一笔、换工具/翻页/切文档时把选中清掉。
// 全都复用已验收的动作（restyleStroke / deleteStrokes），不新增第二套撤销栈；
// 画布上的「选中了谁」由 InkSelFrame 那层虚线框负责，这里只管面板。
//
// **移动、缩放笔迹不在这一班里**（那要动 ink 的选中与命令闭包，风险最高，单独开班）。
import { useEffect, useRef } from "react";
import { HIGHLIGHTER_COLORS, HIGHLIGHTER_WIDTHS, PEN_COLORS, PEN_WIDTHS, useDoc } from "../store/doc";
import { deleteStrokes } from "../store/lasso";
import { useUi } from "../store/ui";
import { LINE_STYLES, lineOf } from "../ink/linestyle";
import type { StrokeLineStyle } from "../ink/types";

/** 档位的中文名（跟铅笔盒里的数值同源，只是这里按档报名字，四个字以内）。 */
const WIDTH_NAMES = ["细", "中", "粗", "更粗"];

export function InkTools() {
  const sel = useUi((s) => s.inkSel);
  // 订阅整本墨迹：改完线型/颜色/粗细要立刻重画这一条面板上的高亮。
  const ink = useDoc((s) => s.ink);
  const tool = useDoc((s) => s.tool);
  const docId = useDoc((s) => s.id);
  const currentPage = useDoc((s) => s.currentPage);
  const pageKeyAt = useDoc((s) => s.pageKeyAt);
  const lastDoc = useRef<string | null>(null);

  /**
   * 换工具 / 翻页 / 切文档就把选中清掉（插13-班1，E5）。
   * 以前切回钢笔，左下角还长期挂着一条「线型/颜色/取消选择」，纸面上又看不出选中了谁 ——
   * 这属于遮挡 + 误导，一个 effect 的事。选中只是界面状态，不记撤销。
   */
  useEffect(() => {
    if (lastDoc.current !== null && docId !== lastDoc.current) {
      lastDoc.current = docId;
      useUi.getState().selectInk(null, null);
      return;
    }
    lastDoc.current = docId;
    if (!sel) return;
    // 选笔迹只在「选择」工具下发生（ObjectLayer 只有 select 才接事件）。
    // 换到钢笔/橡皮/荧光笔/套索 => 选中已经没有意义，面板也不该继续压着纸。
    if (tool !== "select") {
      useUi.getState().selectInk(null, null);
      return;
    }
    // 翻到别的页：那一笔不在眼前了，留着面板只会误导（当前页按 pageKey 对，不用页码）。
    if (pageKeyAt(Math.max(0, currentPage - 1)) !== sel.page) {
      useUi.getState().selectInk(null, null);
    }
  }, [sel, tool, docId, currentPage, pageKeyAt]);

  if (!sel) return null;
  const stroke = (ink[sel.page] ?? []).find((one) => one.id === sel.id);
  if (!stroke) return null;

  const line = lineOf(stroke.line);
  const palette = stroke.tool === "highlighter" ? HIGHLIGHTER_COLORS : PEN_COLORS;
  // 粗细档位必须跟铅笔盒同源（palette.ts 那两个数组），别在面板里另造一套刻度。
  const widths = stroke.tool === "highlighter" ? HIGHLIGHTER_WIDTHS : PEN_WIDTHS;
  const restyle = (patch: { line?: StrokeLineStyle; color?: string; width?: number }, label: string) =>
    useDoc.getState().restyleStroke(sel.page, stroke.id, patch, label);

  return (
    <div className="obj-tools ink-tools" data-kind="ink">
      <div className="insert-row">
        <span className="obj-tools-label">线型</span>
        {LINE_STYLES.map((one) => (
          <button
            key={one.id}
            type="button"
            className={`chip ${line === one.id ? "is-active" : ""}`}
            data-line={one.id}
            aria-pressed={line === one.id}
            // 实线不写字段（跟落笔时同一条约定）：老文件、别人的 0.20.19 都读得懂。
            onClick={() => restyle({ line: one.id === "solid" ? undefined : one.id }, "改线型")}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="insert-row">
        <span className="obj-tools-label">颜色</span>
        {palette.map((value) => (
          <button
            key={value}
            type="button"
            className={`swatch ${stroke.color === value ? "is-active" : ""}`}
            style={{ background: value }}
            aria-label={`颜色 ${value}`}
            data-color={value}
            onClick={() => restyle({ color: value }, "改颜色")}
          />
        ))}
      </div>
      <div className="insert-row">
        <span className="obj-tools-label">粗细</span>
        {widths.map((value, index) => (
          <button
            key={value}
            type="button"
            // 老笔迹的宽度可能是滑条调出来的任意值（2.7 这种），那就一个档都不点亮。
            className={`chip ${Math.abs(stroke.width - value) < 0.05 ? "is-active" : ""}`}
            data-width={value}
            title={`${value} pt`}
            aria-pressed={Math.abs(stroke.width - value) < 0.05}
            onClick={() => restyle({ width: value }, "改粗细")}
          >
            {WIDTH_NAMES[index] ?? String(value)}
          </button>
        ))}
      </div>
      <div className="insert-row">
        <span className="obj-tools-label">{stroke.tool === "highlighter" ? "荧光笔" : "钢笔"}</span>
        <button
          type="button"
          className="chip is-danger"
          data-ink="delete"
          title="删掉这一笔（Ctrl+Z 一次就回来）"
          onClick={() => {
            // 走套索那条同款命令：按 id 删、整页快照记一条撤销，撤销回来顺序位置不变。
            deleteStrokes(sel.page, [stroke.id]);
            useUi.getState().selectInk(null, null);
          }}
        >
          删掉这一笔
        </button>
        <button
          type="button"
          className="chip"
          data-ink="deselect"
          onClick={() => useUi.getState().selectInk(null, null)}
        >
          取消选择
        </button>
      </div>
    </div>
  );
}

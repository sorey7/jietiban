// PDF 页面上的文字层：平时不显示（字是透明的），只为了让人能像在纸上那样框选文字。
// 选了字就能加黄色底纹或下划线——存的是页面坐标，翻页、缩放都跟着页面走。
import { useEffect, useState } from "react";
import { makeId } from "../ink/geometry";
import type { Rect } from "../objects/types";
import { currentDoc } from "../pdf/session";
import { useDoc } from "../store/doc";
import { useObjTool } from "../store/objTool";
import { addObject } from "../store/objects";
import { useFeedback } from "./feedback";

interface Span {
  left: number;
  top: number;
  width: number;
  height: number;
  text: string;
}

export function PageText({ pageIndex, scale }: { pageIndex: number; scale: number }) {
  const tool = useDoc((s) => s.tool);
  const active = tool === "mark";
  /** 这一页的显示角度：透明文字层必须和底图同一个方向，否则框选位置整体错位。 */
  const rotation = useDoc((s) => s.rotOfKey(pageIndex));
  /** 复制出来的页（负数键）的文字层要读它借的原件页。 */
  const phys = useDoc((s) => s.physOf(pageIndex));
  const [spans, setSpans] = useState<Span[]>([]);
  const markStyle = useObjTool((s) => s.markStyle);
  const markColor = useObjTool((s) => s.markColor);

  useEffect(() => {
    if (!active) return;
    const doc = currentDoc();
    if (!doc) return;
    let alive = true;
    void (async () => {
      try {
        const page = await doc.getPage(phys + 1);
        const viewport = page.getViewport({ scale, rotation });
        const content = await page.getTextContent();
        if (!alive) return;
        const next: Span[] = [];
        for (const item of content.items) {
          const chunk = item as { str?: string; width?: number; transform?: number[] };
          if (!chunk.str || !chunk.transform || chunk.str.trim().length === 0) continue;
          const [x, y] = viewport.convertToViewportPoint(chunk.transform[4], chunk.transform[5]);
          const height = Math.hypot(chunk.transform[2], chunk.transform[3]) * scale;
          next.push({
            left: x,
            top: y - height,
            width: Math.max(2, (chunk.width ?? 0) * scale),
            height: Math.max(4, height),
            text: chunk.str,
          });
        }
        setSpans(next);
      } catch {
        if (alive) setSpans([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [active, phys, pageIndex, scale, rotation]);

  if (!active) return null;

  const onUp = () => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const shell = document.querySelector<HTMLElement>(`.page-shell[data-page="${pageIndex + 1}"]`);
    if (!shell) return;
    const frame = shell.getBoundingClientRect();
    const page = useDoc.getState().sizeOfKey(pageIndex);
    if (!page) return;
    const range = selection.getRangeAt(0);
    const rects: Rect[] = [];
    for (const raw of Array.from(range.getClientRects())) {
      const left = (raw.left - frame.left) / scale;
      const top = (raw.top - frame.top) / scale;
      const right = (raw.right - frame.left) / scale;
      const bottom = (raw.bottom - frame.top) / scale;
      if (bottom < 0 || top > page.height || right < 0 || left > page.width) continue;
      const x = Math.max(0, left);
      const y = Math.max(0, top);
      const w = Math.min(page.width, right) - x;
      const h = Math.min(page.height, bottom) - y;
      if (w > 0.5 && h > 0.5) rects.push({ x, y, w, h });
    }
    selection.removeAllRanges();
    if (rects.length === 0) {
      useFeedback.getState().toast("这段文字没框住，从字的一端拖到另一端再松手。", "warn");
      return;
    }
    addObject(
      pageIndex,
      { kind: "mark", id: makeId(), style: markStyle, color: markColor, rects },
      markStyle === "highlight" ? "加底纹" : "划线",
    );
    useFeedback
      .getState()
      .toast(`${markStyle === "highlight" ? "已加底纹" : "已划线"} ${rects.length} 行。`, "done");
  };

  return (
    <div className="layer layer-text" onMouseUp={onUp} data-lines={spans.length}>
      {spans.map((span, i) => (
        <span
          key={i}
          style={{
            left: span.left,
            top: span.top,
            width: span.width,
            height: span.height,
            fontSize: span.height,
            lineHeight: `${span.height}px`,
          }}
        >
          {span.text}
        </span>
      ))}
    </div>
  );
}

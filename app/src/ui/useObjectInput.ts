// 在页上摆批注对象时的事件处理：文字框、便签、引线、矩形/椭圆/线段/箭头、云线都是「按住拖一个框」出来，
// 折线和多边形是「逐点单击」——按一下落一个顶点，点回第一个顶点 / 双击 / 回车才收尾。
// 折线：点回首点（CLOSE_RADIUS 内）= 闭合；双击 / 回车 = 开口结束；Esc = 整条取消。
// 指针捕获照样设在 .layer-events 自己身上；收笔只认 pointerup / pointercancel。
// 生成对象那段在 createFromDrag.ts，逐点单击的落在 commitPolygon.ts，这里只管事件。
import { useCallback, useEffect, useRef, useState } from "react";
import { scaleFromZoom, screenToPage } from "../ink/coords";
import { CLOSE_RADIUS, normalize, snapAngle } from "../objects/draft";
import { createFromDrag } from "./createFromDrag";
import { commitPolygon, commitPolyline } from "./commitPolygon";
import type { Point, Rect, ShapeKind } from "../objects/types";
import { useDoc } from "../store/doc";
import { useObjTool } from "../store/objTool";
import { inkDpr } from "./useInkInput";

export interface ObjectInputHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
}

/**
 * 摆批注时返回的东西：
 * · draft：拖动中的框；逐点单击的折线与多边形里装的是光标位置（w、h 是 0，只当一个点用）。
 * · draftPath：折线、多边形的顶点、线段的两个端点（都是页面坐标）。
 */
export interface ObjectInputResult {
  handlers: ObjectInputHandlers;
  draft: Rect | null;
  draftPath: Point[] | null;
}

/** 逐点单击的形状：折线、多边形。这两种都不拖框，按一下落一个顶点。 */
const clickShape = (): ShapeKind | null => {
  if (useDoc.getState().tool !== "shape") return null;
  const shape = useObjTool.getState().shape;
  return shape === "polygon" || shape === "polyline" ? shape : null;
};
const isSegment = (shape: ShapeKind) => shape === "line" || shape === "arrow";

/** 摆批注用的事件处理。返回的三个处理和落笔那套一样挂到 .layer-events 上。 */
export function useObjectInput(
  pageIndex: number,
  shellRef: React.RefObject<HTMLDivElement | null>,
  eventsRef: React.RefObject<HTMLDivElement | null>,
): ObjectInputResult {
  const tool = useDoc((s) => s.tool);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [draftPath, setDraftPath] = useState<Point[] | null>(null);
  const startRef = useRef<Point | null>(null);
  /** 折线 / 多边形：已经点下的顶点（页面坐标）。 */
  const polyRef = useRef<Point[]>([]);
  const lastClick = useRef<{ t: number; p: Point } | null>(null);

  const toPage = useCallback(
    (clientX: number, clientY: number): Point => {
      const rect = shellRef.current?.getBoundingClientRect();
      const p = screenToPage(clientX - (rect?.left ?? 0), clientY - (rect?.top ?? 0), {
        scale: scaleFromZoom(useDoc.getState().zoom),
        dpr: inkDpr(),
      });
      return { x: p.x, y: p.y };
    },
    [shellRef],
  );

  /** 把画到一半的东西全清掉（收尾、按 Esc、换工具都走这里）。 */
  const resetPoly = useCallback(() => {
    polyRef.current = [];
    lastClick.current = null;
    setDraftPath(null);
    setDraft(null);
  }, []);

  /** 收尾落成对象：多边形闭合、折线按 closed 走。pts 不够点数的直接丢弃，不留退化对象。 */
  const finishPoints = useCallback(
    (shape: ShapeKind, pts: Point[], closed: boolean) => {
      if (shape === "polygon") {
        if (pts.length >= 3) commitPolygon(pageIndex, pts);
        return;
      }
      // 折线：1 点丢弃；2 点当一条线段（闭不起来就开口）；3 点以上才可能闭合。
      if (pts.length >= 3) commitPolyline(pageIndex, pts, closed);
      else if (pts.length === 2) commitPolyline(pageIndex, pts, false);
    },
    [pageIndex],
  );

  // 回车 = 收尾（多边形闭合、折线开口）；Esc = 整条取消，不生成任何对象、不进撤销栈。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (polyRef.current.length === 0) return;
      const shape = clickShape();
      if (!shape) return;
      if (e.key === "Escape") {
        e.preventDefault();
        resetPoly();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const pts = polyRef.current;
        resetPoly();
        finishPoints(shape, pts, shape === "polygon");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finishPoints, resetPoly]);

  // 换到别的工具时，画到一半的折线 / 多边形不该留着。
  useEffect(() => {
    if (tool !== "shape" && polyRef.current.length > 0) resetPoly();
  }, [tool, resetPoly]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch") return;
      if (e.button !== 0 && e.button !== -1) return;
      // 「选择」工具不在这里做事：挪动、改大小由 ObjectLayer 的选中框接手。
      if (useDoc.getState().tool === "select") return;
      const layer = eventsRef.current;
      if (layer) {
        try {
          layer.setPointerCapture(e.pointerId);
        } catch {
          // 拿不到捕获也不影响摆对象。
        }
      }
      const point = toPage(e.clientX, e.clientY);

      // 折线 / 多边形走「逐点单击」：每次按下加一个顶点，点回首点闭合，双击 / 回车收尾。
      const shape = clickShape();
      if (shape) {
        const pts = polyRef.current;
        const prev = lastClick.current;
        const dbl = Boolean(prev && Date.now() - prev.t < 420 && Math.hypot(point.x - prev.p.x, point.y - prev.p.y) < 6);
        lastClick.current = { t: Date.now(), p: point };
        const nearFirst = pts.length >= 3 && Math.hypot(point.x - pts[0].x, point.y - pts[0].y) < CLOSE_RADIUS;
        if (nearFirst) {
          resetPoly();
          finishPoints(shape, pts, true);
          return;
        }
        // 双击收尾：折线是「开口结束」，多边形是「闭合」。
        if (dbl && pts.length > 0) {
          if (shape === "polyline" || pts.length >= 3) {
            resetPoly();
            finishPoints(shape, pts, shape === "polygon");
          }
          return;
        }
        const next = [...pts, point];
        polyRef.current = next;
        setDraftPath(next);
        setDraft({ x: point.x, y: point.y, w: 0, h: 0 });
        return;
      }

      startRef.current = point;
      setDraft({ x: point.x, y: point.y, w: 0, h: 0 });
    },
    [eventsRef, finishPoints, resetPoly, toPage],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const point = toPage(e.clientX, e.clientY);
      // 折线 / 多边形：松手也在画，光标就是橡皮筋的另一端。
      if (clickShape()) {
        if (polyRef.current.length > 0) setDraft({ x: point.x, y: point.y, w: 0, h: 0 });
        return;
      }
      const start = startRef.current;
      if (!start) return;
      const shape = useObjTool.getState().shape as ShapeKind;
      if (useDoc.getState().tool !== "shape") {
        setDraft(normalize(start, point));
        return;
      }
      if (isSegment(shape)) {
        // 线段/箭头：两个端点原样交给预览，方向不会丢。
        const end = shape === "line" && e.shiftKey ? snapAngle(start, point) : point;
        setDraftPath([start, end]);
        setDraft(normalize(start, end));
        return;
      }
      setDraft(normalize(start, point));
    },
    [toPage],
  );

  const finish = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const layer = eventsRef.current;
      if (layer?.hasPointerCapture(e.pointerId)) layer.releasePointerCapture(e.pointerId);
      // 折线 / 多边形是逐点单击：这一次松手只代表「落了一个顶点」，已经点下的顶点不能清。
      if (clickShape()) return;
      const start = startRef.current;
      startRef.current = null;
      setDraft(null);
      setDraftPath(null);
      if (!start) return;
      const rawEnd = toPage(e.clientX, e.clientY);
      // 线段按住 Shift：吸到 15 度一格（角度和长度一起对齐）。
      const shape = useObjTool.getState().shape as ShapeKind;
      const snap = useDoc.getState().tool === "shape" && shape === "line" && e.shiftKey;
      const end = snap ? snapAngle(start, rawEnd) : rawEnd;
      createFromDrag({ pageIndex, start, end });
    },
    [eventsRef, pageIndex, toPage],
  );

  return {
    handlers: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish },
    draft,
    draftPath,
  };
}

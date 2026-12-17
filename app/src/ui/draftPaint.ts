// 拖拽途中的「真形状」预览：一张透明画布，用和松手后完全一样的绘制函数画。
// 从 ObjectLayer 里拆出来，一是那边快到三百行了，二是这段好单独看、单独改。
import { boxAndRelative, CLOSE_RADIUS } from "../objects/draft";
import { drawShapeOnCanvas } from "../objects/shape";
import type { Point, Rect, ShapeKind, ShapeObj } from "../objects/types";

/** 多边形首点靠近光标时的强调色（和选中框、橡皮筋的蓝一致）。 */
const ACCENT = "#4f7cff";

export interface DraftLook {
  color: string;
  fill: string | null;
  width: number;
  opacity: number;
  fillOpacity: number;
}

/**
 * 拖拽途中要画的「真形状」：和松手后是同一份数据类型（ShapeObj），
 * 所以描边色、填充色、填充透明度在拖动的这一帧就看得见，松手不会跳。
 */
export function previewOf(shape: ShapeKind, draft: Rect | null, draftPath: Point[] | null, look: DraftLook): ShapeObj | null {
  const base = {
    kind: "shape" as const,
    id: "draft",
    stroke: look.color,
    fill: look.fill,
    width: look.width,
    opacity: look.opacity,
    fillOpacity: look.fillOpacity,
  };
  const pts = draftPath ?? [];
  if (pts.length >= 2) {
    if (shape === "line" || shape === "arrow") {
      const fit = boxAndRelative(pts.slice(0, 2));
      return { ...base, shape, ...fit.box, points: fit.rel };
    }
    if (shape === "polyline" || shape === "polygon") {
      const fit = boxAndRelative(pts);
      // 逐点单击的折线 / 多边形：已确定的边先按开口折线画（只描边），没走过的那一段交给橡皮筋。
      return { ...base, shape: "polyline", fill: null, ...fit.box, points: fit.rel };
    }
  }
  if (!draft) return null;
  if (shape === "polyline" || shape === "polygon") return null;
  return { ...base, shape, x: draft.x, y: draft.y, w: Math.max(1, draft.w), h: Math.max(1, draft.h) };
}

/**
 * 矩形 / 椭圆拖拽途中的横竖中线 + 中心点：方便对准「这一块正中间在哪」。
 * 白底 2px + 强调色 1px 虚线，深色填充上也看得见。**只画在预览层**，
 * 松手就没了 —— 不进 ShapeObj、不进笔迹、不进撤销栈、不进导出。
 */
function paintCenterGuides(ctx: CanvasRenderingContext2D, draft: Rect): void {
  const w = Math.abs(draft.w);
  const h = Math.abs(draft.h);
  if (w < 0.5 || h < 0.5) return; // 只点了一下、还没拉开，不闪一条中线
  const x0 = Math.min(draft.x, draft.x + draft.w);
  const x1 = Math.max(draft.x, draft.x + draft.w);
  const y0 = Math.min(draft.y, draft.y + draft.h);
  const y1 = Math.max(draft.y, draft.y + draft.h);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  ctx.save();
  ctx.lineCap = "butt";
  // 同一组线画两遍：先白后蓝，深色填充上也看得见。
  for (const pass of [0, 1]) {
    ctx.globalAlpha = pass === 0 ? 1 : 0.85;
    ctx.strokeStyle = pass === 0 ? "#ffffff" : ACCENT;
    ctx.lineWidth = pass === 0 ? 2 : 1;
    ctx.setLineDash(pass === 0 ? [] : [5, 4]);
    ctx.beginPath();
    ctx.moveTo(x0, cy);
    ctx.lineTo(x1, cy);
    ctx.moveTo(cx, y0);
    ctx.lineTo(cx, y1);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = ACCENT;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

export interface PaintArgs {
  canvas: HTMLCanvasElement;
  scale: number;
  tool: string;
  shape: ShapeKind;
  draft: Rect | null;
  draftPath: Point[] | null;
  look: DraftLook;
}

/** 把这一帧的预览画到画布上（尺寸跟着页面走，乘上屏幕倍率保持清晰）。 */
export function paintDraft({ canvas, scale, tool, shape, draft, draftPath, look }: PaintArgs): void {
  const shell = canvas.closest(".page-shell") as HTMLElement | null;
  if (!shell) return;
  const cssW = Math.max(1, shell.clientWidth);
  const cssH = Math.max(1, shell.clientHeight);
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);

  if (tool !== "shape") {
    // 文字框/便签/引线：不是形状，但也得看得见正在拉多大（细实线框，不用虚线）。
    if (!draft) return;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = look.color;
    ctx.lineWidth = 1;
    ctx.strokeRect(draft.x, draft.y, Math.max(1, draft.w), Math.max(1, draft.h));
    ctx.restore();
    return;
  }

  const pv = previewOf(shape, draft, draftPath, look);
  if (pv) drawShapeOnCanvas(ctx, pv, pv.stroke, pv.fill ?? null, pv.opacity ?? 1, pv.fillOpacity ?? 1);

  // 矩形 / 椭圆：拖拽中补横竖中线 + 中心点，方便对准。直线 / 箭头 / 折线 / 多边形 / 云线不画。
  if (draft && (shape === "rect" || shape === "ellipse")) paintCenterGuides(ctx, draft);

  // 折线 / 多边形（逐点单击）：已确定的边由上面那张折线预览画实线，这里补橡皮筋和顶点。
  const pts = draftPath ?? [];
  if ((shape !== "polygon" && shape !== "polyline") || pts.length === 0 || !draft) return;
  const cur = { x: draft.x, y: draft.y };
  const first = pts[0];
  const last = pts[pts.length - 1];
  const near = Math.hypot(cur.x - first.x, cur.y - first.y) < CLOSE_RADIUS;
  ctx.save();
  ctx.globalAlpha = look.opacity;
  ctx.strokeStyle = look.color;
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(0.8, look.width);
  // 最后一点 → 光标：实线，和已确定的边同色同粗。
  ctx.beginPath();
  ctx.moveTo(last.x, last.y);
  ctx.lineTo(cur.x, cur.y);
  ctx.stroke();
  if (pts.length >= 2) {
    // 光标 → 首点：淡色细虚线，示意「再点一下首点就闭合」。
    ctx.setLineDash([5, 4]);
    ctx.globalAlpha = look.opacity * 0.45;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cur.x, cur.y);
    ctx.lineTo(first.x, first.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // 顶点：首点在光标靠近时放大到约 1.6 倍，并换成强调色。
  pts.forEach((p, i) => {
    const isFirst = i === 0;
    ctx.beginPath();
    ctx.arc(p.x, p.y, isFirst && near ? 5.6 : 3.4, 0, Math.PI * 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = isFirst && near ? ACCENT : look.color;
    ctx.lineWidth = isFirst && near ? 2.4 : 1.4;
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}

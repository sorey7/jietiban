// 拖拽途中的「真形状」预览：一张透明画布，用和松手后完全一样的绘制函数画。
// 从 ObjectLayer 里拆出来，一是那边快到三百行了，二是这段好单独看、单独改。
import { boxAndRelative, CLOSE_RADIUS } from "../objects/draft";
import { drawShapeOnCanvas } from "../objects/shape";
import type { Point, Rect, ShapeKind, ShapeObj } from "../objects/types";

/** 多边形首点靠近光标时的强调色（和选中框、橡皮筋的蓝一致）。 */
const ACCENT = "#4f7cff";
/** 「正好是正方形 / 圆」提示的琥珀橙（与蓝虚线中线一眼分开）。 */
const SQUARE_HINT = "#EF9F27";
/** 迟滞：已经亮起提示后，只有差得更开才熄灭，临界线上不会一帧亮一帧灭。 */
let squareLit = false;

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
function paintCenterGuides(ctx: CanvasRenderingContext2D, draft: Rect, scale: number, shape: ShapeKind): void {
  const w = Math.abs(draft.w);
  const h = Math.abs(draft.h);
  if (w < 0.5 || h < 0.5) {
    squareLit = false;
    return; // 只点了一下、还没拉开，不闪一条中线
  }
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

  // 「正好是正方形 / 圆」：外框左上→右下 45° 橙色实线 + 椭圆另带淡橙虚线外接方框。
  // **只提示、不吸附**：不改 draft 的 w/h，松手对象仍是自己拖出来的尺寸。
  if (scale > 0 && w >= 6 && h >= 6) {
    const diff = Math.abs(w - h);
    const long = Math.max(w, h);
    const tolIn = Math.max(2 / scale, 0.015 * long);
    const tolOut = Math.max(3 / scale, 0.025 * long);
    squareLit = squareLit ? diff <= tolOut : diff <= tolIn;
    if (squareLit) {
      ctx.lineCap = "round";
      // 同一组线画两遍：先白衬底后琥珀橙，深色填充上也看得见。
      for (const pass of [0, 1]) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = pass === 0 ? "#ffffff" : SQUARE_HINT;
        ctx.lineWidth = (pass === 0 ? 4 : 1.8) / scale;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
      if (shape === "ellipse") {
        // 圆没有角可落，补一个很淡的虚线外接方框。
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = SQUARE_HINT;
        ctx.lineWidth = 1 / scale;
        ctx.setLineDash([4 / scale, 4 / scale]);
        ctx.strokeRect(x0, y0, w, h);
        ctx.setLineDash([]);
      }
      ctx.lineCap = "butt";
    }
  } else {
    squareLit = false;
  }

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

  // 矩形 / 椭圆：拖拽中补横竖中线 + 中心点（+ 正好正方形/圆时的 45° 对角线提示）。其它形状不画。
  if (draft && (shape === "rect" || shape === "ellipse")) paintCenterGuides(ctx, draft, scale, shape);
  else squareLit = false;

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

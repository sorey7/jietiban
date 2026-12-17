// 教学图章：√ × ★ 优 良 日期 签名位。
// 一件图章只有外框（x/y/w/h）和种类，画面里的每根线、每个字都按外框的**相对坐标**算出来，
// 屏幕（objects/render.ts）和导出（pdf/exportStamps.ts）都从 stampParts() 取同一份点，
// 所以放大缩小都不会糊，纸上和屏幕上的位置也不会差一截。
// 不放位图：一块 64 点的图章存成 PNG 是几十 KB，存成路径只有几十个字节。
import { fontStack } from "./geometry";
import { STAMP_KINDS, type Rect, type StampKind, type StampObj } from "./types";

/** 图章在菜单里的名字和「点一下放上去」的默认大小（点）。 */
export const STAMP_DEFS: { id: StampKind; label: string; w: number; h: number }[] = [
  { id: "check", label: "√", w: 56, h: 56 },
  { id: "cross", label: "×", w: 56, h: 56 },
  { id: "star", label: "★", w: 56, h: 56 },
  { id: "excellent", label: "优", w: 64, h: 64 },
  { id: "good", label: "良", w: 64, h: 64 },
  { id: "date", label: "日期", w: 132, h: 40 },
  { id: "sign", label: "签名位", w: 150, h: 46 },
];

export function stampDef(kind: StampKind): { id: StampKind; label: string; w: number; h: number } {
  return STAMP_DEFS.find((one) => one.id === kind) ?? STAMP_DEFS[0];
}

export function stampLabel(kind: StampKind): string {
  return STAMP_KINDS.includes(kind) ? stampDef(kind).label : "√";
}

/** 当天日期，写成 2026.11.19。日期图章新建时就用这一串，之后存进 标注.json 不再变。 */
export function todayStamp(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}.${p(now.getMonth() + 1)}.${p(now.getDate())}`;
}

/** 一段线：pts 两个点起，width 是线宽（点）。 */
export interface StampLine {
  pts: { x: number; y: number }[];
  width: number;
}

/** 图章的画面：先画框，再画线，再填多边形，最后写字。全部是页面坐标。 */
export interface StampParts {
  /** 外框（优、良、日期有边框；√ × ★ 签名位没有）。 */
  frames: { rect: Rect; width: number }[];
  lines: StampLine[];
  fills: { x: number; y: number }[][];
  text?: { text: string; box: Rect; size: number };
}

/**
 * 外框里的相对坐标 → 页面坐标。
 * 用 min(w,h) 当「笔画粗细」的基准：图章缩到 20 点，线也跟着细，不会糊成一团黑。
 */
function at(obj: StampObj, rx: number, ry: number) {
  return { x: obj.x + obj.w * rx, y: obj.y + obj.h * ry };
}

export function stampParts(obj: StampObj): StampParts {
  const min = Math.max(4, Math.min(obj.w, obj.h));
  const parts: StampParts = { frames: [], lines: [], fills: [] };
  const label = stampLabel(obj.stamp);

  if (obj.stamp === "check") {
    parts.lines.push({ pts: [at(obj, 0.1, 0.56), at(obj, 0.36, 0.86), at(obj, 0.92, 0.1)], width: min * 0.15 });
    return parts;
  }
  if (obj.stamp === "cross") {
    parts.lines.push({ pts: [at(obj, 0.14, 0.14), at(obj, 0.86, 0.86)], width: min * 0.13 });
    parts.lines.push({ pts: [at(obj, 0.86, 0.14), at(obj, 0.14, 0.86)], width: min * 0.13 });
    return parts;
  }
  if (obj.stamp === "star") {
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    const R = min * 0.46;
    const r = R * 0.42;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < 10; i++) {
      const rad = ((-90 + i * 36) * Math.PI) / 180;
      const d = i % 2 === 0 ? R : r;
      pts.push({ x: cx + d * Math.cos(rad), y: cy + d * Math.sin(rad) });
    }
    parts.fills.push(pts);
    return parts;
  }

  if (obj.stamp === "date") {
    const size = Math.min(obj.h * 0.5, obj.w * 0.13);
    parts.frames.push({ rect: inset(obj, 0.03, 0.08), width: Math.max(0.8, min * 0.055) });
    parts.text = { text: obj.text && obj.text.trim() ? obj.text : todayStamp(), box: textArea(obj, size), size };
    return parts;
  }
  if (obj.stamp === "sign") {
    parts.lines.push({ pts: [at(obj, 0.06, 0.86), at(obj, 0.94, 0.86)], width: Math.max(0.8, min * 0.05) });
    const size = Math.min(obj.h * 0.42, obj.w * 0.22);
    parts.text = { text: "签名", box: textArea(obj, size), size };
    return parts;
  }

  // 优 / 良：一个方框 + 中间一个大字。
  const size = min * 0.6;
  parts.frames.push({ rect: inset(obj, 0.06, 0.06), width: Math.max(0.8, min * 0.055) });
  parts.text = { text: label, box: textArea(obj, size), size };
  return parts;
}

function inset(obj: StampObj, fx: number, fy: number): Rect {
  return {
    x: obj.x + obj.w * fx,
    y: obj.y + obj.h * fy,
    w: Math.max(1, obj.w * (1 - fx * 2)),
    h: Math.max(1, obj.h * (1 - fy * 2)),
  };
}

/**
 * 一行字占的框：上下居中、左右留一点。
 * 屏幕和纸上都把基线放在 box.y + size*0.98，所以同一串字在两边的高低差不到 0.3 点。
 */
function textArea(obj: StampObj, size: number): Rect {
  const pad = obj.w * 0.05;
  return { x: obj.x + pad, y: obj.y + (obj.h - size) / 2, w: Math.max(1, obj.w - pad * 2), h: size * 1.3 };
}

/** 文字基线（屏幕和导出共用这一个公式）。 */
export function stampBaselineY(box: Rect, size: number): number {
  return box.y + size * 0.98;
}

/** 把一枚图章画到画布上。画布的变换已经按页面→屏幕做好了，这里一律用点。 */
export function drawStampOnCanvas(ctx: CanvasRenderingContext2D, obj: StampObj, color: string, alpha: number): void {
  const parts = stampParts(obj);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const frame of parts.frames) {
    ctx.lineWidth = frame.width;
    ctx.strokeRect(frame.rect.x, frame.rect.y, frame.rect.w, frame.rect.h);
  }
  for (const line of parts.lines) {
    ctx.lineWidth = line.width;
    ctx.beginPath();
    line.pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  for (const poly of parts.fills) {
    ctx.beginPath();
    poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  if (parts.text) {
    const { text, box, size } = parts.text;
    ctx.font = `${size}px ${fontStack("hei")}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, box.x + box.w / 2, stampBaselineY(box, size));
    ctx.textAlign = "left";
  }
  ctx.restore();
}

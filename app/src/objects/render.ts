// 把一页上的批注对象画到画布上。画布已经由调用方按页面坐标变换过，
// 所以这里一律用点为单位，跟笔迹、跟导出完全是同一套坐标。
import { alphaOf, fontStack } from "./geometry";
import { imageFor } from "./images";
import { drawShapeOnCanvas } from "./shape";
import { drawStampOnCanvas } from "./stamp";
import { lineHeight, wrapText } from "./text";
import { boundsOf, calloutBox, noteBox, NOTE_HEAD, type PageObject, type Rect, type TextObj } from "./types";

export interface DrawObjectsOptions {
  /** 正在用输入框编辑的那个对象：文字先不画，免得和输入框里的字重成一团。 */
  editingId?: string | null;
  /** 页面反色：只改屏幕上的颜色。 */
  invert?: boolean;
  /** 正在拖动/缩放的虚线预览框，画在最上面。 */
  marquee?: Rect | null;
}

/** 反色时把深色翻成浅色、浅色翻成深色，纸是黑的就写不出黑字。 */
function pickColor(color: string, invert: boolean): string {
  if (!invert) return color;
  if (/^#(111827|4b5563|000000|1f2937)$/i.test(color)) return "#e5e7eb";
  if (/^#(ffffff|fff)$/i.test(color)) return "#111827";
  return color;
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const k = Math.min(radius, Math.min(r.w, r.h) / 2);
  ctx.beginPath();
  ctx.moveTo(r.x + k, r.y);
  ctx.lineTo(r.x + r.w - k, r.y);
  ctx.quadraticCurveTo(r.x + r.w, r.y, r.x + r.w, r.y + k);
  ctx.lineTo(r.x + r.w, r.y + r.h - k);
  ctx.quadraticCurveTo(r.x + r.w, r.y + r.h, r.x + r.w - k, r.y + r.h);
  ctx.lineTo(r.x + k, r.y + r.h);
  ctx.quadraticCurveTo(r.x, r.y + r.h, r.x, r.y + r.h - k);
  ctx.lineTo(r.x, r.y + k);
  ctx.quadraticCurveTo(r.x, r.y, r.x + k, r.y);
  ctx.closePath();
}

/** 在框里按折行结果逐行写字，行高和导出用同一份算法。align 决定每行靠左、居中还是靠右。 */
function paintText(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: Rect,
  size: number,
  color: string,
  family?: string,
  maxRows = 999,
  align?: string,
): void {
  ctx.fillStyle = color;
  ctx.font = `${size}px ${fontStack(family)}`;
  ctx.textBaseline = "alphabetic";
  const rows = wrapText(text, box.w, size).slice(0, maxRows);
  ctx.textAlign = align === "center" ? "center" : align === "right" ? "right" : "left";
  const anchor = align === "center" ? box.x + box.w / 2 : align === "right" ? box.x + box.w : box.x;
  rows.forEach((row, i) => {
    ctx.fillText(row, anchor, box.y + size + i * lineHeight(size));
  });
  ctx.textAlign = "left";
}

/** 文本框的白底 / 淡黄底和细线框：屏幕、导出的 PNG 都走这一份。 */
function drawTextBoxBg(ctx: CanvasRenderingContext2D, obj: TextObj, invert: boolean): void {
  if (!obj.bg && !obj.border) return;
  if (obj.bg) {
    ctx.fillStyle = obj.bg === "cream" ? "#fdf6d8" : "#ffffff";
    roundRect(ctx, obj, 2);
    ctx.fill();
  }
  if (obj.border) {
    ctx.strokeStyle = pickColor(obj.border, invert);
    ctx.lineWidth = 0.9;
    roundRect(ctx, obj, 2);
    ctx.stroke();
  }
}

/** 一页的批注对象逐层画：压制过的白块最下（当纸用）、高亮其次、形状和引线居中、文字和便签在上面。 */
export function drawObjects(
  ctx: CanvasRenderingContext2D,
  objects: PageObject[],
  opt: DrawObjectsOptions = {},
): void {
  const invert = opt.invert === true;
  const marks = objects.filter((o) => o.kind === "mark");
  const shapes = objects.filter((o) => o.kind === "shape");
  const callouts = objects.filter((o) => o.kind === "callout");
  const images = objects.filter((o) => o.kind === "image");
  const texts = objects.filter((o) => o.kind === "text" || o.kind === "note");
  const stamps = objects.filter((o) => o.kind === "stamp");

  // 压制过的白块（S36）最先画：它已经是「纸的一部分」，要压在 PDF 底图之上、
  // 所有高亮、形状、文字、图章和笔迹之下。下面那些循环一律跳过它，免得又被画到最上层。
  for (const obj of shapes) {
    if (obj.kind !== "shape" || obj.baked !== true) continue;
    drawShapeOnCanvas(
      ctx,
      obj,
      pickColor(obj.stroke, invert),
      obj.fill,
      alphaOf(obj),
      alphaOf({ opacity: obj.fillOpacity ?? obj.opacity }),
    );
  }

  for (const obj of marks) {
    if (obj.kind !== "mark") continue;
    ctx.save();
    for (const r of obj.rects) {
      if (obj.style === "highlight") {
        ctx.globalAlpha = 0.38;
        ctx.fillStyle = obj.color;
        ctx.fillRect(r.x, r.y, r.w, r.h);
      } else {
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(r.x, r.y + r.h - 1);
        ctx.lineTo(r.x + r.w, r.y + r.h - 1);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  for (const obj of shapes) {
    if (obj.kind !== "shape") continue;
    if (obj.baked === true) continue; // 压制过的上面已经画过了（要压在批注下面）
    drawShapeOnCanvas(
      ctx,
      obj,
      pickColor(obj.stroke, invert),
      obj.fill,
      alphaOf(obj),
      alphaOf({ opacity: obj.fillOpacity ?? obj.opacity }),
    );
  }

  for (const obj of callouts) {
    if (obj.kind !== "callout") continue;
    const box = calloutBox(obj);
    ctx.save();
    ctx.strokeStyle = pickColor(obj.color, invert);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(obj.a.x, obj.a.y);
    ctx.lineTo(obj.b.x, obj.b.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(obj.a.x, obj.a.y, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = pickColor(obj.color, invert);
    ctx.fill();
    ctx.globalAlpha = invert ? 0.22 : 0.9;
    ctx.fillStyle = invert ? "#111827" : "#ffffff";
    roundRect(ctx, box, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = pickColor(obj.color, invert);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    if (opt.editingId !== obj.id) paintText(ctx, obj.text, { ...box, x: box.x + 4 }, obj.size, pickColor(obj.color, invert));
    ctx.restore();
  }

  for (const obj of images) {
    if (obj.kind !== "image") continue;
    const img = imageFor(obj.file);
    const deg = ((obj.rotation ?? 0) % 360) * (Math.PI / 180);
    ctx.save();
    ctx.globalAlpha = alphaOf(obj);
    if (!img) {
      // 图还没读好：先画个浅框占位，读好会重画。
      ctx.strokeStyle = "rgba(120,130,150,0.5)";
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
    } else if (deg) {
      // 绕框中心转，转动前后中心不动，所以选中框也是同一个中心。
      ctx.translate(obj.x + obj.w / 2, obj.y + obj.h / 2);
      ctx.rotate(deg);
      ctx.drawImage(img, -obj.w / 2, -obj.h / 2, obj.w, obj.h);
    } else {
      ctx.drawImage(img, obj.x, obj.y, obj.w, obj.h);
    }
    ctx.restore();
  }

  for (const obj of texts) {
    if (obj.kind === "note") {
      const box = noteBox(obj);
      ctx.save();
      ctx.globalAlpha = alphaOf(obj);
      ctx.fillStyle = obj.color;
      roundRect(ctx, box, 4);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.16)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
      if (opt.editingId !== obj.id) {
        // 折起来只画第一行 + 一个展开的小三角；展开时画全文。
        const rows = obj.collapsed ? 1 : 999;
        paintText(ctx, obj.text, { x: box.x + 6, y: box.y + 4, w: box.w - 12, h: box.h - 8 }, 11, "#1f2937", undefined, rows);
      }
      if (obj.collapsed) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#6b7280";
        ctx.lineWidth = 1.2;
        const cx = box.x + box.w - 12;
        const cy = box.y + NOTE_HEAD / 2;
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 2);
        ctx.lineTo(cx, cy + 3);
        ctx.lineTo(cx + 4, cy - 2);
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    if (obj.kind === "text" && opt.editingId !== obj.id) {
      ctx.save();
      ctx.globalAlpha = alphaOf(obj);
      drawTextBoxBg(ctx, obj, invert);
      paintText(ctx, obj.text, obj, obj.size, pickColor(obj.color, invert), obj.font, 999, obj.align);
      ctx.restore();
    }
  }

  // 图章盖在最上面：批改的红√红×压在字和便签上也看得见（和纸上的叠放次序一致）。
  for (const obj of stamps) {
    if (obj.kind !== "stamp") continue;
    drawStampOnCanvas(ctx, obj, pickColor(obj.color, invert), alphaOf(obj));
  }

  if (opt.marquee) {
    const r = opt.marquee;
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = "rgba(79,124,255,0.95)";
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }
}

/** 一页上有几个对象，诊断信息和导出统计要用。 */
export function countObjects(objects: PageObject[] | undefined): number {
  return objects ? objects.length : 0;
}

/** 点是否落在一个矩形里（给命中判断用）。 */
export function rectHas(r: Rect, x: number, y: number, pad = 0): boolean {
  return x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}

/** 对象的外框，选择框和缩放手柄用。 */
export function frameOf(obj: PageObject): Rect {
  return boundsOf(obj);
}

// 把批注对象画进导出的 PDF。位置换算全部走 ink/coords.ts 的 displayToPdf（经 pdf/frames.ts），
// 和屏幕、和笔迹用同一份公式；90/180/270 度旋转的页面先把四个角换算再取外框，所以不会画歪。
import type { PDFImage, PDFPage } from "pdf-lib";
import { degrees, rgb } from "pdf-lib";
import { displayToPdf, type Rotation } from "../ink/coords";
import type { FontFamily } from "../objects/types";
import { alphaOf, fontStack } from "../objects/geometry";
import { lineHeight, measure, wrapText } from "../objects/text";
import { beginAlpha, endAlpha, withAlpha } from "./alpha";
import {
  calloutBox,
  noteBox,
  type CalloutObj,
  type ImageObj,
  type MarkObj,
  type NoteObj,
  type PageObject,
  type Rect,
  type TextObj,
} from "../objects/types";
import { hexToRgb } from "./color";
import { drawShapePdf } from "./exportShapes";
import { drawStampPdf } from "./exportStamps";
import { pdfRect, placeImage } from "./frames";
import type { FontBook } from "./fonts";

export interface ObjectExportOptions {
  /** 三种中文字体；没有字体时文字会画成 4 倍大的图（不糊，只是不是文字对象）。 */
  fonts: FontBook;
  /** 半透明模式：高亮更淡一点。 */
  translucent?: boolean;
}

export interface DrawAllOptions extends ObjectExportOptions {
  rotation: Rotation;
  pageWidth: number;
  pageHeight: number;
  /** 按相对路径读图片原始字节。 */
  image: (file: string) => Promise<{ bytes: Uint8Array; mime: string } | null>;
  embed: (bytes: Uint8Array, mime: string) => Promise<PDFImage | null>;
  raster?: (dataUrl: string) => Promise<PDFImage | null>;
  /** 一份导出里共用：同一张图只读一次、只嵌一次。 */
  imageCache?: Map<string, Promise<PDFImage | null>>;
}

function drawMark(page: PDFPage, obj: MarkObj, w: number, h: number, rotation: Rotation, opt: DrawAllOptions): void {
  const color = hexToRgb(obj.color);
  for (const r of obj.rects) {
    if (obj.style === "highlight") {
      withAlpha(page, opt.translucent ? 0.26 : 0.36, () =>
        page.drawRectangle({
          ...pdfRect(r, rotation, w, h),
          color: rgb(color.r, color.g, color.b),
        }),
      );
      continue;
    }
    const a = displayToPdf(r.x, r.y + r.h - 1, rotation, w, h);
    const b = displayToPdf(r.x + r.w, r.y + r.h - 1, rotation, w, h);
    withAlpha(page, 0.95, () =>
      page.drawLine({ start: a, end: b, thickness: 1.4, color: rgb(color.r, color.g, color.b) }),
    );
  }
}

function drawCallout(page: PDFPage, obj: CalloutObj, w: number, h: number, rotation: Rotation, opt: DrawAllOptions, fallback?: PDFImage): void {
  const color = hexToRgb(obj.color);
  const a = displayToPdf(obj.a.x, obj.a.y, rotation, w, h);
  const b = displayToPdf(obj.b.x, obj.b.y, rotation, w, h);
  page.drawLine({ start: a, end: b, thickness: 1.2, color: rgb(color.r, color.g, color.b) });
  page.drawCircle({ x: a.x, y: a.y, size: 2.4, color: rgb(color.r, color.g, color.b) });
  const box = calloutBox(obj);
  withAlpha(page, 0.92, () =>
    page.drawRectangle({
      ...pdfRect(box, rotation, w, h),
      color: rgb(1, 1, 1),
      borderColor: rgb(color.r, color.g, color.b),
      borderWidth: 0.8,
    }),
  );
  drawTextLines(page, obj.text, { x: box.x + 4, y: box.y, w: box.w - 8, h: box.h }, obj.size, obj.color, rotation, w, h, opt, {
    family: undefined,
    fallback,
  });
}

interface TextCall {
  family?: FontFamily;
  fallback?: PDFImage;
  opacity?: number;
  maxRows?: number;
  /** 每行靠哪边：左、中、右（第 15 轮的文本框样式）。 */
  align?: string;
}

/** 文字：有对应字体就写成真文字（可选中、可搜索），没有就贴兜底图。 */
function drawTextLines(
  page: PDFPage,
  text: string,
  box: Rect,
  size: number,
  colorHex: string,
  rotation: Rotation,
  w: number,
  h: number,
  opt: DrawAllOptions,
  call: TextCall = {},
): void {
  if (!text) return;
  if (call.fallback) return placeImage(page, call.fallback, box, rotation, w, h, 0, call.opacity ?? 1);
  const font = opt.fonts.get(call.family);
  if (!font) return;
  const color = hexToRgb(colorHex);
  const opened = beginAlpha(page, call.opacity ?? 1);
  wrapText(text, box.w, size)
    .slice(0, call.maxRows ?? 999)
    .forEach((row, i) => {
      if (!row) return;
      const shift =
        call.align === "center" ? (box.w - measure(row, size)) / 2 : call.align === "right" ? box.w - measure(row, size) : 0;
      const baseline = displayToPdf(box.x + Math.max(0, shift), box.y + size * 0.98 + i * lineHeight(size), rotation, w, h);
      page.drawText(row, {
        x: baseline.x,
        y: baseline.y,
        size,
        font,
        color: rgb(color.r, color.g, color.b),
        rotate: degrees(rotation),
      });
    });
  endAlpha(page, opened);
}

/** 没有这个字体时：把这一段字画成 4 倍大的透明 PNG，再当图贴上去。 */
export function renderTextPng(text: string, box: Rect, size: number, colorHex: string, family?: string, align?: string): string | null {
  if (!text.trim()) return null;
  const factor = 4;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(box.w * factor));
  canvas.height = Math.max(1, Math.ceil(box.h * factor));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(factor, factor);
  ctx.fillStyle = colorHex;
  ctx.font = `${size}px ${fontStack(family)}`;
  wrapText(text, box.w, size).forEach((row, i) => {
    const shift = align === "center" ? (box.w - measure(row, size)) / 2 : align === "right" ? box.w - measure(row, size) : 0;
    ctx.fillText(row, Math.max(0, shift), size * 0.98 + i * lineHeight(size));
  });
  return canvas.toDataURL("image/png");
}

/** 文字类对象的框、字号、字体（便签、文字框、引线文字各不一样）。 */
export function textBoxOf(obj: PageObject): { text: string; box: Rect; size: number; color: string; font?: FontFamily; maxRows?: number; align?: string } | null {
  if (obj.kind === "text") {
    const t = obj as TextObj;
    return { text: t.text, box: { x: t.x, y: t.y, w: t.w, h: t.h }, size: t.size, color: t.color, font: t.font, align: t.align };
  }
  if (obj.kind === "note") {
    const n = obj as NoteObj;
    const box = noteBox(n);
    return { text: n.text, box: { x: box.x + 6, y: box.y + 4, w: box.w - 12, h: box.h - 8 }, size: 11, color: "#1f2937", maxRows: n.collapsed ? 1 : 999 };
  }
  if (obj.kind === "callout") {
    const b = calloutBox(obj);
    return { text: obj.text, box: { x: b.x + 4, y: b.y, w: b.w - 8, h: b.h }, size: obj.size, color: obj.color };
  }
  return null;
}

export function usedFamilies(objects: PageObject[]): FontFamily[] {
  const out = new Set<FontFamily>();
  for (const obj of objects) if (obj.kind === "text" && obj.text.trim()) out.add(obj.font ?? "hei");
  if (objects.some((o) => o.kind === "note" || o.kind === "callout")) out.add("hei");
  // 图章里的「优 良 签名 日期」也是中文，得把黑体一起嵌进去。
  if (objects.some((o) => o.kind === "stamp")) out.add("hei");
  return [...out];
}

async function drawImageObject(page: PDFPage, obj: ImageObj, w: number, h: number, rotation: Rotation, opt: DrawAllOptions): Promise<void> {
  let pending = opt.imageCache?.get(obj.file);
  if (!pending) {
    pending = (async () => {
      const data = await opt.image(obj.file);
      if (!data) return null;
      return opt.embed(data.bytes, data.mime);
    })();
    opt.imageCache?.set(obj.file, pending);
  }
  const img = await pending;
  if (!img) return;
  const box = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  placeImage(page, img, box, rotation, w, h, obj.rotation ?? 0, alphaOf(obj));
}

/** 一页上的全部对象，按「压制白块 → 高亮 → 形状 → 引线 → 图片 → 文字」的顺序画。 */
export async function drawObjectsOnPage(page: PDFPage, objects: PageObject[], opt: DrawAllOptions): Promise<number> {
  let drawn = 0;
  const w = opt.pageWidth;
  const h = opt.pageHeight;
  const rotation = opt.rotation;
  // 没有可用字体时先把文字都画成图，一张一张异步嵌进来。
  const fallback = new Map<string, PDFImage>();
  if (opt.raster) {
    for (const obj of objects) {
      const info = textBoxOf(obj);
      if (!info || !info.text.trim()) continue;
      if (opt.fonts.get(info.font)) continue;
      const dataUrl = renderTextPng(info.text, info.box, info.size, info.color, info.font, info.align);
      const img = dataUrl ? await opt.raster(dataUrl) : null;
      if (img) fallback.set(obj.id, img);
    }
  }
  // 压制过的白块（S36）最先画：屏幕上它就压在 PDF 内容上、一切批注与笔迹之下，
  // 纸上必须是同一个叠放次序，否则打印/导出会把盖住的内容又露出来。
  for (const obj of objects) {
    if (obj.kind !== "shape" || obj.baked !== true) continue;
    drawShapePdf(page, obj, rotation, w, h);
    drawn++;
  }
  for (const obj of objects) {
    if (obj.kind !== "mark") continue;
    drawMark(page, obj, w, h, rotation, opt);
    drawn++;
  }
  for (const obj of objects) {
    if (obj.kind === "shape") {
      if (obj.baked === true) continue; // 上面已经画过了（要压在批注下面）
      drawShapePdf(page, obj, rotation, w, h);
      drawn++;
    } else if (obj.kind === "callout") {
      drawCallout(page, obj, w, h, rotation, opt, fallback.get(obj.id));
      drawn++;
    } else if (obj.kind === "image") {
      await drawImageObject(page, obj, w, h, rotation, opt);
      drawn++;
    }
  }
  for (const obj of objects) {
    if (obj.kind === "note") {
      const color = hexToRgb(obj.color);
      withAlpha(page, alphaOf(obj), () =>
        page.drawRectangle({
          ...pdfRect(noteBox(obj), rotation, w, h),
          color: rgb(color.r, color.g, color.b),
          borderColor: rgb(0.72, 0.72, 0.74),
          borderWidth: 0.8,
        }),
      );
    }
    if (obj.kind !== "note" && obj.kind !== "text") continue;
    if (obj.kind === "text" && (obj.bg || obj.border)) {
      // 白底 / 淡黄底、细线框：和屏幕上同一块矩形、同一个颜色（导出的 PNG 走的是屏幕那份代码）。
      const fill = obj.bg ? hexToRgb(obj.bg === "cream" ? "#fdf6d8" : "#ffffff") : null;
      const line = obj.border ? hexToRgb(obj.border) : null;
      withAlpha(page, alphaOf(obj), () =>
        page.drawRectangle({
          ...pdfRect({ x: obj.x, y: obj.y, w: obj.w, h: obj.h }, rotation, w, h),
          ...(fill ? { color: rgb(fill.r, fill.g, fill.b) } : {}),
          ...(line ? { borderColor: rgb(line.r, line.g, line.b), borderWidth: 0.9 } : {}),
        }),
      );
    }
    const info = textBoxOf(obj);
    if (info) {
      const alpha = obj.kind === "note" || obj.kind === "text" ? alphaOf(obj) : 1;
      drawTextLines(page, info.text, info.box, info.size, info.color, rotation, w, h, opt, {
        family: info.font,
        fallback: fallback.get(obj.id),
        opacity: alpha,
        maxRows: obj.kind === "note" ? info.maxRows : undefined,
        align: info.align,
      });
    }
    drawn++;
  }
  // 图章最后画：屏幕上也压在最上面，纸上和屏幕的叠放次序要一样。
  for (const obj of objects) {
    if (obj.kind !== "stamp") continue;
    drawStampPdf(page, obj, { fonts: opt.fonts, rotation, pageWidth: w, pageHeight: h });
    drawn++;
  }
  return drawn;
}

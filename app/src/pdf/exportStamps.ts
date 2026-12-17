// 图章写进 PDF：取 objects/stamp.ts 的同一份点，换算走 pdf/frames.ts，
// 所以纸上那枚 √ 和屏幕上那枚位置一致（判据要的是 ≤1 点）。
// 全是矢量：线是 drawLine，边框是 drawRectangle，★ 是一条闭合填充路径，字是真的文字（可选中）。
import {
  closePath,
  degrees,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  setLineCap,
  setLineJoin,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import { displayToPdf, type Rotation } from "../ink/coords";
import type { StampObj } from "../objects/types";
import { stampBaselineY, stampParts } from "../objects/stamp";
import { beginAlpha, endAlpha } from "./alpha";
import { hexToRgb } from "./color";
import { pdfRect } from "./frames";
import type { FontBook } from "./fonts";

export interface StampExportOptions {
  fonts: FontBook;
  rotation: Rotation;
  pageWidth: number;
  pageHeight: number;
}

/** 一枚图章画进 PDF；文字没字体时只画框和线（不硬撑，也不假装画了）。 */
export function drawStampPdf(page: PDFPage, obj: StampObj, opt: StampExportOptions): void {
  const color = hexToRgb(obj.color);
  const parts = stampParts(obj);
  const w = opt.pageWidth;
  const h = opt.pageHeight;
  const rotation = opt.rotation;
  const tint = rgb(color.r, color.g, color.b);
  const opened = beginAlpha(page, Math.min(1, Math.max(0.05, obj.opacity ?? 1)));

  for (const frame of parts.frames) {
    page.drawRectangle({
      ...pdfRect(frame.rect, rotation, w, h),
      borderColor: tint,
      borderWidth: frame.width,
    });
  }
  for (const line of parts.lines) {
    // 屏幕上笔画是圆头圆角（ctx.lineCap = "round"），纸上也得是：
    // pdf-lib 的线默认是平头，不设的话 √ 的两端会比屏幕上短半个线宽，
    // 量包围盒就差 2 点——「纸上和屏幕一致」这条判据过不去，看着也确实是缺一角。
    page.pushOperators(pushGraphicsState(), setLineCap(1), setLineJoin(1));
    for (let i = 1; i < line.pts.length; i++) {
      const a = displayToPdf(line.pts[i - 1].x, line.pts[i - 1].y, rotation, w, h);
      const b = displayToPdf(line.pts[i].x, line.pts[i].y, rotation, w, h);
      page.drawLine({ start: a, end: b, thickness: line.width, color: tint });
    }
    page.pushOperators(popGraphicsState());
  }
  for (const poly of parts.fills) {
    if (poly.length < 3) continue;
    // 填色必须自己带：pushOperators 走的是「当前填充色」，不设就是默认的黑 ——
    // 屏幕上红星、纸上黑星（第一版就是这么错的）。
    const ops: PDFOperator[] = [setFillingRgbColor(color.r, color.g, color.b)];
    poly.forEach((p, i) => {
      const q = displayToPdf(p.x, p.y, rotation, w, h);
      const px = Math.round(q.x * 100) / 100;
      const py = Math.round(q.y * 100) / 100;
      ops.push(i === 0 ? moveTo(px, py) : lineTo(px, py));
    });
    ops.push(closePath(), fill());
    page.pushOperators(...ops);
  }
  if (parts.text) {
    const font = opt.fonts.get("hei");
    if (font) {
      const { text, box, size } = parts.text;
      // 居中用字体自己的量宽（不是估的），屏幕上用 measureText，两边一致。
      const tw = font.widthOfTextAtSize(text, size);
      const baseline = displayToPdf(box.x + (box.w - tw) / 2, stampBaselineY(box, size), rotation, w, h);
      page.drawText(text, { x: baseline.x, y: baseline.y, size, font, color: tint, rotate: degrees(rotation) });
    }
  }
  endAlpha(page, opened);
}

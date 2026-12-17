// 屏幕坐标里的框、点，换到 PDF 用户坐标。全部跟着 ink/coords.ts 的 displayToPdf 走，
// 所以 0/90/180/270 度旋转的页面不会画歪；图片还能再叠一个自己的角度（绕框中心转）。
import type { PDFImage, PDFPage } from "pdf-lib";
import { degrees } from "pdf-lib";
import { displayToPdf, type Rotation } from "../ink/coords";
import type { Point, Rect } from "../objects/types";

export interface Frame {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** 一块屏幕矩形在 PDF 里的外框（旋转页先换四角再取外框）。 */
export function frameOf(rect: Rect, rotation: Rotation, w: number, h: number): Frame {
  const pts = [
    displayToPdf(rect.x, rect.y, rotation, w, h),
    displayToPdf(rect.x + rect.w, rect.y, rotation, w, h),
    displayToPdf(rect.x, rect.y + rect.h, rotation, w, h),
    displayToPdf(rect.x + rect.w, rect.y + rect.h, rotation, w, h),
  ];
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** 同上，直接给成画矩形要的形状。 */
export function pdfRect(rect: Rect, rotation: Rotation, w: number, h: number): { x: number; y: number; width: number; height: number } {
  const f = frameOf(rect, rotation, w, h);
  return { x: f.minX, y: f.minY, width: Math.max(0.4, f.maxX - f.minX), height: Math.max(0.4, f.maxY - f.minY) };
}

/**
 * 贴一张图，可以带自己的角度（顺时针，度），绕框中心转。
 * 位置是这样推出来的：先算框中心在 PDF 里的位置，再把锚点退到「左上角」——
 * 这样一个公式同时管页面旋转和图片自身角度，不会出现「屏幕上转了、纸上没转」。
 */
export function placeImage(
  page: PDFPage,
  img: PDFImage,
  box: Rect,
  rotation: Rotation,
  w: number,
  h: number,
  angleDeg = 0,
  opacity = 1,
): void {
  const center = displayToPdf(box.x + box.w / 2, box.y + box.h / 2, rotation, w, h);
  const phi = (((rotation - angleDeg) % 360) + 360) % 360;
  const rad = (phi * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  page.drawImage(img, {
    x: center.x - (box.w / 2) * cos + (box.h / 2) * sin,
    y: center.y - (box.w / 2) * sin - (box.h / 2) * cos,
    width: Math.max(1, box.w),
    height: Math.max(1, box.h),
    rotate: degrees(phi),
    opacity,
  });
}

export function svgPathOf(points: Point[], rotation: Rotation, w: number, h: number, closed: boolean): { path: string; x: number; y: number } {
  const pts = points.map((p) => displayToPdf(p.x, p.y, rotation, w, h));
  const x0 = Math.min(...pts.map((p) => p.x));
  const y0 = Math.max(...pts.map((p) => p.y));
  const body = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${(p.x - x0).toFixed(2)} ${(y0 - p.y).toFixed(2)}`)
    .join(" ");
  return { path: `${body}${closed ? " Z" : ""}`, x: x0, y: y0 };
}

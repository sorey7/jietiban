// 折线的顶点和云线的鳞片取自 objects/geometry.ts —— 和屏幕上用的是同一份点，
// 所以「屏幕上长什么样、纸上长什么样」是同一个形状。
import type { PDFPage } from "pdf-lib";
import { rgb } from "pdf-lib";
import { displayToPdf, type Rotation } from "../ink/coords";
import { arrowHeadGeo, cloudPoints, isArrowHeadStyle, lineEnds, shapePoints, type ArrowHeadStyle } from "../objects/geometry";
import type { ShapeObj } from "../objects/types";
import { useSettings } from "../store/settings";
import { withAlpha } from "./alpha";
import { hexToRgb } from "./color";
import { pdfRect, svgPathOf } from "./frames";

/** 圆角半径夹到「短边的一半」以内，和屏幕 objects/shape.ts 的 roundedPath 同一个夹法。 */
function clampRadius(radius: number, w: number, h: number): number {
  const r = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  return Math.min(r, Math.min(Math.abs(w), Math.abs(h)) / 2);
}

/**
 * 圆角矩形的 SVG 路径（S38）。坐标原点在左上角、y 向下 —— 和 frames.ts 的 svgPathOf 同一套，
 * 调用时给 { x: 左, y: 上 } 就落到正确位置。四个角用三次贝塞尔近似圆弧（k = 0.5523r），
 * 屏幕上 roundedPath 用的是二次贝塞尔，两者在 3~8 点这种小半径下差不到 0.2 点，肉眼看不出。
 */
function roundRectPath(w: number, h: number, radius: number): string {
  const r = clampRadius(radius, w, h);
  const k = r * 0.5522847498;
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  return [
    `M ${f(r)} 0`,
    `L ${f(w - r)} 0`,
    `C ${f(w - r + k)} 0 ${f(w)} ${f(r - k)} ${f(w)} ${f(r)}`,
    `L ${f(w)} ${f(h - r)}`,
    `C ${f(w)} ${f(h - r + k)} ${f(w - r + k)} ${f(h)} ${f(w - r)} ${f(h)}`,
    `L ${f(r)} ${f(h)}`,
    `C ${f(r - k)} ${f(h)} 0 ${f(h - r + k)} 0 ${f(h - r)}`,
    `L 0 ${f(r)}`,
    `C 0 ${f(r - k)} ${f(r - k)} 0 ${f(r)} 0`,
    "Z",
  ].join(" ");
}

export function drawShapePdf(page: PDFPage, obj: ShapeObj, rotation: Rotation, w: number, h: number): void {
  const stroke = hexToRgb(obj.stroke);
  const fill = obj.fill ? hexToRgb(obj.fill) : null;
  const alpha = Math.min(1, Math.max(0.05, obj.opacity ?? 1));
  // 填充透明度单独一档：描边可以实、填充可以半透明（铅笔盒里两个滑杆）。
  const fillAlpha = Math.min(1, Math.max(0.05, obj.fillOpacity ?? obj.opacity ?? 1));
  const bw = Math.max(0.4, obj.width);
  const box = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  const fillColor = fill ? rgb(fill.r, fill.g, fill.b) : undefined;
  const strokeColor = rgb(stroke.r, stroke.g, stroke.b);

  if (obj.shape === "rect" || obj.shape === "ellipse") {
    const r = pdfRect(box, rotation, w, h);
    // 圆角跟着对象走（S38）：0/缺省 = 方角，走原来的 drawRectangle，字节与老版本完全一样；
    // 只有显式设了圆角才换路径画。屏幕那边读的是同一个 obj.radius。
    const round = obj.shape === "rect" ? clampRadius(obj.radius ?? 0, r.width, r.height) : 0;
    const roundPath = round > 0 ? roundRectPath(r.width, r.height, round) : null;
    const at = { x: r.x, y: r.y + r.height };
    // 先按填充透明度铺底板，再按描边透明度画边框：两个透明度各算各的。
    if (fillColor)
      withAlpha(page, fillAlpha, () => {
        if (roundPath) page.drawSvgPath(roundPath, { ...at, color: fillColor });
        else if (obj.shape === "rect") page.drawRectangle({ ...r, color: fillColor });
        else
          page.drawEllipse({
            x: r.x + r.width / 2,
            y: r.y + r.height / 2,
            xScale: r.width / 2,
            yScale: r.height / 2,
            color: fillColor,
          });
      });
    withAlpha(page, alpha, () => {
      if (roundPath) page.drawSvgPath(roundPath, { ...at, borderColor: strokeColor, borderWidth: bw });
      else if (obj.shape === "rect") page.drawRectangle({ ...r, borderColor: strokeColor, borderWidth: bw });
      else
        page.drawEllipse({
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          xScale: r.width / 2,
          yScale: r.height / 2,
          borderColor: strokeColor,
          borderWidth: bw,
        });
    });
    return;
  }

  if (obj.shape === "polyline" || obj.shape === "cloud" || obj.shape === "polygon") {
    const pts = obj.shape === "cloud" ? cloudPoints(box) : shapePoints(obj);
    // 折线、多边形：顶点直线连；云线：沿外框的鳞片。
    // 闭合只认 obj.closed（折线）/ 天生闭合（多边形、云线）——不再拿「开了填充色」当闭合，
    // 否则一条开口折线在纸上会被 h 算子偷偷闭死，跟屏幕上对不上。
    const closed = obj.shape === "polygon" || obj.shape === "cloud" || obj.closed === true;
    const built = svgPathOf(pts, rotation, w, h, closed);
    const at = { x: built.x, y: built.y };
    if (fillColor) withAlpha(page, fillAlpha, () => page.drawSvgPath(built.path, { ...at, color: fillColor }));
    withAlpha(page, alpha, () =>
      page.drawSvgPath(built.path, { ...at, borderColor: strokeColor, borderWidth: bw }),
    );
    return;
  }

  // 线段和箭头：两个端点是画的时候真按下的两点，方向由它们决定（和屏幕上同一个 lineEnds）。
  const [p0, p1] = lineEnds(obj);
  const a = displayToPdf(p0.x, p0.y, rotation, w, h);
  withAlpha(page, alpha, () => {
    if (obj.shape !== "arrow") {
      const b = displayToPdf(p1.x, p1.y, rotation, w, h);
      page.drawLine({ start: a, end: b, thickness: bw, color: strokeColor });
      return;
    }
    // 箭头（插29）：和屏幕共用同一份 arrowHeadGeo + 同一份设置读数（不写死 v）。
    const raw = useSettings.getState().values.arrowHead;
    const style: ArrowHeadStyle = isArrowHeadStyle(raw) ? raw : "v";
    const geo = arrowHeadGeo(p0, p1, obj.width, style);
    const shaftEnd = displayToPdf(geo.shaftEnd.x, geo.shaftEnd.y, rotation, w, h);
    page.drawLine({ start: a, end: shaftEnd, thickness: bw, color: strokeColor });
    if (style === "solid") {
      // 实心三角：走 drawSvgPath 填实（PDF 图形状态默认 miter join）。
      const tri = svgPathOf([geo.tip, geo.barbs[0], geo.barbs[1]], rotation, w, h, true);
      page.drawSvgPath(tri.path, { x: tri.x, y: tri.y, color: strokeColor });
    } else {
      // 尖角 V / 细长 V：两翼一条折线，PDF 默认 miter join，外尖落在 T。
      const head = svgPathOf([geo.barbs[0], geo.vertex, geo.barbs[1]], rotation, w, h, false);
      page.drawSvgPath(head.path, { x: head.x, y: head.y, borderColor: strokeColor, borderWidth: bw });
    }
  });
}

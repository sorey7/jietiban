// 屏幕上的形状：矩形、椭圆、箭头、直线、折线、云线。
// 折线的顶点和云线的鳞片都取自 objects/geometry.ts，导出时用的是同一份点，
// 所以屏幕上是什么形状，纸上就是什么形状。
import { arrowHeadGeo, cloudPoints, isArrowHeadStyle, lineEnds, shapePoints, type ArrowHeadStyle } from "./geometry";
import type { Point, Rect, ShapeObj } from "./types";
import { useSettings } from "../store/settings";

/** 当前头部样式（读全局设置，白名单；缺失/读坏退回 v）。绘制时现读，改设置立刻生效。 */
function arrowHeadNow(): ArrowHeadStyle {
  const raw = useSettings.getState().values.arrowHead;
  return isArrowHeadStyle(raw) ? raw : "v";
}

function roundedPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const k = Math.min(radius, Math.min(Math.abs(r.w), Math.abs(r.h)) / 2);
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

function tracePolyline(ctx: CanvasRenderingContext2D, pts: Point[], close: boolean): void {
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (close) ctx.closePath();
}

/** 画一个形状。颜色已经由调用方按反色规则换好，这里只管几何。 */
export function drawShapeOnCanvas(
  ctx: CanvasRenderingContext2D,
  obj: ShapeObj,
  stroke: string,
  fill: string | null,
  alpha: number,
  fillAlpha = alpha,
): void {
  const box: Rect = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = Math.max(0.5, obj.width);
  ctx.strokeStyle = stroke;
  ctx.lineJoin = "round";
  if (fill) ctx.fillStyle = fill;

  // 填充单独一个透明度：先按填充透明度铺底，再把描边按描边透明度画一遍。
  const fillThenStroke = () => {
    if (fill) {
      ctx.globalAlpha = fillAlpha;
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    ctx.stroke();
  };

  switch (obj.shape) {
    case "rect":
      // 圆角半径跟着对象走（S38）：缺省/老文件 = 0 = 方角。以前这里写死 3 点，
      // 而导出用的是方角 —— 屏幕和纸上是两个形状，白块遮盖时四角各漏一个缺口。
      roundedPath(ctx, box, obj.radius ?? 0);
      fillThenStroke();
      break;
    case "ellipse":
      ctx.beginPath();
      ctx.ellipse(box.x + box.w / 2, box.y + box.h / 2, Math.abs(box.w) / 2, Math.abs(box.h) / 2, 0, 0, Math.PI * 2);
      fillThenStroke();
      break;
    case "polyline": {
      // 折线：顶点之间连直线。闭合与否只认 obj.closed（第 19 轮起，不再拿「有没有填充色」猜闭合）；
      // 开口折线一律只描边不填充，这样屏幕和纸上（exportShapes 同一个判据）是同一个形状。
      const pts = shapePoints(obj);
      const closed = obj.closed === true;
      tracePolyline(ctx, pts, closed);
      if (closed && fill) {
        ctx.globalAlpha = fillAlpha;
        ctx.fill();
        ctx.globalAlpha = alpha;
      }
      ctx.stroke();
      break;
    }
    case "polygon": {
      // 多边形：逐点单击定顶点，闭合以后可以填。
      tracePolyline(ctx, shapePoints(obj), true);
      fillThenStroke();
      break;
    }
    case "cloud": {
      const pts = cloudPoints(box);
      tracePolyline(ctx, pts, true);
      fillThenStroke();
      break;
    }
    case "line":
    case "arrow": {
      // 两个端点是画的时候真按下的两点，方向由它们决定（见 geometry.ts 的 lineEnds）。
      const [p0, p1] = lineEnds(obj);
      if (obj.shape === "line") {
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        break;
      }
      // 箭头（插29）：头部几何统一走 geometry.ts 的 arrowHeadGeo，三档由设置 arrowHead 决定。
      const style = arrowHeadNow();
      const geo = arrowHeadGeo(p0, p1, obj.width, style);
      // 杆：画到 geo.shaftEnd（v/slim = 折线顶点 V；solid = 三角形底边中心再伸 0.5w）。
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(geo.shaftEnd.x, geo.shaftEnd.y);
      ctx.stroke();
      if (style === "solid") {
        // 实心三角：用描边色整块填实（箭头一直只认描边色，不用 obj.fill）。
        ctx.beginPath();
        ctx.moveTo(geo.tip.x, geo.tip.y);
        ctx.lineTo(geo.barbs[0].x, geo.barbs[0].y);
        ctx.lineTo(geo.barbs[1].x, geo.barbs[1].y);
        ctx.closePath();
        ctx.fillStyle = stroke;
        ctx.fill();
      } else {
        // 尖角 V / 细长 V：两翼连成一条折线做 miter 斜接，外尖正好落在 T；只给头部临时设 join，不动全局。
        const prevJoin = ctx.lineJoin;
        const prevLimit = ctx.miterLimit;
        ctx.lineJoin = "miter";
        ctx.miterLimit = 10;
        ctx.beginPath();
        ctx.moveTo(geo.barbs[0].x, geo.barbs[0].y);
        ctx.lineTo(geo.vertex.x, geo.vertex.y);
        ctx.lineTo(geo.barbs[1].x, geo.barbs[1].y);
        ctx.stroke();
        ctx.lineJoin = prevJoin;
        ctx.miterLimit = prevLimit;
      }
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

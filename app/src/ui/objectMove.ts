// 拖手柄时算对象的新位置／新大小。全部在页面坐标里算，缩放只影响显示。
// 从 ObjectLayer.tsx 拆出来，一是那个文件太长，二是这段是纯计算、好单独验。
import { calloutBox, type PageObject, type Rect } from "../objects/types";

export type HandleName = "nw" | "ne" | "sw" | "se" | "a" | "b" | `p${number}`;

export function movedObject(
  obj: PageObject,
  handle: HandleName | "move",
  x: number,
  y: number,
  start: { x: number; y: number },
): PageObject {
  if (obj.kind === "callout") {
    if (handle === "a") return { ...obj, a: { x, y } };
    if (handle === "b") return { ...obj, b: { x, y } };
    // 整体移动：按「按下那一刻的中心 → 现在光标」的位移，两端一起挪。
    const box = calloutBox(obj);
    const dx = x - (box.x + box.w / 2);
    const dy = y - (box.y + box.h / 2);
    return { ...obj, a: { x: obj.a.x + dx, y: obj.a.y + dy }, b: { x: obj.b.x + dx, y: obj.b.y + dy } };
  }
  if (obj.kind === "mark") return obj;
  const base: Rect = { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  // 曲线／多边形的锚点：只挪那一个顶点，其余不动。
  if (handle.startsWith("p") && obj.kind === "shape") {
    const index = Number(handle.slice(1));
    const points = (obj.points ?? []).map((p) => ({ ...p }));
    if (!Number.isFinite(index) || !points[index]) return obj;
    points[index] = {
      x: Math.min(1, Math.max(0, (x - base.x) / Math.max(1, base.w))),
      y: Math.min(1, Math.max(0, (y - base.y) / Math.max(1, base.h))),
    };
    return { ...obj, points };
  }
  if (handle === "move") {
    // 整体移动必须用「位移」，不能把光标的绝对坐标当左上角——否则左上角会跳到笔尖上。
    const dx = x - start.x;
    const dy = y - start.y;
    return { ...obj, x: base.x + dx, y: base.y + dy };
  }
  const right = base.x + base.w;
  const bottom = base.y + base.h;
  const next = { ...base };
  if (handle === "nw") {
    next.x = Math.min(x, right - 12);
    next.y = Math.min(y, bottom - 12);
    next.w = right - next.x;
    next.h = bottom - next.y;
  } else if (handle === "ne") {
    next.y = Math.min(y, bottom - 12);
    next.w = Math.max(12, x - base.x);
    next.h = bottom - next.y;
  } else if (handle === "sw") {
    next.x = Math.min(x, right - 12);
    next.h = Math.max(12, y - base.y);
    next.w = right - next.x;
  } else {
    next.w = Math.max(12, x - base.x);
    next.h = Math.max(12, y - base.y);
  }
  if (obj.kind === "image") {
    // 图片按比例缩放，不会拉变形：以宽为准算高。
    next.h = Math.max(12, next.w * (base.h / Math.max(1, base.w)));
  }
  if (obj.kind === "stamp") {
    // 图章也按比例缩放：√ 拉成一条横杠、日期框压扁都不像话。
    next.h = Math.max(12, next.w * (base.h / Math.max(1, base.w)));
  }
  return { ...obj, ...next };
}

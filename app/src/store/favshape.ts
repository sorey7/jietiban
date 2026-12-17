// 收藏夹里一条记录长什么样，以及「把纸上的标注装进收藏夹」「把收藏夹里那条摆回纸上」。
// 存的是样式 + 内容 + 原本的尺寸（外框），坐标一律按外框归一化，
// 换一份文档、换一种纸，摆上去都不会变形。
import type { PageObject, Point, Rect, StampKind } from "../objects/types";
import { boundsOf, STAMP_COLOR, STAMP_KINDS } from "../objects/types";
import { stampLabel } from "../objects/stamp";
import type { InkPoint, Stroke, StrokeLineStyle, StrokeTool } from "../ink/types";
import { lineOf } from "../ink/linestyle";
import { makeId } from "../ink/geometry";

export type FavKind = "stroke" | PageObject["kind"];

/**
 * 收藏夹里的一笔手写（S28-实现1）。点和之前一样按「这一片的外框」归一化，
 * 但样式是**每一笔各自一份** —— 一片里可以同时有钢笔实线和虚线标记，混着存的必须混着还回来。
 */
export interface FavStroke {
  tool: StrokeTool;
  color: string;
  width: number;
  opacity: number;
  /** S29 的线型。老记录没有这一项，读的时候按实线（`lineOf` 兜底）。 */
  line?: StrokeLineStyle;
  points: { x: number; y: number; p: number }[];
}

export interface FavItem {
  id: string;
  /** 分组名，空字符串当「未分组」。 */
  group: string;
  name: string;
  kind: FavKind;
  /** 收藏的时间（毫秒）。 */
  at: number;
  /** 颜色、粗细、透明度、字号、字体、填充……按类型不同。 */
  style: Record<string, string | number | boolean | null>;
  /** 文本内容、归一化的点位、图片的原始字节（base64）。 */
  content: Record<string, unknown>;
  /** 原本的外框尺寸（点），摆回纸上时按这个大小放。 */
  box: { w: number; h: number };
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numOf(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clip(text: string, max = 12): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (!one) return "空";
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

/** 一条标注（页上的对象）→ 收藏夹记录。图片要把原始字节一起带上，由调用方给 base64。 */
export function favoriteFromObject(obj: PageObject, group: string, imageData?: string): FavItem {
  const box = boundsOf(obj);
  const base = {
    id: makeId(),
    group,
    at: Date.now(),
    box: { w: Math.max(1, box.w), h: Math.max(1, box.h) },
  };
  switch (obj.kind) {
    case "text":
      return {
        ...base,
        kind: "text",
        name: `文本框：${clip(obj.text)}`,
        style: { size: obj.size, color: obj.color, font: obj.font ?? "hei", opacity: obj.opacity ?? 1 },
        content: { text: obj.text },
      };
    case "note":
      return {
        ...base,
        kind: "note",
        name: `便签：${clip(obj.text)}`,
        style: { color: obj.color, opacity: obj.opacity ?? 1 },
        content: { text: obj.text },
      };
    case "shape":
      return {
        ...base,
        kind: "shape",
        name: `形状：${shapeName(obj.shape)}`,
        style: {
          shape: obj.shape,
          stroke: obj.stroke,
          fill: obj.fill,
          width: obj.width,
          opacity: obj.opacity ?? 1,
          fillOpacity: obj.fillOpacity ?? obj.opacity ?? 1,
        },
        content: { points: (obj.points ?? []).map((p) => ({ x: p.x, y: p.y })) },
      };
    case "image":
      return {
        ...base,
        kind: "image",
        name: `图片：${obj.file.split("/").pop() ?? "图片"}`,
        style: { rotation: obj.rotation ?? 0, opacity: obj.opacity ?? 1, mime: obj.mime },
        content: { file: obj.file, data: imageData ?? "" },
      };
    case "callout":
      return {
        ...base,
        kind: "callout",
        name: `引线：${clip(obj.text)}`,
        style: { size: obj.size, color: obj.color, w: obj.w },
        content: {
          text: obj.text,
          a: { x: (obj.a.x - box.x) / Math.max(1, box.w), y: (obj.a.y - box.y) / Math.max(1, box.h) },
          b: { x: (obj.b.x - box.x) / Math.max(1, box.w), y: (obj.b.y - box.y) / Math.max(1, box.h) },
        },
      };
    case "stamp":
      return {
        ...base,
        kind: "stamp",
        name: `图章：${stampLabel(obj.stamp)}`,
        style: { stamp: obj.stamp, color: obj.color, opacity: obj.opacity ?? 1 },
        content: { text: obj.text ?? "" },
      };
    case "mark":
      return {
        ...base,
        kind: "mark",
        name: obj.style === "underline" ? "文字下划线" : "文字高亮",
        style: { style: obj.style, color: obj.color },
        content: {
          rects: obj.rects.map((r) => ({
            x: (r.x - box.x) / Math.max(1, box.w),
            y: (r.y - box.y) / Math.max(1, box.h),
            w: r.w / Math.max(1, box.w),
            h: r.h / Math.max(1, box.h),
          })),
        },
      };
    default:
      return { ...base, kind: "text", name: "文本框：空", style: {}, content: { text: "" } };
  }
}

function shapeName(shape: string): string {
  const names: Record<string, string> = {
    rect: "矩形",
    ellipse: "椭圆",
    arrow: "箭头",
    line: "直线",
    polyline: "折线",
    cloud: "云线",
    polygon: "多边形",
  };
  return names[shape] ?? shape;
}

/** 一笔笔迹 → 收藏夹记录（点按外框归一化，画回来时按原大小）。 */
export function favoriteFromStroke(stroke: Stroke, group: string): FavItem {
  return favoriteFromStrokes([stroke], group);
}

/**
 * 一片手写（套索圈中的那几笔）→ 一条收藏记录（S28-实现1）。
 *
 * 记录形态：`content.strokes` 是**一笔一项**的数组，每项自带 `line/tool/color/width/opacity`；
 * 老记录只有 `content.points`（一笔、样式在 `item.style` 里），读的时候继续走老路，
 * 不写迁移脚本、也不改老记录的字节。
 *
 * 外框记**真实**的并集（纯水平/纯垂直的线某一维就是 0），不再用 `Math.max(1, …)` 撑成 1 点：
 * 撑过之后放回去的等比关系是假的（一条 200 点长的横线会被当成 1 点高的框）。
 * 归一化的分母单独用 1e-6 兜底，避免除零，外框本身不撒谎。
 */
export function favoriteFromStrokes(list: Stroke[], group: string): FavItem {
  const live = list.filter((one) => one && one.points.length > 0);
  const first = live[0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const one of live) {
    for (const p of one.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const w = Number.isFinite(minX) ? Math.max(0, maxX - minX) : 0;
  const h = Number.isFinite(minY) ? Math.max(0, maxY - minY) : 0;
  const nw = Math.max(1e-6, w);
  const nh = Math.max(1e-6, h);
  const total = live.reduce((sum, one) => sum + one.points.length, 0);
  const strokes: FavStroke[] = live.map((one) => ({
    tool: one.tool,
    color: one.color,
    width: one.width,
    opacity: one.opacity ?? 1,
    line: lineOf(one.line),
    points: one.points.map((p) => ({ x: (p.x - minX) / nw, y: (p.y - minY) / nh, p: p.p })),
  }));
  return {
    id: makeId(),
    group,
    at: Date.now(),
    kind: "stroke",
    name: live.length === 1 ? `手写：${total} 个点` : `手写：${live.length} 笔（${total} 点）`,
    // 顶层样式留着是给「还没有 strokes 字段」的读者兜底用的，和第一笔一致。
    style: first ? { tool: first.tool, color: first.color, width: first.width, opacity: first.opacity ?? 1 } : {},
    content: { strokes },
    box: { w, h },
  };
}

/** 收藏夹里那条摆到纸上：target 是摆好以后的外框（页面坐标）。 */
export function objectFromFavorite(item: FavItem, target: Rect): PageObject | null {
  const style = item.style;
  const brandNew = makeId();
  switch (item.kind) {
    case "text":
      return {
        kind: "text",
        id: brandNew,
        ...target,
        text: textOf(item.content.text),
        size: numOf(style.size, 14),
        color: textOf(style.color) || "#111827",
        font: (style.font === "song" || style.font === "kai" ? style.font : "hei") as "hei",
        opacity: numOf(style.opacity, 1),
      };
    case "note":
      return {
        kind: "note",
        id: brandNew,
        ...target,
        text: textOf(item.content.text),
        color: textOf(style.color) || "#ffe9a3",
        opacity: numOf(style.opacity, 1),
      };
    case "shape":
      return {
        kind: "shape",
        id: brandNew,
        ...target,
        shape: (textOf(style.shape) || "rect") as "rect",
        stroke: textOf(style.stroke) || "#111827",
        fill: typeof style.fill === "string" ? style.fill : null,
        width: numOf(style.width, 2),
        opacity: numOf(style.opacity, 1),
        fillOpacity: numOf(style.fillOpacity, 1),
        points: Array.isArray(item.content.points) ? (item.content.points as Point[]).map((p) => ({ ...p })) : undefined,
      };
    case "image":
      return {
        kind: "image",
        id: brandNew,
        ...target,
        file: textOf(item.content.file),
        mime: textOf(style.mime) || "image/png",
        rotation: numOf(style.rotation, 0),
        opacity: numOf(style.opacity, 1),
      };
    case "callout": {
      const a = (item.content.a ?? { x: 0, y: 0 }) as Point;
      const b = (item.content.b ?? { x: 1, y: 1 }) as Point;
      return {
        kind: "callout",
        id: brandNew,
        a: { x: target.x + a.x * target.w, y: target.y + a.y * target.h },
        b: { x: target.x + b.x * target.w, y: target.y + b.y * target.h },
        text: textOf(item.content.text),
        size: numOf(style.size, 11),
        color: textOf(style.color) || "#111827",
        w: numOf(style.w, 150),
      };
    }
    case "stamp": {
      const stamp = textOf(style.stamp) || "check";
      return {
        kind: "stamp",
        id: brandNew,
        x: target.x,
        y: target.y,
        w: target.w,
        h: target.h,
        stamp: STAMP_KINDS.includes(stamp as StampKind) ? (stamp as StampKind) : "check",
        color: textOf(style.color) || STAMP_COLOR,
        text: textOf(item.content.text) || undefined,
        opacity: numOf(style.opacity, 1),
      };
    }
    case "mark": {
      const raw = Array.isArray(item.content.rects) ? item.content.rects : [];
      const rects = raw.map((one) => {
        const r = one as Rect;
        return { x: target.x + r.x * target.w, y: target.y + r.y * target.h, w: r.w * target.w, h: r.h * target.h };
      });
      if (rects.length === 0) return null;
      return {
        kind: "mark",
        id: brandNew,
        style: style.style === "underline" ? "underline" : "highlight",
        color: textOf(style.color) || "#ffe24d",
        rects,
      };
    }
    default:
      return null;
  }
}

/** 一条归一化点串按目标框铺到纸上，做成一支笔（老形态 / 新形态共用这一段）。 */
function strokeOf(
  style: { tool?: unknown; color?: unknown; width?: unknown; opacity?: unknown; line?: unknown },
  raw: unknown,
  target: Rect,
): Stroke | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const points: InkPoint[] = raw.map((one) => {
    const p = one as InkPoint;
    return { x: target.x + numOf(p.x, 0) * target.w, y: target.y + numOf(p.y, 0) * target.h, p: numOf(p.p, 1) };
  });
  const line = lineOf(style.line);
  return {
    id: makeId(),
    tool: (textOf(style.tool) || "pen") as Stroke["tool"],
    color: textOf(style.color) || "#111827",
    width: numOf(style.width, 2.2),
    opacity: numOf(style.opacity, 1),
    // 实线照老规矩不写这个字段（`笔迹.json` 里绝大多数笔都是实线，少一个键省体积）。
    ...(line === "solid" ? {} : { line }),
    points,
  };
}

/**
 * 收藏夹里那一条摆到纸上：按原大小，落在 target 里。**一片几笔就还几笔**（S28-实现1）。
 *
 * 兼容两种记录形态：
 *   · 新（本班起）：`content.strokes` —— 每笔自带 `line/tool/color/width/opacity`；
 *   · 老（S28 之前）：`content.points` —— 只有一笔，样式在 `item.style` 里。
 * 读到老形态就按「一笔」处理，不写迁移脚本。
 */
export function strokesFromFavorite(item: FavItem, target: Rect): Stroke[] {
  const many = Array.isArray(item.content.strokes) ? (item.content.strokes as FavStroke[]) : null;
  if (many && many.length > 0) {
    const out: Stroke[] = [];
    for (const one of many) {
      const made = strokeOf(one, one.points, target);
      if (made) out.push(made);
    }
    return out;
  }
  const old = strokeOf(item.style, item.content.points, target);
  return old ? [old] : [];
}

/** 只要一笔的地方（老调用点）用这个：就是上面那条的第一笔。 */
export function strokeFromFavorite(item: FavItem, target: Rect): Stroke | null {
  return strokesFromFavorite(item, target)[0] ?? null;
}

/**
 * 一页手写按「外框挨着」聚成小组（S28-实现1 的 F5）：
 * 收藏夹不再只列最后 6 笔，而是把这一页全部手写按位置聚成小组，点一组存一组。
 * gap = 两笔外框之间允许多大空隙还算同一组（点）。一行板书里的字挨得近，会自然并成一组。
 */
export function groupStrokes(list: Stroke[], gap = 10): Stroke[][] {
  const groups: { x0: number; y0: number; x1: number; y1: number; items: Stroke[] }[] = [];
  for (const one of list) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of one.points) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    if (!Number.isFinite(x0)) continue;
    const hit = groups.find((g) => x0 <= g.x1 + gap && x1 >= g.x0 - gap && y0 <= g.y1 + gap && y1 >= g.y0 - gap);
    if (hit) {
      hit.x0 = Math.min(hit.x0, x0);
      hit.y0 = Math.min(hit.y0, y0);
      hit.x1 = Math.max(hit.x1, x1);
      hit.y1 = Math.max(hit.y1, y1);
      hit.items.push(one);
    } else {
      groups.push({ x0, y0, x1, y1, items: [one] });
    }
  }
  return groups.map((g) => g.items);
}

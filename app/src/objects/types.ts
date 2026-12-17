// 批注对象的数据形状：文本框、便签、引线、形状、图片、文字高亮。
// 和笔迹一样只用页面坐标（单位点，原点在页面左上角、y 向下），
// 所以缩放、落笔、导出三处继续共用 ink/coords.ts，这里不另写一套换算。
import { imageFrame } from "./geometry";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}/** 形状种类。折线、曲线、多边形的顶点都存在 points 里；云线是沿外框一圈的鳞片。 */
export type ShapeKind = "rect" | "ellipse" | "arrow" | "line" | "polyline" | "cloud" | "polygon";
export type MarkStyle = "highlight" | "underline";
/** 可选的三种中文字体：黑体、宋体、楷体。 */
export type FontFamily = "hei" | "song" | "kai"; export type TextAlign = "left" | "center" | "right";

export interface TextObj extends Rect {
  kind: "text"; id: string; text: string; size: number; color: string;
  /** 字体：黑体 / 宋体 / 楷体，缺省当黑体。 */
  font?: FontFamily;
  /** 0.2~1 的不透明度，缺省 1。align 每行靠哪边，bg 底色（null 无），border 边框色（null 无）。 */
  opacity?: number; at?: number; align?: TextAlign; bg?: "white" | "cream" | null; border?: string | null;
}

export interface NoteObj extends Rect {
  kind: "note";
  id: string;
  text: string;
  color: string;
  /** 折成窄条时只画一行；点一下展开。 */
  collapsed?: boolean;
  opacity?: number; at?: number;
}

export interface ShapeObj extends Rect {
  kind: "shape";
  id: string;
  shape: ShapeKind;
  stroke: string;
  fill: string | null;
  width: number;
  /** 填充和描边一起用的不透明度，缺省 1。 */
  opacity?: number;
  /** 填充单独的不透明度（铅笔盒里「填充透明度」），缺省跟 opacity 一样。 */
  fillOpacity?: number;
  /** 折线、多边形的顶点，按外框的 0~1 相对坐标存，挪位置、改大小都不用重算。 */
  points?: Point[];
  /**
   * 矩形的圆角半径（页面点）。缺省/老文件 = 0 = 方角（S38）。
   * 白块遮盖 PDF 内容时，圆角会在四个角各漏一个缺口 —— 所以默认方角。
   * 屏幕（objects/shape.ts）和导出（pdf/exportShapes.ts）读的是同一个字段。
   */
  radius?: number;
  /**
   * 压制过（S36）：这个白块已经并进「纸」里了 —— 画在 PDF 内容之上、所有笔迹和批注之下，
   * 选不中、拖不动、改不了（老文件没有这个字段 = 普通批注，不许报错）。
   * 屏幕（objects/render.ts）与导出（pdf/exportObjects.ts）读的是同一个字段。
   */
  baked?: boolean;
  /** 只有折线用：true = 首尾相接的闭合折线（导出时带闭合算子 h），缺省/老文件当 false。 */
  closed?: boolean;
  at?: number;
}

export interface ImageObj extends Rect {
  kind: "image";
  id: string;
  /** 相对文档目录的路径，例如 `图片/abc.png`。原分辨率留在盘上，不压缩。 */
  file: string;
  mime: string;
  /** 顺时针角度，缺省 0；90/180/270 或任意角度都行。 */
  rotation?: number;
  opacity?: number; at?: number;
}

/** 引线：a 到 b 一条线，线下端挂一段文字。两端都能拖。 */
export interface CalloutObj {
  kind: "callout";
  id: string;
  a: Point;
  b: Point;
  text: string;
  size: number;
  color: string;
  /** 文字块的宽度，高度按字数和字号算出来。 */
  w: number; at?: number;
}

/** 文字高亮／划线：贴着 PDF 页面上的字，rects 是每一行的矩形。 */
export interface MarkObj {
  kind: "mark";
  id: string;
  style: MarkStyle;
  color: string;
  rects: Rect[]; at?: number;
}

/**
 * 教学图章：√ × ★ 优 良 日期 签名位。
 * 图形全按外框的相对坐标算（见 objects/stamp.ts），所以缩放到多大都不会糊，
 * 也不会像图片那样存一份位图进文档。
 */
export type StampKind = "check" | "cross" | "star" | "excellent" | "good" | "date" | "sign";

export interface StampObj extends Rect {
  kind: "stamp";
  id: string;
  stamp: StampKind;
  color: string;
  /** 日期图章那串字（YYYY.MM.DD）；缺省按当天算。签名位不用。 */
  text?: string;
  opacity?: number; at?: number;
}

export type PageObject = TextObj | NoteObj | ShapeObj | ImageObj | CalloutObj | MarkObj | StampObj;

/** 一页上的全部对象，按下标存页（和笔迹同一套下标）。 */
export type ObjBook = Record<number, PageObject[]>;

export type ObjKind = PageObject["kind"];

/** 便签的几张纸色。 */
export const NOTE_COLORS = ["#ffe9a3", "#c8f0d0", "#cfe3ff", "#ffd3e2", "#e6e0ff"];
/** 文字框和引线可选的字号（点）。 */
export const TEXT_SIZES = [9, 11, 14, 18, 24];
/** 形状和引线的可选颜色。 */
export const OBJ_COLORS = ["#111827", "#d92b2b", "#2563eb", "#16a34a", "#f97316", "#7c3aed"];
/** 高亮和划线的颜色。 */
export const MARK_COLORS = ["#ffe24d", "#8ef0a8", "#9bd6ff", "#ffb3d9"];
/** 透明度五档，文本框、便签、形状、图片共用。 */
export const OPACITY_STEPS = [0.2, 0.4, 0.6, 0.8, 1];
/** 便签折起来以后那条窄条的高度（点）。 */
export const NOTE_HEAD = 26;

/** 图章的种类（存进 标注.json 的就是这几个字符串）。 */
export const STAMP_KINDS: StampKind[] = ["check", "cross", "star", "excellent", "good", "date", "sign"];
/** 图章的默认颜色：批改就用这一抹红。 */
export const STAMP_COLOR = "#d92b2b";

/** 便签实际画出来的框：折起来只有一条窄条，展开是整张。 */
export function noteBox(obj: NoteObj): Rect {
  if (!obj.collapsed) return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
  return { x: obj.x, y: obj.y, w: obj.w, h: Math.min(obj.h, NOTE_HEAD) };
}

export function isTextual(obj: PageObject): obj is TextObj | NoteObj | CalloutObj {
  return obj.kind === "text" || obj.kind === "note" || obj.kind === "callout";
}

/**
 * 这个对象是不是「压制过」的白块（S36）。
 * 压制过的当纸用：不许选中、不许拖动、不许改，屏幕上和纸上都压在 PDF 内容上面。
 */
export function isBaked(obj: PageObject): boolean {
  return obj.kind === "shape" && obj.baked === true;
}

/** 引线文字块的矩形：挂在 b 点右上方，宽度固定，高度按行数算。 */
export function calloutBox(obj: CalloutObj): Rect {
  const lines = countLines(obj.text);
  const lineHeight = obj.size * 1.35;
  return {
    x: obj.b.x + 6,
    y: obj.b.y - 6 - lines * lineHeight,
    w: obj.w,
    h: Math.max(lineHeight, lines * lineHeight),
  };
}

function countLines(text: string): number {
  const rows = text.split("\n");
  let n = 0;
  for (const row of rows) n += Math.max(1, Math.ceil(row.length / 12));
  return n;
}

/** 任何对象的外框，选中框、命中判断、导出都要用。 */
export function boundsOf(obj: PageObject): Rect {
  if (obj.kind === "mark") {
    if (obj.rects.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const r of obj.rects) {
      x0 = Math.min(x0, r.x);
      y0 = Math.min(y0, r.y);
      x1 = Math.max(x1, r.x + r.w);
      y1 = Math.max(y1, r.y + r.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (obj.kind === "callout") {
    const box = calloutBox(obj);
    const x0 = Math.min(obj.a.x, obj.b.x, box.x);
    const y0 = Math.min(obj.a.y, obj.b.y, box.y);
    const x1 = Math.max(obj.a.x, obj.b.x, box.x + box.w);
    const y1 = Math.max(obj.a.y, obj.b.y, box.y + box.h);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (obj.kind === "note") return noteBox(obj);
  // 图片转过角度以后，选中框要跟着变成转完的外框。
  if (obj.kind === "image" && obj.rotation) return imageFrame(obj);
  return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function rectOf(raw: Record<string, unknown>): Rect {
  return { x: num(raw.x, 0), y: num(raw.y, 0), w: num(raw.w, 1), h: num(raw.h, 1) };
}

/** 透明度只认 0.05~1 之间的数，别的当没写。 */
function alphaOf(raw: unknown): number | undefined {
  const v = num(raw as number, NaN);
  if (!Number.isFinite(v)) return undefined;
  return Math.min(1, Math.max(0.05, v));
}

function fontOf(raw: unknown): FontFamily | undefined {
  return raw === "song" || raw === "kai" || raw === "hei" ? raw : undefined;
}

/** 老文档里的 curve 当成折线读；不认识的形状退回矩形（不让一个坏字段把整页拖垮）。 */
function shapeKindOf(raw: unknown): ShapeKind {
  const s = String(raw);
  if (s === "curve") return "polyline";
  return SHAPE_KINDS.includes(s as ShapeKind) ? (s as ShapeKind) : "rect";
}

const SHAPE_KINDS: ShapeKind[] = ["rect", "ellipse", "arrow", "line", "polyline", "cloud", "polygon"];

/**
 * 从盘上读回来的东西一律这样过一遍：形状不对的丢掉，不让一个坏字段把整页拖垮。
 * 存进 标注.json 的对象都带 kind 和 id，缺一个就不认。
 */
export function parseObjects(raw: unknown): ObjBook {
  const out: ObjBook = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const page = Number(key);
    if (!Number.isFinite(page) || !Array.isArray(value)) continue;
    const list: PageObject[] = [];
    for (const item of value) {
      const obj = parseOne(item);
      if (obj) list.push(obj);
    }
    if (list.length > 0) out[page] = list;
  }
  return out;
}

function parseOne(item: unknown): PageObject | null {
  if (!item || typeof item !== "object") return null;
  const raw = item as Record<string, unknown>;
  const id = str(raw.id, "");
  if (!id) return null;
  const box = rectOf(raw);
  switch (raw.kind) {
    case "text":
      return {
        kind: "text",
        id,
        ...box,
        text: str(raw.text, ""),
        size: num(raw.size, 14),
        color: str(raw.color, "#111827"),
        font: fontOf(raw.font),
        opacity: alphaOf(raw.opacity),
        align: raw.align === "center" || raw.align === "right" ? raw.align : "left", bg: raw.bg === "white" || raw.bg === "cream" ? raw.bg : null, border: typeof raw.border === "string" ? raw.border : null,
      };
    case "note":
      return {
        kind: "note",
        id,
        ...box,
        text: str(raw.text, ""),
        color: str(raw.color, NOTE_COLORS[0]),
        collapsed: raw.collapsed === true,
        opacity: alphaOf(raw.opacity),
      };
    case "shape":
      return {
        kind: "shape",
        id,
        ...box,
        // 老文档里存过 curve：曲线工具已删，读到按折线画（顶点照画），既不丢对象也不崩。
        shape: (shapeKindOf(raw.shape)),
        stroke: str(raw.stroke, "#111827"),
        fill: typeof raw.fill === "string" ? raw.fill : null,
        width: num(raw.width, 2),
        opacity: alphaOf(raw.opacity),
        fillOpacity: alphaOf(raw.fillOpacity),
        // 压制过（S36）：老文件没有这个字段 ⇒ undefined ⇒ 普通批注，行为一个字都不变。
        baked: raw.baked === true ? true : undefined,
        closed: raw.closed === true,
        points: Array.isArray(raw.points)
          ? raw.points
              .map((p) => ({ x: num((p as Record<string, unknown>)?.x, 0), y: num((p as Record<string, unknown>)?.y, 0) }))
              .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
          : undefined,
      };
    case "image":
      return {
        kind: "image",
        id,
        ...box,
        file: str(raw.file, ""),
        mime: str(raw.mime, "image/png"),
        rotation: num(raw.rotation, 0) % 360,
        opacity: alphaOf(raw.opacity),
      };
    case "callout": {
      const a = (raw.a ?? {}) as Record<string, unknown>;
      const b = (raw.b ?? {}) as Record<string, unknown>;
      return {
        kind: "callout",
        id,
        a: { x: num(a.x, 0), y: num(a.y, 0) },
        b: { x: num(b.x, 0), y: num(b.y, 0) },
        text: str(raw.text, ""),
        size: num(raw.size, 11),
        color: str(raw.color, "#111827"),
        w: num(raw.w, 150),
      };
    }
    case "mark": {
      const rects = Array.isArray(raw.rects) ? raw.rects.map((r) => rectOf((r ?? {}) as Record<string, unknown>)) : [];
      if (rects.length === 0) return null;
      return {
        kind: "mark",
        id,
        style: raw.style === "underline" ? "underline" : "highlight",
        color: str(raw.color, MARK_COLORS[0]),
        rects,
      };
    }
    case "stamp":
      return {
        kind: "stamp",
        id,
        ...box,
        // 不认识的图章名退回「√」，不让一个坏字段把整页拖垮。
        stamp: STAMP_KINDS.includes(raw.stamp as StampKind) ? (raw.stamp as StampKind) : "check",
        color: str(raw.color, STAMP_COLOR),
        text: typeof raw.text === "string" ? raw.text : undefined,
        opacity: alphaOf(raw.opacity),
      };
    default:
      return null;
  }
}

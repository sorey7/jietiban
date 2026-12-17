// 批注清单：把笔迹和批注对象整理成「页码 / 类型 / 内容摘要 / 时间」四列。
// 数据全来自文档本身；没有时间的（第十三轮之前存下来的老数据）写「—」，不猜。
import type { InkBook, Stroke } from "../ink/types";
import { stampLabel } from "../objects/stamp";
import type { ObjBook, PageObject } from "../objects/types";

/** 清单里的一行。 */
export interface MinuteRow {
  /** 第几页（1 开始，按屏幕上的页序）。 */
  page: number;
  kind: string;
  summary: string;
  /** 落盘时间（毫秒）；老数据没有，就是 null。 */
  at: number | null;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** 2026-11-11 23:59；没有时间就一个破折号。 */
export function formatAt(at: number | null): string {
  if (!at) return "—";
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const SHAPE_NAMES: Record<string, string> = {
  rect: "矩形",
  ellipse: "椭圆",
  arrow: "箭头",
  line: "直线",
  polyline: "折线",
  cloud: "云线",
  polygon: "多边形",
};

/** 一笔手写属于哪种笔（客户端要求按笔型分开）。 */
export function strokeKind(stroke: Stroke): string {
  if (stroke.tool === "highlighter") return "手写（荧光笔）";
  if (stroke.tip === "calligraphy") return "手写（书法笔）";
  return "手写（钢笔）";
}

export function objectKind(obj: PageObject): string {
  switch (obj.kind) {
    case "text":
      return "文本框";
    case "note":
      return "便签";
    case "callout":
      return "引线标注";
    case "shape":
      return `形状（${SHAPE_NAMES[obj.shape] ?? obj.shape}）`;
    case "image":
      return "图片";
    case "mark":
      return obj.style === "highlight" ? "文字高亮" : "文字下划线";
    case "stamp":
      return `图章（${stampLabel(obj.stamp)}）`;
    default:
      return "批注";
  }
}

/** 正文前 30 个字，换行和连续空格压成一个空格。 */
function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 30 ? `${flat.slice(0, 30)}…` : flat || "（空）";
}

function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function objectSummary(obj: PageObject): string {
  switch (obj.kind) {
    case "text":
    case "note":
    case "callout":
      return excerpt(obj.text);
    case "image":
      return fileName(obj.file);
    case "shape":
      return `${SHAPE_NAMES[obj.shape] ?? obj.shape} ${Math.round(obj.w)}×${Math.round(obj.h)} 点`;
    case "mark":
      return `${obj.rects.length} 行`;
    case "stamp":
      return `${stampLabel(obj.stamp)}${obj.text ? ` ${obj.text}` : ""} ${Math.round(obj.w)}×${Math.round(obj.h)} 点`;
    default:
      return "";
  }
}

/**
 * 收集清单：按页序升序；页内按落笔先后（有时间的按时间，没时间的按存的顺序）。
 * order 是屏幕上的页序（第几张 = 原件第几页），第几页一律按屏幕上的说法算。
 */
export function collectMinutes(
  ink: InkBook,
  objects: ObjBook,
  order: number[],
): MinuteRow[] {
  const rows: MinuteRow[] = [];
  order.forEach((key, index) => {
    const page = index + 1;
    const strokes = ink[key] ?? [];
    const objs = objects[key] ?? [];
    const pageRows: { row: MinuteRow; seq: number }[] = [];
    strokes.forEach((stroke, i) => {
      pageRows.push({
        row: {
          page,
          kind: strokeKind(stroke),
          summary: `手写 ${stroke.points.length} 个点`,
          at: stroke.at ?? null,
        },
        seq: i,
      });
    });
    objs.forEach((obj, i) => {
      // 压制过的白块（S36）已经不是「批注」了，它是纸的一部分，清单里不该再有它。
      if (obj.kind === "shape" && obj.baked === true) return;
      pageRows.push({
        row: { page, kind: objectKind(obj), summary: objectSummary(obj), at: obj.at ?? null },
        seq: strokes.length + i,
      });
    });
    pageRows.sort((a, b) => {
      if (a.row.at && b.row.at) return a.row.at - b.row.at || a.seq - b.seq;
      return a.seq - b.seq;
    });
    for (const one of pageRows) rows.push(one.row);
  });
  return rows;
}

/** 人能读的那份。 */
export function minutesToText(rows: MinuteRow[], title: string, when: number): string {
  const head = [
    "解题板 · 批注清单",
    `文档：${title}`,
    `导出时间：${formatAt(when)}`,
    `共 ${rows.length} 条`,
    "",
  ];
  const lines: string[] = [];
  let page = 0;
  let n = 0;
  for (const row of rows) {
    if (row.page !== page) {
      page = row.page;
      if (lines.length > 0) lines.push("");
      lines.push(`第 ${page} 页`);
    }
    n++;
    lines.push(`  ${n}. ${row.kind}  ${row.summary}  ${formatAt(row.at)}`);
  }
  if (rows.length === 0) lines.push("（这份文档里还没有笔迹和批注）");
  return [...head, ...lines, ""].join("\n");
}

function csvCell(text: string): string {
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 能用 Excel 打开的那份。 */
export function minutesToCsv(rows: MinuteRow[]): string {
  const lines = ["页码,类型,内容摘要,时间"];
  for (const row of rows) {
    lines.push([String(row.page), csvCell(row.kind), csvCell(row.summary), csvCell(formatAt(row.at))].join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

/** 清单里各类对象各有多少条（验收要报这个数）。 */
export function tally(rows: MinuteRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) out[row.kind] = (out[row.kind] ?? 0) + 1;
  return out;
}

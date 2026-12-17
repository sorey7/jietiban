// 铅笔盒：底部那条长条里摆的每一条，是「工具 + 颜色 + 粗细 + 透明度」，
// 形状条目还带描边色和填充。点一下就把这套参数整套套上去，不弹窗。
// 数据存在 settings.json 的 penTrayItems 里（设置第 47 项），下次启动原样恢复。
import { HIGHLIGHTER_COLORS, PEN_COLORS, useDoc, type Tool } from "./doc";
import { isTipMode, TIP_MODES, type TipMode } from "../ink/tip";
import { isNibShape, type NibShape } from "../ink/nib";
import { isLineStyle, lineLabel, lineOf } from "../ink/linestyle";
import type { StrokeLineStyle } from "../ink/types";
import { useObjTool } from "./objTool";
import { useSettings } from "./settings";
import { STAMP_KINDS, type ShapeKind, type StampKind } from "../objects/types";
import { stampLabel } from "../objects/stamp";
import { insertImage } from "../ui/insertImage";
import { useFavHover } from "./favHover";

export interface PenItem {
  id: string;
  tool: Tool;
  /** 形状条目才有。 */
  shape?: ShapeKind;
  /** 图章条目才有：这一条盖的是哪一种（√ × ★ 优 良 日期 签名位）。 */
  stamp?: StampKind;
  /**
   * 图章条目才有：「点一下」时的大小比例（插24）。不写 = 1 = 各枚章自己的默认尺寸。
   * 老设置文件里没有这个字段，读出来就是 1，不需要迁移。
   */
  scale?: number;
  /** 笔色 / 描边色。 */
  color: string;
  width: number;
  /** 笔的不透明度（0.05~1）。 */
  opacity: number;
  /** 形状的填充色，null 表示只描边不填充。 */
  fill?: string | null;
  /** 矩形的圆角半径（页面点）。不写 = 0 = 方角（S38，白块遮盖不漏角）。 */
  radius?: number;
  /** 形状填充的透明度。 */
  fillOpacity?: number;
  /** 笔尖的粗细变化方式（固定/可变/书法）。形状和橡皮用不到。 */
  tip?: TipMode;
  /** 笔尖形状（圆头/斜头/平头），见 ink/nib.ts。形状和橡皮用不到。 */
  nib?: NibShape;
  /**
   * 这一支的线型（S33）：线型是**笔的一部分**，不是全局开关。
   * 铅笔盒里可以并排放「蓝·实线」和「蓝·虚线」两支，点哪支画哪样。
   * 不写 = 实线（老设置文件里没有这个字段，读出来就是实线，不用迁移）。
   */
  line?: StrokeLineStyle;
  /**
   * 用完这一条以后还要不要继续用它（S33）：
   * true/不写 = 锁定（画完仍是这支，连续板书不用回铅笔盒点）；
   * false = 画完自动回到默认钢笔。
   * 默认锁定 —— 上课时绝大多数时间是在连续写。
   */
  lock?: boolean;
}

/** 铅笔盒最多放多少条（超出的不再显示）。第 47 项里存的条目也按这个截。
 *  S39a 从 24 提到 40：6 支笔 + 7 个形状 + 4 个批注工具 + 7 枚图章 + 图片 = 32，
 *  24 条会把他要加的图章截掉一半。仍留上限，防手滑把几百条塞进来。 */
export const MAX_ITEMS = 40;

/** 颜色的中文名，悬停提示和参数浮层用。 */
export const COLOR_NAMES: { hex: string; name: string }[] = [
  { hex: "#111827", name: "黑" },
  { hex: "#dc2626", name: "红" },
  { hex: "#d92b2b", name: "红" },
  { hex: "#2563eb", name: "蓝" },
  { hex: "#16a34a", name: "绿" },
  { hex: "#f59e0b", name: "橙" },
  { hex: "#f97316", name: "橙" },
  { hex: "#eab308", name: "黄" },
  { hex: "#ffe24d", name: "黄" },
  { hex: "#8ef0a8", name: "绿" },
  { hex: "#9bd6ff", name: "蓝" },
  { hex: "#ffb3d9", name: "粉" },
  { hex: "#7c3aed", name: "紫" },
  { hex: "#94a3b8", name: "灰" },
  { hex: "#ffffff", name: "白" },
];

export function colorName(hex: string): string {
  const hit = COLOR_NAMES.find((c) => c.hex.toLowerCase() === hex.toLowerCase());
  return hit ? hit.name : hex.toUpperCase();
}

export const TOOL_NAMES: Record<string, string> = {
  pen: "钢笔",
  highlighter: "荧光笔",
  eraser: "橡皮",
  shape: "形状",
  text: "文字框",
  note: "便签",
  callout: "引线",
  mark: "高亮",
  stamp: "图章",
  image: "图片",
  select: "选择",
  lasso: "套索",
};

/** 默认铅笔盒：五支钢笔（含一支蓝虚线）、四支荧光笔、一把橡皮、八个形状。 */
export function defaultItems(): PenItem[] {
  const pen = (id: string, color: string, width: number, line?: StrokeLineStyle): PenItem => ({
    id,
    tool: "pen",
    color,
    width,
    opacity: 1,
    ...(line && line !== "solid" ? { line } : {}),
  });
  const hi = (id: string, color: string): PenItem => ({ id, tool: "highlighter", color, width: 14, opacity: 0.4 });
  return [
    pen("pi-pen-black", "#111827", 2.2),
    pen("pi-pen-red", "#dc2626", 1.6),
    pen("pi-pen-blue", "#2563eb", 2.2),
    // 同一支蓝笔的虚线版：几何课画虚线辅助线用，和实线蓝笔并排放（S33）。
    pen("pi-pen-blue-dash", "#2563eb", 2.2, "dashed"),
    pen("pi-pen-green", "#16a34a", 2.2),
    pen("pi-pen-thin", "#4b5563", 1.2),
    hi("pi-hi-yellow", HIGHLIGHTER_COLORS[0]),
    hi("pi-hi-green", HIGHLIGHTER_COLORS[1]),
    hi("pi-hi-blue", HIGHLIGHTER_COLORS[2]),
    hi("pi-hi-pink", HIGHLIGHTER_COLORS[3]),
    { id: "pi-eraser", tool: "eraser", color: "#94a3b8", width: 14, opacity: 1 },
    { id: "pi-rect-hollow", tool: "shape", shape: "rect", color: "#dc2626", width: 1.5, opacity: 1, fill: null, fillOpacity: 0.6 },
    { id: "pi-rect-solid", tool: "shape", shape: "rect", color: "#2563eb", width: 1.5, opacity: 1, fill: "#2563eb", fillOpacity: 0.6 },
    { id: "pi-ellipse-hollow", tool: "shape", shape: "ellipse", color: "#111827", width: 1.5, opacity: 1, fill: null, fillOpacity: 0.6 },
    { id: "pi-ellipse-solid", tool: "shape", shape: "ellipse", color: "#16a34a", width: 1.5, opacity: 1, fill: "#16a34a", fillOpacity: 0.45 },
    { id: "pi-line", tool: "shape", shape: "line", color: "#111827", width: 1.5, opacity: 1 },
    { id: "pi-arrow", tool: "shape", shape: "arrow", color: "#2563eb", width: 1.8, opacity: 1 },
    { id: "pi-polyline", tool: "shape", shape: "polyline", color: "#111827", width: 1.5, opacity: 1 },
    { id: "pi-polygon", tool: "shape", shape: "polygon", color: "#111827", width: 1.5, opacity: 1, fill: "#eab308", fillOpacity: 0.35 },
  ];
}

function clamp01(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(1, Math.max(0.05, n));
}

/** 从设置文件里读出来的东西可能被改坏，这里逐条检查，坏的条目直接丢掉。 */
export function parseItems(raw: unknown): PenItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PenItem[] = [];
  for (const one of raw) {
    if (!one || typeof one !== "object") continue;
    const o = one as Record<string, unknown>;
    const tool = String(o.tool ?? "");
    if (!TOOL_NAMES[tool]) continue;
    out.push({
      id: String(o.id ?? `pi-${out.length}-${tool}`),
      tool: tool as Tool,
      // 老设置文件里可能存着已删掉的 curve：按折线读，不让一条旧条目把工具设成不存在的形状。
      shape: typeof o.shape === "string" ? (o.shape === "curve" ? "polyline" : (o.shape as ShapeKind)) : undefined,
      // 图章条目：只认七种合法值，别的当 √（读坏了也不至于盖不出来）。
      stamp: STAMP_KINDS.includes(o.stamp as StampKind) ? (o.stamp as StampKind) : undefined,
      // 图章大小的比例（插24）：只认 0.4–3 的有限数，其余（写坏、超范围）一律当没有 = 1。
      scale:
        Number.isFinite(Number(o.scale)) && Number(o.scale) >= 0.4 && Number(o.scale) <= 3
          ? Number(o.scale)
          : undefined,
      color: typeof o.color === "string" ? o.color : "#111827",
      width: Number.isFinite(Number(o.width)) ? Number(o.width) : 2,
      opacity: clamp01(o.opacity, 1),
      fill: typeof o.fill === "string" ? o.fill : null,
      fillOpacity: clamp01(o.fillOpacity, 0.6),
      radius: Number.isFinite(Number(o.radius)) && Number(o.radius) > 0 ? Number(o.radius) : undefined,
      tip: isTipMode(o.tip) ? o.tip : undefined,
      nib: isNibShape(o.nib) ? o.nib : undefined,
      // 线型：只认四个合法值，其它一律当实线（不写字段）。
      line: isLineStyle(o.line) && o.line !== "solid" ? o.line : undefined,
      // 锁定：老条目没有这个字段 ⇒ undefined ⇒ 按「锁定」处理（默认就是连续用）。
      lock: o.lock === false ? false : undefined,
    });
  }
  return out.slice(0, MAX_ITEMS);
}

const BRUSH_TOOLS = ["pen", "highlighter", "eraser"];

/**
 * 设置第 45 项「显示哪些笔」决定铅笔盒里出现哪几支笔、按什么顺序。
 * 如果 45 项还是默认值、而老版本的第 24 项（toolbarTools）被改过，
 * 就把老配置迁移过来 —— 用户以前存下的顺序不会丢。
 */
export function effectiveTools(penTrayTools: unknown, toolbarTools: unknown): string[] {
  const from45 = Array.isArray(penTrayTools) ? penTrayTools.filter((t) => BRUSH_TOOLS.includes(String(t))).map(String) : [];
  if (from45.length > 0) return from45;
  const from24 = Array.isArray(toolbarTools) ? toolbarTools.filter((t) => BRUSH_TOOLS.includes(String(t))).map(String) : [];
  if (from24.length > 0) return from24;
  return [...BRUSH_TOOLS];
}

/** 按「显示哪些笔」过滤 + 排序后的铅笔盒条目。 */
export function usePenItems(): PenItem[] {
  const stored = useSettings((s) => s.values.penTrayItems);
  const penTrayTools = useSettings((s) => s.values.penTrayTools);
  const toolbarTools = useSettings((s) => s.values.toolbarTools);
  const items = parseItems(stored);
  // S39a：**存过条目就完全按存着的顺序**。用户把形状拖到第一支笔前面、把图章排在笔后面，
  // 都得照着摆；以前这里无条件按「笔归拢到最前」重排一遍，拖完下一次渲染就弹回去（自定义排序是假的）。
  // 第 45 项「显示哪些笔」只在铅笔盒还是默认（没存过条目）时决定初始顺序。
  if (items.length > 0) return items;
  return orderDefault(defaultItems(), effectiveTools(penTrayTools, toolbarTools));
}

/** 默认铅笔盒的初始顺序：先按「显示哪些笔」把三种笔各自归拢，其余条目（形状、批注工具、图章）接在后面。 */
function orderDefault(base: PenItem[], tools: string[]): PenItem[] {
  const brushes = base.filter((i) => BRUSH_TOOLS.includes(i.tool));
  const others = base.filter((i) => !BRUSH_TOOLS.includes(i.tool));
  // 同一种笔可以有好几支（黑钢笔、红钢笔…），按工具分组后组内保持原来的先后。
  return tools.flatMap((tool) => brushes.filter((i) => i.tool === tool)).concat(others).slice(0, MAX_ITEMS);
}

/** 铅笔栏现在这一屏的条目（不订阅、读一次快照，给事件处理和验收脚本用）。 */
export function snapshotItems(): PenItem[] {
  const v = useSettings.getState().values;
  const items = parseItems(v.penTrayItems);
  if (items.length > 0) return items;
  return orderDefault(defaultItems(), effectiveTools(v.penTrayTools, v.toolbarTools));
}

/** 存回设置文件。传空数组表示「回到默认铅笔盒」。 */
export function saveItems(items: PenItem[]): void {
  useSettings.getState().setValue("penTrayItems", items.slice(0, MAX_ITEMS));
}

/**
 * 老铅笔盒里的钢笔条目没有记笔尖（第十轮之前存的），这里补一次并写回，之后不再变。
 * 只在真的补了东西时才写盘，正常启动不碰设置文件。
 */
export function ensureItemTips(): void {
  const values = useSettings.getState().values;
  const raw = values.penTrayItems;
  if (!Array.isArray(raw)) return;
  const fallback = isTipMode(values.penTip) ? values.penTip : "variable";
  let touched = false;
  const items = parseItems(raw).map((item) => {
    if (item.tool !== "pen" || item.tip) return item;
    touched = true;
    return { ...item, tip: fallback as TipMode };
  });
  if (!touched || items.length === 0) return;
  // parseItems 会补默认色、截到上限，所以只在「条数没被截掉」时整份写回，免得丢条目。
  if (items.length !== raw.length) return;
  saveItems(items);
}

/**
 * 刚才点的是哪一条（S33）。点条目时记下来，画完一笔要按它的「锁定」决定去留。
 * 放模块级而不是 store：它只在「用完」那一瞬间被读一次，进 store 会让铅笔栏整条重渲染。
 */
let activeItem: PenItem | null = null;

/** 当前这条（没点过条目就是 null）。 */
export function currentPenItem(): PenItem | null {
  return activeItem;
}

/** 默认钢笔 = 铅笔盒里第一支钢笔（没有钢笔就现造一支黑的）。 */
export function defaultPenItem(): PenItem {
  const items = snapshotItems();
  return items.find((one) => one.tool === "pen") ?? { id: "pi-default-pen", tool: "pen", color: "#111827", width: 2, opacity: 1 };
}

/**
 * 用完一次工具以后该不该退回默认钢笔（S33 的「锁定」开关）。
 * 锁定（默认）什么都不做；不锁定就套回默认钢笔。
 * 钢笔/荧光笔在收笔时调，形状在落完对象时调。
 *
 * 返回「有没有点过铅笔盒里的条目」：没点过（比如从「⋯」里直接选了形状工具）返回 false，
 * 调用方自己决定退回哪支笔 —— 不然会把用户的旧习惯改掉。
 */
export function afterToolUse(): boolean {
  const item = activeItem;
  if (!item) return false;
  if (item.lock !== false) return true;
  const def = defaultPenItem();
  if (item.id !== def.id) applyItem(def);
  return true;
}

/** 点条目：整套参数一次套上，不弹设置窗（「一按就写」）。 */
export function applyItem(item: PenItem, opts?: { dry?: boolean }): void {
  const doc = useDoc.getState();
  const obj = useObjTool.getState();
  // 点铅笔盒里任何一条 = 退出「收藏悬在笔尖」（插32）；先退出再看工具要不要换。
  if (useFavHover.getState().itemId !== null) useFavHover.getState().end();
  // 图片条目不是「工具」，是一件动作（S39a）：点它就挑图片，挑完摆到当前页中间。
  // 中途取消 / 没打开文档时**一个字段都不改** —— 工具保持原样，不会把界面卡在一个空工具上（硬约束 ③）。
  if (item.tool === "image") {
    void insertImage({ dry: opts?.dry });
    return;
  }
  activeItem = item;
  if (item.tool === "shape") {
    obj.setShape(item.shape ?? "rect");
    obj.setColor(item.color);
    obj.setWidth(item.width);
    obj.setOpacity(item.opacity);
    obj.setFill(item.fill ?? null);
    obj.setFillOpacity(item.fillOpacity ?? 0.6);
    obj.setRadius(item.radius ?? 0);
  }
  if (item.tool === "pen") {
    doc.setColor(item.color);
    doc.setWidth(item.width);
    doc.setOpacity(item.opacity);
    // 线型跟着这一支走（S33）：点实线笔画实线、点虚线笔画虚线，不用再去菜单里切。
    doc.setLineStyle(lineOf(item.line));
  }
  if (item.tool === "highlighter") {
    useDoc.setState({ highlighterColor: item.color, highlighterWidth: item.width });
    doc.setOpacity(item.opacity);
  }
  if (item.tool === "mark") {
    obj.setMarkColor(item.color);
  }
  // 便签条目带的是**纸色**（便签底色），文字框/引线带的是线条色 —— 别把这两样混成一个 setColor。
  if (item.tool === "note") {
    obj.setNoteColor(item.color);
  }
  if (item.tool === "text" || item.tool === "callout") {
    obj.setColor(item.color);
  }
  // 图章条目：点哪一枚就盖哪一枚（S39a）。读坏了就退回 √，不至于点下去盖不出来。
  if (item.tool === "stamp") {
    obj.setStamp(item.stamp ?? "check");
    // 这一条自己带了大小比例就跟着换（插24）：不写 / 读坏 = 1 = 各枚章的默认尺寸。
    obj.setStampScale(item.scale ?? 1);
  }
  // 这一条自己带了笔尖方式就跟着换：「一按就写」要连笔尖一起套上。
  if (item.tip && isTipMode(item.tip)) useSettings.getState().setValue("penTip", item.tip);
  if (item.nib && isNibShape(item.nib)) useSettings.getState().setValue("penNib", item.nib);
  doc.setTool(item.tool);
}

function percent(opacity: number): string {
  return `${Math.round(opacity * 100)}%`;
}

/** 悬停提示里那一行字。界面上常显的地方不写工具名，所以这条只在提示和设置里出现。 */
export function itemLabel(item: PenItem): string {
  const tool = TOOL_NAMES[item.tool] ?? item.tool;
  if (item.tool === "shape") {
    const type = item.shape === "rect" ? (item.fill ? "实心矩形" : "空心矩形") : shapeName(item.shape);
    const fill = item.fill ? `，填充 ${colorName(item.fill)} ${percent(item.fillOpacity ?? 0.6)}` : "，只描边";
    const corner = item.radius ? `，圆角 ${item.radius} 点` : "";
    return `${type} · 描边 ${colorName(item.color)} ${item.width} 点${fill}${corner}`;
  }
  // 橡皮擦多大不再是条目自己的宽度，而是设置里的「橡皮半径」（S24），所以这里只报名字。
  if (item.tool === "eraser") return tool;
  // 批注工具与图章（S39a）：条目上看不出参数，提示里写清这一条盖什么、用什么色。
  if (item.tool === "stamp") return `图章 · ${stampLabel(item.stamp ?? "check")}`;
  if (item.tool === "image") return "图片 · 点一下挑一张（PNG / JPG），摆到当前页中间";
  // 套索（S37）：只看名字看不出它管什么，提示里写清「圈手写笔迹」。
  if (item.tool === "lasso") return "套索 · 圈住一片手写笔迹，可整体移动 / 缩放 / 删除（一次撤销）";
  if (item.tool === "note") return `便签 · 纸色 ${colorName(item.color)}`;
  if (item.tool === "mark") return `高亮 · ${colorName(item.color)}`;
  if (item.tool === "text" || item.tool === "callout") return `${tool} · ${colorName(item.color)}`;
  if (item.tool === "pen") {
    // 钢笔条目一律带上自己的笔尖名（固定宽度 / 可变宽度 / 书法），一排看过去才整齐。
    // 荧光笔、形状、橡皮、尺子的写法一个字不改。
    const tip = TIP_MODES.find((m) => m.id === item.tip)?.label;
    // 线型也是这支笔的一部分（S33）：实线不写，免得每条后面都拖个「实线」。
    const line = lineOf(item.line) === "solid" ? "" : ` · ${lineLabel(lineOf(item.line))}`;
    // 不锁定的那支要看得出来（用完会自己回默认笔），否则用户以为它坏了。
    const unlock = item.lock === false ? " · 用完回默认笔" : "";
    return `${tool} · ${colorName(item.color)} · ${item.width} 点粗 · 透明度 ${percent(item.opacity)}${line}${tip ? ` · ${tip}` : ""}${unlock}`;
  }
  if (item.tool === "highlighter") {
    return `${tool} · ${colorName(item.color)} · ${item.width} 点粗 · 透明度 ${percent(item.opacity)}`;
  }
  return tool;
}

function shapeName(shape?: ShapeKind): string {
  const names: Record<string, string> = {
    rect: "矩形",
    ellipse: "椭圆",
    line: "线段",
    arrow: "箭头",
    polyline: "折线",
    polygon: "多边形",
    cloud: "云线",
  };
  return names[shape ?? "rect"] ?? "形状";
}

/** 新加一条条目时的模板，按当前工具猜一个最像的。 */
export function newItem(tool: Tool, shape?: ShapeKind, stamp?: StampKind): PenItem {
  const doc = useDoc.getState();
  const obj = useObjTool.getState();
  // 每条批注工具认的颜色不一样：便签是纸色、高亮是荧光色、图章是印色，其余用线条色。
  const color =
    tool === "highlighter"
      ? doc.highlighterColor
      : tool === "note"
        ? obj.noteColor
        : tool === "mark"
          ? obj.markColor
          : tool === "stamp"
            ? obj.stampColor
            : tool === "shape" || tool === "text" || tool === "callout"
              ? obj.color
              : doc.color;
  const base: PenItem = {
    id: `pi-${Date.now().toString(36)}-${Math.floor(Math.random() * 999)}`,
    tool,
    color,
    width: tool === "highlighter" ? doc.highlighterWidth : tool === "shape" ? obj.width : doc.width,
    opacity: tool === "shape" ? obj.opacity : doc.opacity,
  };
  if (tool === "pen") {
    const v = useSettings.getState().values;
    base.tip = isTipMode(v.penTip) ? v.penTip : "variable";
    base.nib = isNibShape(v.penNib) ? v.penNib : "round";
    // 新加一支笔时带上「当前线型」：正在用虚线，新加的那支就也是虚线（S33）。
    base.line = lineOf(doc.lineStyle);
  }
  if (tool === "shape") {
    base.shape = shape ?? obj.shape;
    base.fill = obj.fill;
    base.fillOpacity = obj.fillOpacity;
    if (obj.radius > 0) base.radius = obj.radius;
  }
  // 图章条目自带「盖哪一种」（S39a）：盒里七枚并排，点哪枚盖哪枚。
  if (tool === "stamp") base.stamp = STAMP_KINDS.includes(stamp as StampKind) ? (stamp as StampKind) : obj.stamp;
  return base;
}

/** 笔盒里某一条现在是不是「正在用的那条」（用来给条目加一圈高亮）。 */
export function isActive(item: PenItem, tool: Tool, color: string, width: number, opacity: number): boolean {
  if (item.tool !== tool) return false;
  if (tool === "shape") {
    const obj = useObjTool.getState();
    return item.color === obj.color && item.shape === obj.shape;
  }
  // 图章要精确到种类（S39a）：盒里并排 7 枚（√ × ★ 优 良 日期 签名位），
  // 只按工具判会让七枚一起亮，看着像全选中了。
  if (tool === "stamp") {
    return (item.stamp ?? "check") === useObjTool.getState().stamp;
  }
  if (tool === "pen" || tool === "highlighter") {
    // 钢笔还要对线型：同一支蓝笔的实线版和虚线版并排放着，不能让两条一起亮（S33）。
    if (tool === "pen" && lineOf(item.line) !== lineOf(useDoc.getState().lineStyle)) return false;
    return item.color === color && Math.abs(item.width - width) < 0.01 && Math.abs(item.opacity - opacity) < 0.02;
  }
  // 批注工具按各自的颜色认（S39a）：盒里可以同时摆「黑文字框」和「红文字框」，
  // 以前只按工具判，两条一起亮，看着像全选中了。
  if (tool === "text" || tool === "callout") {
    return item.color.toLowerCase() === useObjTool.getState().color.toLowerCase();
  }
  if (tool === "note") return item.color.toLowerCase() === useObjTool.getState().noteColor.toLowerCase();
  if (tool === "mark") return item.color.toLowerCase() === useObjTool.getState().markColor.toLowerCase();
  return true;
}

export const DEFAULT_COLORS: string[] = [...PEN_COLORS.slice(0, 4)];

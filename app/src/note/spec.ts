// 新建空白笔记的七种纸：模板名、密度、线色、纸色、纸张尺寸都在这里，
// 只放常量和小函数，画 PDF 的活在同目录 notePdf.ts。
import { PEN_COLORS } from "../store/palette";

export type NoteTemplateId = "blank" | "ruled" | "columns" | "grid" | "tianzi" | "cornell" | "dots";

export interface NoteTemplate {
  id: NoteTemplateId;
  /** 对话框里那个按钮上写的字。 */
  label: string;
  /** 一句话说明，鼠标停上去能看到。 */
  note: string;
  /** 跟不跟「密度」走：康奈尔和空白不跟。 */
  dense: boolean;
}

export const NOTE_TEMPLATES: NoteTemplate[] = [
  { id: "blank", label: "空白", note: "整页白的，爱写哪儿写哪儿。", dense: false },
  { id: "ruled", label: "横线", note: "一行一行的横线，写解答过程最顺手。", dense: true },
  { id: "columns", label: "竖线", note: "竖着的线，适合竖排抄写和分栏对照。", dense: true },
  { id: "grid", label: "方格", note: "方格纸，画图和写算式容易对齐。", dense: true },
  { id: "tianzi", label: "田字格", note: "方格加每个格子里的虚线十字，练字用。", dense: true },
  { id: "cornell", label: "康奈尔", note: "标题栏、左边线索栏、右边笔记区、底下总结栏。", dense: false },
  { id: "dots", label: "点阵", note: "只有交点上的小点，写字画图都不抢眼。", dense: true },
];

export function templateOf(id: string): NoteTemplate {
  return NOTE_TEMPLATES.find((one) => one.id === id) ?? NOTE_TEMPLATES[1];
}

/** 四档密度，单位毫米，默认 8mm。 */
export const NOTE_DENSITIES = [4, 6, 8, 10];
export const DEFAULT_DENSITY = 8;

/** 线色：默认浅灰蓝（不是纯黑），其余沿用铅笔那边的八色。 */
export const NOTE_LINE_DEFAULT = "#9fb3c8";
export const NOTE_LINE_COLORS = [NOTE_LINE_DEFAULT, ...PEN_COLORS.filter((one) => one !== "#ffffff")];

/** 纸色三档 + 自定义。 */
export const NOTE_PAPERS = [
  { value: "#ffffff", label: "白" },
  { value: "#fdf6e3", label: "米黄" },
  { value: "#f1f3f5", label: "浅灰" },
];
export const NOTE_PAPER_DEFAULT = "#ffffff";

/** 五档标准纸张（毫米，纵向）+ 自定义。 */
export interface PaperSize {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const NOTE_SIZES: PaperSize[] = [
  { id: "a4", label: "A4", width: 210, height: 297 },
  { id: "a3", label: "A3", width: 297, height: 420 },
  { id: "b3", label: "B3", width: 353, height: 500 },
  { id: "b4", label: "B4", width: 250, height: 353 },
  { id: "b5", label: "B5", width: 176, height: 250 },
  { id: "custom", label: "自定义", width: 210, height: 297 },
];

export interface NoteSpec {
  template: NoteTemplateId;
  /** 毫米。 */
  density: number;
  line: string;
  paper: string;
  size: string;
  /** 毫米，只有 size 是 custom 时才用它。 */
  width: number;
  height: number;
  landscape: boolean;
}

export const NOTE_DEFAULT_SPEC: NoteSpec = {
  template: "ruled",
  density: DEFAULT_DENSITY,
  line: NOTE_LINE_DEFAULT,
  paper: NOTE_PAPER_DEFAULT,
  size: "a4",
  width: 210,
  height: 297,
  landscape: false,
};

function isHex(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** 把设置里存着的那份参数读成能用的样子，缺的、坏的都退回默认值。 */
export function readSpec(raw: unknown): NoteSpec {
  const data = (raw && typeof raw === "object" ? raw : {}) as Partial<NoteSpec>;
  const template = NOTE_TEMPLATES.some((one) => one.id === data.template) ? (data.template as NoteTemplateId) : NOTE_DEFAULT_SPEC.template;
  const density = Number(data.density);
  const width = Number(data.width);
  const height = Number(data.height);
  return {
    template,
    density: NOTE_DENSITIES.includes(density) ? density : DEFAULT_DENSITY,
    line: isHex(data.line) ? data.line : NOTE_LINE_DEFAULT,
    paper: isHex(data.paper) ? data.paper : NOTE_PAPER_DEFAULT,
    size: NOTE_SIZES.some((one) => one.id === data.size) ? String(data.size) : "a4",
    width: Number.isFinite(width) && width >= 50 && width <= 2000 ? width : 210,
    height: Number.isFinite(height) && height >= 50 && height <= 2000 ? height : 297,
    landscape: data.landscape === true,
  };
}

/** 这一份要用的纸有多大（毫米，已经把「横向」换过来了）。 */
export function paperOf(spec: NoteSpec): { width: number; height: number } {
  const preset = NOTE_SIZES.find((one) => one.id === spec.size) ?? NOTE_SIZES[0];
  const baseW = spec.size === "custom" ? spec.width : preset.width;
  const baseH = spec.size === "custom" ? spec.height : preset.height;
  return spec.landscape ? { width: baseH, height: baseW } : { width: baseW, height: baseH };
}

/** 设置面板和首页上用的短句，比如「横线 · 8mm · A4 纵向」。 */
export function describeSpec(spec: NoteSpec): string {
  const paper = paperOf(spec);
  const size = spec.size === "custom" ? `${paper.width}×${paper.height}mm` : `${(NOTE_SIZES.find((one) => one.id === spec.size) ?? NOTE_SIZES[0]).label}`;
  const direction = paper.width > paper.height ? "横向" : "纵向";
  const template = templateOf(spec.template);
  const dense = template.dense ? ` · ${spec.density}mm` : "";
  return `${template.label}${dense} · ${size}${direction}`;
}

/** 首页「新建」那一排：置顶的模板 id 列表，读的时候顺道去掉认不出来的。 */
export function readPinned(raw: unknown): NoteTemplateId[] {
  if (!Array.isArray(raw)) return [];
  const out: NoteTemplateId[] = [];
  for (const one of raw) {
    if (NOTE_TEMPLATES.some((t) => t.id === one) && !out.includes(one as NoteTemplateId)) out.push(one as NoteTemplateId);
  }
  return out;
}

/** 设置面板里那两行的显示文字（只读，改参数要用首页的「新建」对话框）。 */
export function noteSettingText(key: string, raw: unknown): string {
  if (key === "notePinned") {
    const list = readPinned(raw);
    return list.length > 0 ? `已置顶：${list.map((id) => templateOf(id).label).join("、")}` : "还没置顶模板";
  }
  return describeSpec(readSpec(raw));
}

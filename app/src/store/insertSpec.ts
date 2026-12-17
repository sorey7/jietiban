// 插入空白页那一小面板上的选项：位置、数量、纸型、方向、背景、密度。
// 纸型和背景不另写一套：直接借「新建笔记」那七种模板和五档标准纸（note/spec.ts），
// 所以插进去的页和新建的纸长得一模一样，也都是矢量。
import { NOTE_DENSITIES, NOTE_SIZES, NOTE_TEMPLATES, readSpec, type NoteSpec, type NoteTemplateId } from "../note/spec";

/** 插在哪儿。 */
export type InsertPosition = "before" | "after" | "at" | "end";

export const INSERT_POSITIONS: { id: InsertPosition; label: string }[] = [
  { id: "before", label: "当前页之前" },
  { id: "after", label: "当前页之后" },
  { id: "at", label: "指定页号" },
  { id: "end", label: "末尾追加" },
];

/** 能插的纸型：文档里的五种标准纸，没有「自定义」（插页少一种手输框就少一处出错）。 */
export const INSERT_SIZES = NOTE_SIZES.filter((one) => one.id !== "custom");

export const INSERT_MAX = 50;

export interface InsertSpec {
  /** 插在哪儿。 */
  position: InsertPosition;
  /** 「指定页号」时插在第几页之前（1 开始）。 */
  pageNo: number;
  /** 插几张，1~50。 */
  count: number;
  /** INSERT_SIZES 里的 id。 */
  size: string;
  /** 横向。 */
  landscape: boolean;
  /** 背景：就是新建笔记那七种模板。 */
  template: NoteTemplateId;
  /** 毫米间距，跟新建笔记那四档一样。 */
  density: number;
}

export const INSERT_DEFAULT: InsertSpec = {
  position: "after",
  pageNo: 1,
  count: 1,
  size: "a4",
  landscape: false,
  template: "blank",
  density: 8,
};

function isPosition(value: unknown): value is InsertPosition {
  return value === "before" || value === "after" || value === "at" || value === "end";
}

/**
 * 把设置里存着的那一份读成能用的样子：认不出来的字段退回默认值。
 * 「上次用的位置」就靠它记住 —— 下次打开还是上次那个。
 */
export function readInsertSpec(raw: unknown): InsertSpec {
  const data = (raw && typeof raw === "object" ? raw : {}) as Partial<InsertSpec>;
  const count = Math.round(Number(data.count));
  const pageNo = Math.round(Number(data.pageNo));
  const density = Number(data.density);
  return {
    position: isPosition(data.position) ? data.position : INSERT_DEFAULT.position,
    pageNo: Number.isFinite(pageNo) && pageNo >= 1 ? Math.min(pageNo, 9999) : 1,
    count: Number.isFinite(count) ? Math.min(INSERT_MAX, Math.max(1, count)) : 1,
    size: INSERT_SIZES.some((one) => one.id === data.size) ? String(data.size) : INSERT_DEFAULT.size,
    landscape: data.landscape === true,
    template: NOTE_TEMPLATES.some((one) => one.id === data.template) ? (data.template as NoteTemplateId) : INSERT_DEFAULT.template,
    density: NOTE_DENSITIES.includes(density) ? density : INSERT_DEFAULT.density,
  };
}

/**
 * 把插页选项翻成「新建笔记」那份参数，交给 note/notePdf.ts 去画。
 * 纸色一律纯白、线色用新建笔记的默认浅灰蓝 —— 夹在卷子里的空白页不该带别的底纹。
 */
export function noteSpecOfInsert(spec: InsertSpec): NoteSpec {
  return readSpec({
    template: spec.template,
    density: spec.density,
    size: spec.size,
    landscape: spec.landscape,
    paper: "#ffffff",
  });
}

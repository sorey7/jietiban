// 批注工具当前选的是什么：形状种类、颜色、字号、便签纸色、高亮还是划线。
// 和「钢笔什么颜色」一样是工具的属性，不进文档，也不进设置面板。
import { create } from "zustand";
import { MARK_COLORS, NOTE_COLORS, OBJ_COLORS, STAMP_COLOR, TEXT_SIZES, type FontFamily, type MarkStyle, type ShapeKind, type StampKind } from "../objects/types";

interface ObjToolState {
  shape: ShapeKind;
  color: string;
  size: number;
  noteColor: string;
  markStyle: MarkStyle;
  markColor: string;
  /** 下一个盖的是哪种图章（√ × ★ 优 良 日期 签名位）；连盖几枚用同一个。 */
  stamp: StampKind;
  stampColor: string;
  /**
   * 图章「点一下」时的大小比例（插24）：1 = 各枚章自己的默认尺寸（逐点等于以前）。
   * 用比例而不是点数，是因为七枚章原始尺寸差很多（√ 是 56 方章、日期是 132×40 横条），
   * 换成「框宽多少点」的话切一枚章数值含义就跳一次，用户会以为设置丢了。
   */
  stampScale: number;
  fill: string | null;
  width: number;
  /** 新摆的文本框用哪个字体、多大透明度。 */
  font: FontFamily;
  opacity: number;
  /** 形状填充单独的不透明度（铅笔盒里「填充透明度」）。 */
  fillOpacity: number;
  /** 矩形圆角半径（页面点）。0 = 方角，缺省就是方角（S38）。 */
  radius: number;
  setShape: (shape: ShapeKind) => void;
  setColor: (color: string) => void;
  setSize: (size: number) => void;
  setNoteColor: (color: string) => void;
  setMarkStyle: (style: MarkStyle) => void;
  setMarkColor: (color: string) => void;
  setStamp: (stamp: StampKind) => void;
  setStampColor: (color: string) => void;
  setStampScale: (scale: number) => void;
  setFill: (fill: string | null) => void;
  setWidth: (width: number) => void;
  setFont: (font: FontFamily) => void;
  setOpacity: (opacity: number) => void;
  setFillOpacity: (opacity: number) => void;
  setRadius: (radius: number) => void;
}

export const useObjTool = create<ObjToolState>((set) => ({
  shape: "rect",
  color: OBJ_COLORS[0],
  size: TEXT_SIZES[2],
  noteColor: NOTE_COLORS[0],
  markStyle: "highlight",
  markColor: MARK_COLORS[0],
  stamp: "check",
  stampColor: STAMP_COLOR,
  stampScale: 1,
  fill: null,
  width: 2,
  font: "hei",
  opacity: 1,
  fillOpacity: 0.6,
  radius: 0,
  setShape: (shape) => set({ shape }),
  setColor: (color) => set({ color }),
  setSize: (size) => set({ size }),
  setNoteColor: (noteColor) => set({ noteColor }),
  setMarkStyle: (markStyle) => set({ markStyle }),
  setMarkColor: (markColor) => set({ markColor }),
  setStamp: (stamp) => set({ stamp }),
  setStampColor: (stampColor) => set({ stampColor }),
  setStampScale: (stampScale) => set({ stampScale }),
  setFill: (fill) => set({ fill }),
  setWidth: (width) => set({ width }),
  setFont: (font) => set({ font }),
  setOpacity: (opacity) => set({ opacity }),
  setFillOpacity: (fillOpacity) => set({ fillOpacity }),
  setRadius: (radius) => set({ radius }),
}));

export { OBJ_COLORS, NOTE_COLORS, TEXT_SIZES, MARK_COLORS };

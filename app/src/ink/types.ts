// 墨迹的数据形状。这里只有数据，不引用 React，可以脱离界面单独测试。

/** 笔的种类：钢笔、荧光笔。 */
export type StrokeTool = "pen" | "highlighter";

/**
 * 笔迹的线型（S29）。solid = 实线，dashed = 虚线，wavy = 波浪线，strike = 删除线。
 * 只有这一个联合类型放这里：`ink/linestyle.ts` 要用它，而 types 不引用任何模块，免得绕成环。
 */
export type StrokeLineStyle = "solid" | "dashed" | "wavy" | "strike";

/** 一个取样点。x、y 是页面坐标（点，1/72 英寸，原点左上角，y 轴向下）；p 是压感 0~1。 */
export interface InkPoint {
  x: number;
  y: number;
  p: number;
}

/** 一笔。宽度的单位也是点，跟页面坐标同一套。 */
export interface Stroke {
  id: string;
  tool: StrokeTool;
  color: string;
  width: number;
  opacity: number;
  points: InkPoint[];
  /**
   * 笔尖的粗细变化方式（第十轮加的，见 ink/tip.ts）。
   * 旧笔迹没有这个字段，画的时候按老法则算，观感不变。
   */
  tip?: "fixed" | "variable" | "calligraphy";
  /** 笔尖形状（第十六轮加的，见 ink/nib.ts）。旧笔迹没有这个字段，按圆头画。 */
  nib?: "round" | "chisel" | "flat";
  /**
   * 线型（S29 加的，见 ink/linestyle.ts）。旧笔迹、旧 `笔迹.json` 都没有这个字段，
   * 一律当实线读 —— 所有分支的默认值都是 solid，读到 undefined 不许报错。
   */
  line?: StrokeLineStyle;
  /** 下笔那一刻的压感曲线与灵敏度（第十六轮加的，见 ink/tip.ts）；gamma 是第二十二轮加的轻写指数。 */
  pc?: { curve: "soft" | "normal" | "hard"; sense: number; gamma?: number };
  /**
   * 下笔那一刻的时间（毫秒），导出批注清单时用。
   * 第十三轮之前存下来的老笔迹没有这个字段，清单里写「—」，不瞎编。
   */
  at?: number;
}

/** 一页上的全部笔迹，按下标存页。 */
export type InkBook = Record<number, Stroke[]>;

/** 页面尺寸，单位点。 */
export interface PageBox {
  width: number;
  height: number;
}

/** 视口：scale 是「一个点显示成多少屏幕像素」，dpr 是屏幕像素比。 */
export interface Viewport {
  scale: number;
  dpr: number;
}

/** 屏幕上的一个点（相对页面左上角，CSS 像素）。 */
export interface ScreenPoint {
  x: number;
  y: number;
}

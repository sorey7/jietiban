// 拖完一下（按下 → 松手）要生成什么对象。从 useObjectInput 里拆出来：
// 事件处理归事件处理，生成对象这段单独放，好读也好改。
// 坐标全是页面点；线段/箭头的两个端点按真实方向存进 points，横线竖线都不会塌成默认框。
import { makeId } from "../ink/geometry";
import { boxAndRelative, CLICK_LINE_LENGTH, normalize } from "../objects/draft";
import { stampDef, todayStamp } from "../objects/stamp";
import { textHeight } from "../objects/text";
import type { Point, ShapeKind } from "../objects/types";
import { useDoc } from "../store/doc";
import { addObject, markFresh, selectObject } from "../store/objects";
import { afterToolUse } from "../store/pens";
import { useObjTool } from "../store/objTool";
import { defaultTextSize } from "../store/textDefaults";
import { useUi } from "../store/ui";

/** 文字框/便签/引线：宽或高小于它就算「只点了一下」，给一个默认大小。 */
export const MIN_DRAG = 8;
/** 线段/箭头按两点的距离判：横线竖线的高或宽是 0，不能拿宽高判。 */
export const MIN_LINE = 4;

export interface DragDone {
  pageIndex: number;
  start: Point;
  end: Point;
}

export const isSegment = (shape: ShapeKind): boolean => shape === "line" || shape === "arrow";

/** 图章条目的大小比例（插24）：写坏 / 超范围一律按 1 或夹到 0.4–3，和读盘白名单同一口径。 */
function clampScale(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.min(3, Math.max(0.4, n));
}

/** 松手：按当前工具把这一次拖动变成一个对象（或者什么都不生成）。 */
export function createFromDrag({ pageIndex, start, end }: DragDone): void {
  const tool = useDoc.getState().tool;
  const opt = useObjTool.getState();
  const shapeKind = opt.shape as ShapeKind;
  const box = normalize(start, end);
  const ui = useUi.getState();
  const id = makeId();
  const clicked = box.w < MIN_DRAG || box.h < MIN_DRAG;

  if (tool === "text") {
    const w = clicked ? 220 : Math.max(60, box.w);
    const size = defaultTextSize();
    addObject(
      pageIndex,
      {
        kind: "text",
        id,
        x: clicked ? start.x : box.x,
        y: clicked ? start.y : box.y,
        w,
        h: Math.max(28, clicked ? textHeight("写点什么", w, size) + size * 0.6 : box.h),
        text: "",
        size,
        color: opt.color,
        font: opt.font,
        align: "left",
        bg: null,
        border: null,
        opacity: opt.opacity,
      },
      "加文本框",
    );
    ui.setEditing(id);
    markFresh(id);
    useDoc.getState().setTool("select");
    return;
  }

  if (tool === "note") {
    addObject(
      pageIndex,
      {
        kind: "note",
        id,
        x: clicked ? start.x : box.x,
        y: clicked ? start.y : box.y,
        w: clicked ? 130 : Math.max(80, box.w),
        h: clicked ? 120 : Math.max(70, box.h),
        text: "",
        color: opt.noteColor,
        collapsed: false,
        opacity: opt.opacity,
      },
      "贴便签",
    );
    ui.setEditing(id);
    useDoc.getState().setTool("select");
    return;
  }

  if (tool === "callout") {
    const b = clicked ? { x: start.x + 120, y: start.y + 90 } : end;
    addObject(
      pageIndex,
      { kind: "callout", id, a: start, b, text: "", size: Math.max(9, opt.size - 3), color: opt.color, w: 150 },
      "加引线",
    );
    ui.setEditing(id);
    useDoc.getState().setTool("select");
    return;
  }

  if (tool === "stamp") {
    // 点一下 = 以落点为中心盖一枚默认大小的图章（批改时最多就是「点几下」）；
    // 拖着画一个框 = 按框的大小盖，方便对着某个空档把「优」盖大一点。
    const def = stampDef(opt.stamp);
    const big = !clicked && box.w >= 16 && box.h >= 16;
    // 「点一下」的尺寸按条目的大小比例走（插24）；拖框那条路一律按框，比例不参与（也不写回比例）。
    const k = clampScale(opt.stampScale);
    const w = big ? box.w : def.w * k;
    const h = big ? box.h : def.h * k;
    addObject(
      pageIndex,
      {
        kind: "stamp",
        id,
        // 居中必须用**缩放后的** w/h：用 def.w/2 的话，放大后章会整体偏右下。
        x: Math.round((big ? box.x : start.x - w / 2) * 10) / 10,
        y: Math.round((big ? box.y : start.y - h / 2) * 10) / 10,
        w: Math.round(w * 10) / 10,
        h: Math.round(h * 10) / 10,
        stamp: opt.stamp,
        color: opt.stampColor,
        // 日期在盖的那一刻定下来，之后存进 标注.json 就不再变（补批前天的作业也不会盖成今天）。
        text: opt.stamp === "date" ? todayStamp() : undefined,
      },
      "盖图章",
      // A 方案（插24）：盖完**不选中** ⇒ 属性条不弹、工具留在印章上，可以一直连盖。
      // 代价是不能立刻拖动微调刚盖的那枚，要改就切「选择」点它（这是他自己选的取向）。
      { select: false },
    );
    // 图章工具不自动切回「选择」：批改时一枚接一枚连着盖，换工具才停。
    return;
  }

  if (tool !== "shape") return;

  if (isSegment(shapeKind)) {
    // 线段/箭头：两个端点就是按下的那点和松手的点，方向照实存进 points。
    // 只点了一下（距离太短）才起一条固定长度的水平线，不再生成 140×90 的默认框。
    const far = Math.hypot(end.x - start.x, end.y - start.y) >= MIN_LINE;
    const p1 = far ? end : { x: start.x + CLICK_LINE_LENGTH, y: start.y };
    const fit = boxAndRelative([start, p1]);
    addObject(
      pageIndex,
      {
        kind: "shape",
        id,
        x: fit.box.x,
        y: fit.box.y,
        w: fit.box.w,
        h: fit.box.h,
        shape: shapeKind,
        stroke: opt.color,
        fill: opt.fill,
        width: opt.width,
        opacity: opt.opacity,
        fillOpacity: opt.fillOpacity,
        points: fit.rel,
      },
      shapeKind === "arrow" ? "画箭头" : "画线段",
    );
    afterShape(pageIndex);
    return;
  }

  // 折线、多边形是逐点单击出来的（commitPolygon.ts 落对象），不走拖框这一路；
  // 万一漏到这儿也不许生成一份写死的图样。
  if (shapeKind === "polyline" || shapeKind === "polygon") return;

  const shapeBox = {
    x: clicked ? start.x : box.x,
    y: clicked ? start.y : box.y,
    w: clicked ? 140 : Math.max(6, box.w),
    h: clicked ? 90 : Math.max(6, box.h),
  };
  addObject(
    pageIndex,
    {
      kind: "shape",
      id,
      x: shapeBox.x,
      y: shapeBox.y,
      w: shapeBox.w,
      h: shapeBox.h,
      shape: shapeKind,
      stroke: opt.color,
      fill: opt.fill,
      width: opt.width,
      opacity: opt.opacity,
      fillOpacity: opt.fillOpacity,
      // 只有矩形有圆角（S38）：0 不写字段，老文件与方角矩形的字节都不变。
      radius: shapeKind === "rect" && opt.radius > 0 ? opt.radius : undefined,
    },
    "画形状",
  );
  afterShape(pageIndex);
}

/**
 * 画完一个形状之后怎么办（S33）。
 *
 * 以前一律切到「选择」并让新对象保持选中 —— 于是每画一个形状，属性条就弹出来一次，
 * 用户的原话是「每次使用形状的时候都会跳出设置，这种交互逻辑是错的」。
 *
 * 现在：形状和笔一样有自己的「锁定」——
 * · 锁定（默认）：还留在形状工具里，连着画下一个；同时取消选中，不弹属性条。
 * · 不锁定：回到默认钢笔。
 * · 没从铅笔盒点过（比如从「⋯」里选形状）：保持原来的行为（切到选择），只不弹属性条。
 */
function afterShape(pageIndex: number): void {
  selectObject(pageIndex, null);
  if (!afterToolUse()) useDoc.getState().setTool("select");
}

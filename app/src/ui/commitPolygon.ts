// 逐点单击的折线 / 多边形：把点下的顶点变成 shape 对象，然后自动切回「进来画形状之前」的那支笔。
// 单独放一个文件，一是 useObjectInput 太长（三百行上限），二是这段逻辑好单独验。
import { makeId } from "../ink/geometry";
import { boxAndRelative } from "../objects/draft";
import type { Point, ShapeKind } from "../objects/types";
import { addObject, selectObject } from "../store/objects";
import { afterToolUse } from "../store/pens";
import { useDoc } from "../store/doc";
import { useObjTool } from "../store/objTool";

const BRUSH = ["pen", "highlighter", "eraser"];

/** 落成对象：多边形天生闭合；折线按 closed 决定首尾是否接上。 */
function commitPoints(pageIndex: number, pts: Point[], shape: ShapeKind, closed: boolean, label: string): void {
  const opt = useObjTool.getState();
  // 闭合折线把首点再存一遍到队尾：points 里首尾重合，和 closed:true 说的是同一件事，
  // 读文件的人一眼能看出来，导出路径的 Z 也正好接在这条边上。
  const list = closed && pts.length > 0 ? [...pts, pts[0]] : pts;
  const { box, rel } = boxAndRelative(list);
  addObject(
    pageIndex,
    {
      kind: "shape",
      id: makeId(),
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      shape,
      stroke: opt.color,
      fill: opt.fill,
      width: opt.width,
      opacity: opt.opacity,
      fillOpacity: opt.fillOpacity,
      points: rel,
      closed: shape === "polyline" ? closed : undefined,
    },
    label,
  );
  // 收完就自动收笔。锁定（S33）→ 还留在形状工具里接着画下一个；不锁定 → 回默认钢笔；
  // 没从铅笔盒点过（从「⋯」里选的形状）→ 保持老行为，回到进形状工具之前那支笔。
  // 顺带取消选中：否则属性条（ObjectTools）会跟着弹出来，就是用户说的「每次用形状都跳出设置」。
  selectObject(pageIndex, null);
  const doc = useDoc.getState();
  if (afterToolUse()) return;
  const back = doc.prevTool;
  doc.setTool(BRUSH.includes(back) ? back : "pen");
}

/** 多边形：点回首点 / 双击 / 回车的都是闭合，走这一路。 */
export function commitPolygon(pageIndex: number, pts: Point[]): void {
  commitPoints(pageIndex, pts, "polygon", true, "画多边形");
}

/** 折线：闭合（点回首点）传 closed=true；双击/回车结束的开口折线传 false。 */
export function commitPolyline(pageIndex: number, pts: Point[], closed: boolean): void {
  commitPoints(pageIndex, pts, "polyline", closed, closed ? "画闭合折线" : "画折线");
}

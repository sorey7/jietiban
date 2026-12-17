// 撤销、重做只有这一条路：铅笔栏那两个按钮和键盘上的控制键 Z 都调这里，
// 不许再各写一份（第十二轮修的 bug 就是键盘那条路自己多了一道闸，按钮能撤、键盘不能）。
import { history, useDoc } from "../store/doc";
import { MSG, useFeedback } from "./feedback";

/** 往外弹一句提示，但只在真的没得撤的时候。 */
function warn(text: string): void {
  useFeedback.getState().toast(text, "warn");
}

/** 换过文档就会走到这里：栈是按文档算的，换了文档，原来那几步就不该再撤。 */
const RESET_UNDO = "换过文档，撤销记录已重置。";
const RESET_REDO = "换过文档，重做记录已重置。";

/** 撤销一步。返回有没有真的撤。 */
export function undoOnce(): boolean {
  if (!history.canUndo()) {
    // 刚换过文档就说清楚「是重置了」，别让用户以为程序没反应（S28-实现2 判据 U2）。
    warn(history.takeResetNotice() ? RESET_UNDO : MSG.noUndo);
    return false;
  }
  useDoc.getState().undo();
  return true;
}

/** 重做一步。 */
export function redoOnce(): boolean {
  if (!history.canRedo()) {
    warn(history.takeResetNotice() ? RESET_REDO : MSG.noRedo);
    return false;
  }
  useDoc.getState().redo();
  return true;
}

/** 按钮上那个「共可撤销 N 步」用这个数。 */
export function undoDepth(): number {
  return history.undoDepth();
}

export function redoDepth(): number {
  return history.redoDepth();
}

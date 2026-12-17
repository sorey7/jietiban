// 页上的笔迹这一组动作：写字、擦、清空本页、拉直、撤销重做。
// 单独放一份是为了让 store/doc.ts 不至于太长；它们只通过传进来的 set/get 改状态。
import { History } from "../ink/history";
import type { Command } from "../ink/history";
import { erasePartial, eraseWhole } from "../ink/eraser";
import { makeId } from "../ink/geometry";
import { isNearlyStraight, straightenPoints } from "../ink/straighten";
import type { Stroke } from "../ink/types";
import type { DocState, Tool } from "./doc";

export interface InkContext {
  get: () => DocState;
  set: (partial: Partial<DocState>) => void;
  applyPage: (page: number, strokes: Stroke[]) => void;
  pushHistory: (label: string, undo: () => void, redo: () => void) => Command;
  history: History;
}

/** 新建一笔的初始数据。压感 1 表示满劲，取点时会再更新。 */
export function newStroke(
  tool: Tool,
  color: string,
  width: number,
  x: number,
  y: number,
  p: number,
  opacity = 1,
): Stroke {
  return {
    id: makeId(),
    tool: tool === "highlighter" ? "highlighter" : "pen",
    color,
    width,
    opacity: Math.min(1, Math.max(0.05, opacity)),
    points: [{ x, y, p }],
    // 下笔的时间，导出的批注清单要用；老笔迹没有这个字段，清单里写「—」。
    at: Date.now(),
  };
}

export function makeInkActions(ctx: InkContext) {
  const { get, set, applyPage, pushHistory, history } = ctx;

  /** 改一页的笔迹并记一条撤销：这一组动作都走这里。 */
  const replacePage = (
    page: number,
    label: string,
    before: Stroke[],
    after: Stroke[],
  ): Command => {
    applyPage(page, after);
    return pushHistory(
      label,
      () => applyPage(page, before),
      () => applyPage(page, after),
    );
  };

  const bump = () => set({ historyTick: get().historyTick + 1, dirty: get().dirty + 1 });

  return {
    addStroke: (page: number, stroke: Stroke) => {
      const before = get().ink[page] ?? [];
      return replacePage(
        page,
        stroke.tool === "highlighter" ? "荧光笔" : "写字",
        before,
        [...before, stroke],
      );
    },

    applyErase: (
      page: number,
      x: number,
      y: number,
      radius: number,
      mode: "whole" | "partial",
    ) => {
      const before = get().ink[page] ?? [];
      const result =
        mode === "whole" ? eraseWhole(before, x, y, radius) : erasePartial(before, x, y, radius);
      if (!result.changed) return false;
      applyPage(page, result.strokes);
      return true;
    },

    commitErase: (page: number, before: Stroke[]) => {
      const after = get().ink[page] ?? [];
      if (before.length === after.length && before.every((s, i) => s.id === after[i]?.id)) return;
      pushHistory(
        "擦除",
        () => applyPage(page, before),
        () => applyPage(page, after),
      );
    },

    undo: () => {
      if (!history.undo()) return;
      bump();
    },

    redo: () => {
      if (!history.redo()) return;
      bump();
    },

    clearPageInk: (page: number) => {
      const before = get().ink[page] ?? [];
      if (before.length === 0) return;
      replacePage(page, "清空本页", before, []);
    },

    /**
     * 改已经画好的一笔（S29：线型、颜色）。整页换一份、记一条撤销，
     * 所以按一次 Ctrl+Z 就回到改之前——不是「改几笔就多几步」。
     * 数值没变就不记（点同一个色块不该在撤销栈里堆空步）。
     */
    restyleStroke: (page: number, id: string, patch: Partial<Stroke>, label = "改笔迹") => {
      const before = get().ink[page] ?? [];
      const index = before.findIndex((s) => s.id === id);
      if (index < 0) return false;
      const current = before[index];
      const changed = Object.entries(patch).some(
        ([key, value]) => (current as unknown as Record<string, unknown>)[key] !== value,
      );
      if (!changed) return false;
      const after = before.slice();
      after[index] = { ...current, ...patch };
      replacePage(page, label, before, after);
      return true;
    },

    tryStraighten: (page: number, id: string, bulge?: number, cmd?: Command) => {
      const before = get().ink[page] ?? [];
      const index = before.findIndex((s) => s.id === id);
      if (index < 0) return false;
      const stroke = before[index];
      // 荧光笔和已经很短的笔画不参与拉直：前者本来就不追求精确，后者拉直也看不出来。
      if (stroke.tool !== "pen") return false;
      if (!isNearlyStraight(stroke.points, bulge)) return false;
      const points = straightenPoints(stroke.points);
      if (points.length >= stroke.points.length) return false;
      const after = before.slice();
      after[index] = { ...stroke, points };
      // 拉直是这一笔的「后处理」，不是老师新做的一步：折进它自己那条「写字」命令，
      // 按一次撤销就该整条线消失。折不进去（那条命令已被撤掉/顶掉）才单独记一步。
      if (cmd && history.amend(cmd, () => applyPage(page, after), "写字")) {
        applyPage(page, after);
        return true;
      }
      replacePage(page, "拉直", before, after);
      return true;
    },
  };
}

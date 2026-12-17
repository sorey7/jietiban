// 套索改页上笔迹的那几个动作（S37）：临时样子、抬手提交、整片删除。
//
// 做法和批注对象（store/objects.ts）完全一样：一次操作记**一条**「改前 / 改后」快照，
// 撤销就是把快照放回去 —— 走的是 ink/history.ts 那一个栈，不另起第二套撤销。
// 所以「移动 5 笔再按一次 Ctrl+Z」是一次全复原，不是撤五步。
//
// 单独放一个文件（不挂进 DocState）是为了**一行都不动 store/doc.ts 的结构**：
// 硬约束里写了「不许改 ink: InkBook 形状、不许改 pageKey = 原件页号」。
import { history, useDoc } from "./doc";
import type { Stroke } from "../ink/types";
import type { ObjBook, PageObject } from "../objects/types";

/** 这一页现在的笔迹（快照）。 */
export function strokesOn(page: number): Stroke[] {
  return useDoc.getState().ink[page] ?? [];
}

function setPageInk(page: number, list: Stroke[]): void {
  useDoc.setState((s) => {
    const ink = { ...s.ink };
    if (list.length === 0) delete ink[page];
    else ink[page] = list;
    // revision 一定要动：墨迹层只认它，不认数组引用。
    return { ink, revision: s.revision + 1 };
  });
}

/** 拖动 / 缩放途中的临时样子：不记撤销、不 +dirty（和批注的 previewObjects 同一条规矩）。 */
export function previewStrokes(page: number, list: Stroke[]): void {
  setPageInk(page, list);
}

/**
 * 手势结束：把「改前」和现在的样子记成一条命令。
 * changed 为 false（按下去没动就松手）不记，免得撤销栈里堆空步。
 */
export function commitStrokes(page: number, before: Stroke[], label: string, changed: boolean): void {
  if (!changed) return;
  const after = strokesOn(page);
  history.push({
    label,
    undo: () => setPageInk(page, before),
    redo: () => setPageInk(page, after),
  });
  useDoc.setState((s) => ({ dirty: s.dirty + 1, historyTick: s.historyTick + 1 }));
}

/** 两页一起换笔迹：只为「跨页移动」这一条命令服务，revision 只加一次。 */
function setBoth(a: number, aList: Stroke[], b: number, bList: Stroke[]): void {
  useDoc.setState((s) => {
    const ink = { ...s.ink };
    if (aList.length === 0) delete ink[a];
    else ink[a] = aList;
    if (bList.length === 0) delete ink[b];
    else ink[b] = bList;
    return { ink, revision: s.revision + 1 };
  });
}

/** 最近一次跨页移动的实测数（验收读它，产品里没人读）。 */
export const lastCross: { value: { from: number; to: number; count: number; ms: number; at: number } | null } = {
  value: null,
};

/**
 * 套索跨页（S37b）：源页拿走这一片、目标页接住，**整件事只记一条撤销命令**。
 *
 * 为什么不能复用 commitStrokes 两次：那是两条命令，Ctrl+Z 一次只回一半
 * （源页的笔迹回来了、目标页还留着副本），正是用户说的「两个半截动作」。
 * 这里把两页的「改前 / 改后」装进同一条命令，撤销一次两页同时回原样。
 */
export function commitCrossPage(
  from: number,
  to: number,
  beforeFrom: Stroke[],
  beforeTo: Stroke[],
  ids: string[],
  label: string,
): void {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const afterFrom = strokesOn(from);
  const afterTo = strokesOn(to);
  history.push({
    label,
    undo: () => setBoth(from, beforeFrom, to, beforeTo),
    redo: () => setBoth(from, afterFrom, to, afterTo),
  });
  useDoc.setState((s) => ({ dirty: s.dirty + 1, historyTick: s.historyTick + 1 }));
  const cost = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
  lastCross.value = { from, to, count: ids.length, ms: Math.round(cost * 100) / 100, at: Date.now() };
}

/** 整片删除圈中的笔迹：一条命令，撤销一次全回来。 */
export function deleteStrokes(page: number, ids: string[]): boolean {
  const before = strokesOn(page);
  const gone = new Set(ids);
  const after = before.filter((one) => !gone.has(one.id));
  if (after.length === before.length) return false;
  setPageInk(page, after);
  history.push({
    label: "删除笔迹",
    undo: () => setPageInk(page, before),
    redo: () => setPageInk(page, after),
  });
  useDoc.setState((s) => ({ dirty: s.dirty + 1, historyTick: s.historyTick + 1 }));
  return true;
}

// ---------------------------------------------------------------------------
// 插21：套索同时圈**形状**（批注对象）。
//
// 为什么要把 ink 和 objects 装进**同一条**命令：
// 分别调 `commitStrokes` 和 `commitObjects` 就是两条命令，Ctrl+Z 一次只回一半
// —— 用户说的「两个半截动作」，S37b 跨页那一班已经踩过一次，这里不能再踩。
// 撤销闭包里同时把这一页的笔迹和对象放回快照即可。
// ---------------------------------------------------------------------------

/** 这一页现在的批注对象（快照）。 */
export function objectsOn(page: number): PageObject[] {
  return useDoc.getState().objects[page] ?? [];
}

/** 只换对象、不动笔迹（改前/改后都由撤销闭包自己带，不依赖调用顺序）。 */
function setPageObjs(page: number, list: PageObject[]): void {
  useDoc.setState((s) => {
    const objects: ObjBook = { ...s.objects };
    if (list.length === 0) delete objects[page];
    else objects[page] = list;
    // 选中的那个对象要是被这一下弄没了，选中也要一起清掉（和 store/objects.ts 的 setPage 同一条规矩）。
    const still = s.selected && s.selected.page === page && list.some((o) => o.id === s.selected?.id);
    return {
      objects,
      revision: s.revision + 1,
      selected: still ? s.selected : s.selected?.page === page ? null : s.selected,
    };
  });
}

/**
 * 混合手势（套索圈住了笔迹 + 形状）：抬手记**一条**命令，
 * 撤销/重做时笔迹和对象一起回。预览期仍然分别 `previewStrokes` / `previewObjects`（都不记撤销）。
 */
export function commitMixed(
  page: number,
  beforeInk: Stroke[],
  beforeObjs: PageObject[],
  label: string,
  changed = true,
): void {
  if (!changed) return;
  const afterInk = strokesOn(page);
  const afterObjs = objectsOn(page);
  history.push({
    label,
    undo: () => {
      setPageInk(page, beforeInk);
      setPageObjs(page, beforeObjs);
    },
    redo: () => {
      setPageInk(page, afterInk);
      setPageObjs(page, afterObjs);
    },
  });
  useDoc.setState((s) => ({ dirty: s.dirty + 1, historyTick: s.historyTick + 1 }));
}

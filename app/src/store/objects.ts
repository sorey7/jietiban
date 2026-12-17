// 批注对象的增删改：全部走 ink/history.ts 的那一条命令栈，不另起一套撤销。
// 做法和笔迹完全一样——一次操作记一条「改前 / 改后」快照，撤销就是把快照放回去。
import type { ObjBook, PageObject } from "../objects/types";
import { boundsOf, isBaked } from "../objects/types";
import { history, useDoc } from "./doc";

export type Selection = { page: number; id: string } | null;

function setPage(page: number, list: PageObject[]): void {
  useDoc.setState((s) => {
    const objects: ObjBook = { ...s.objects };
    if (list.length === 0) delete objects[page];
    else objects[page] = list;
    const stillThere =
      s.selected && s.selected.page === page && list.some((o) => o.id === s.selected?.id);
    return {
      objects,
      revision: s.revision + 1,
      dirty: s.dirty + 1,
      historyTick: s.historyTick + 1,
      selected: stillThere ? s.selected : s.selected?.page === page ? null : s.selected,
    };
  });
}

export function objectsOf(page: number): PageObject[] {
  return useDoc.getState().objects[page] ?? [];
}

/**
 * 新建一个对象，并记一条可撤销的命令。
 *
 * `opts.select === false` 表示「放完不选中」（插24 的图章）：批改时一枚接一枚连着盖，
 * 属性条不跟着弹、工具留在手里。**默认仍然选中**，其余几类对象的行为一个字没变；
 * 想回退就把传参去掉，不影响别处。
 */
export function addObject(page: number, obj: PageObject, label: string, opts?: { select?: boolean }): void {
  const before = objectsOf(page);
  // 记下做这个批注的时间，导出的批注清单要用（老数据没有这个字段，清单里写「—」）。
  const stamped = { ...obj, at: obj.at ?? Date.now() } as PageObject;
  const after = [...before, stamped];
  setPage(page, after);
  history.push({ label, undo: () => setPage(page, before), redo: () => setPage(page, after) });
  if (opts?.select !== false) useDoc.setState({ selected: { page, id: stamped.id } });
  // 换了一个新对象，上一个文本框的「还在刚建的状态」就结束了。
  freshId = null;
}

/**
 * 刚拖出来、还没干别的事的文本框。在它身上写字、调样式都并进「加文本框」那一步，
 * 撤销一次整个框就没了（需求里的「一次拖框算一条撤销」）。
 */
let freshId: string | null = null;

export function markFresh(id: string | null): void {
  freshId = id;
}

export function isFresh(id: string): boolean {
  return freshId === id;
}

/** 把最后一条命令的「改后」换成现在的样子（不新增一步）。 */
function amendObjects(page: number, list: PageObject[], label: string): boolean {
  return history.amendLast(() => setPage(page, list), label);
}

/** 拖动、缩放过程中的临时样子：不记撤销，抬手时再 commit。 */
export function previewObjects(page: number, list: PageObject[]): void {
  useDoc.setState((s) => {
    const objects: ObjBook = { ...s.objects };
    if (list.length === 0) delete objects[page];
    else objects[page] = list;
    return { objects, revision: s.revision + 1 };
  });
}

/** 手势结束：把「改前」和现在的样子记成一条命令。 */
export function commitObjects(page: number, before: PageObject[], label: string, id?: string): void {
  const after = objectsOf(page);
  if (sameList(before, after)) return;
  if (!(id && isFresh(id) && amendObjects(page, after, label))) {
    history.push({ label, undo: () => setPage(page, before), redo: () => setPage(page, after) });
  }
  useDoc.setState((s) => ({ dirty: s.dirty + 1, historyTick: s.historyTick + 1 }));
}

/** 改一个对象的字段（改字号、颜色、文字内容），一条命令。 */
export function updateObject(page: number, id: string, patch: Partial<PageObject>, label: string): void {
  const before = objectsOf(page);
  const index = before.findIndex((o) => o.id === id);
  if (index < 0) return;
  const after = before.slice();
  after[index] = { ...before[index], ...patch } as PageObject;
  setPage(page, after);
  if (!(isFresh(id) && amendObjects(page, after, label))) {
    history.push({ label, undo: () => setPage(page, before), redo: () => setPage(page, after) });
  }
}

export function removeObject(page: number, id: string, label = "删除批注"): void {
  const before = objectsOf(page);
  const after = before.filter((o) => o.id !== id);
  if (after.length === before.length) return;
  setPage(page, after);
  history.push({ label, undo: () => setPage(page, before), redo: () => setPage(page, after) });
  if (useDoc.getState().selected?.id === id) useDoc.setState({ selected: null });
}

/**
 * 压制（S36）：把这个白块并进「纸」里 —— 从此选不中、拖不动、改不了，
 * 屏幕上和纸上都压在 PDF 内容之上、所有笔迹之下（用户 11-19 的原话：「选择矩形，点击压制」）。
 * 走的是现有那一条撤销栈：Ctrl+Z 一次就回到可编辑的普通批注，没有第二套撤销。
 * 只有形状（白块就是矩形）能压制；已经压制过的再点一次什么都不做。
 */
export function bakeObject(page: number, id: string): boolean {
  const obj = objectsOf(page).find((one) => one.id === id);
  if (!obj || obj.kind !== "shape" || obj.baked === true) return false;
  updateObject(page, id, { baked: true } as Partial<PageObject>, "压制进页面");
  // 压下去就不该再有选中框（没法拖动、也没法改），顺手把选中清掉。
  useDoc.setState({ selected: null });
  return true;
}

export function selectObject(page: number, id: string | null): void {
  // 选到别的对象（或点空白）就说明「刚建好」这一段过去了，后面的改动各自记一步。
  if (id !== freshId) freshId = null;
  useDoc.setState({ selected: id ? { page, id } : null });
}

export function selectedObject(): { page: number; obj: PageObject } | null {
  const s = useDoc.getState();
  if (!s.selected) return null;
  const obj = (s.objects[s.selected.page] ?? []).find((o) => o.id === s.selected?.id);
  return obj ? { page: s.selected.page, obj } : null;
}

function sameList(a: PageObject[], b: PageObject[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false;
  }
  return true;
}

/** 命中判断：从最上面一层往下找，先找文字，再找其它，最后才找高亮。压制过的白块当纸，选不中。 */
export function hitObject(page: number, x: number, y: number, pad = 2): PageObject | null {
  const list = objectsOf(page);
  for (let i = list.length - 1; i >= 0; i--) {
    const obj = list[i];
    if (isBaked(obj)) continue;
    const box = boundsOf(obj);
    const loose = obj.kind === "mark" ? pad + 1 : pad;
    if (x >= box.x - loose && x <= box.x + box.w + loose && y >= box.y - loose && y <= box.y + box.h + loose) {
      return obj;
    }
  }
  return null;
}

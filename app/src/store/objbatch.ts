// 整本批注 / 整本笔迹一次改完的公共手法：改一次、只记一条撤销命令。
// 收藏夹和批量粘贴都要用：批量粘贴贴到 11 页，按一次 Ctrl+Z 必须全撤掉，不能变成 11 条。
import type { InkBook } from "../ink/types";
import type { ObjBook, PageObject } from "../objects/types";
import { history, useDoc } from "./doc";

export type Pick = { page: number; id: string } | null;

function bump() {
  useDoc.setState((s) => ({ historyTick: s.historyTick + 1 }));
}

/** 换上另一本批注（不动撤销栈）。 */
export function setObjects(book: ObjBook, pick?: Pick) {
  useDoc.setState((s) => ({
    objects: book,
    selected: pick === undefined ? s.selected : pick,
    revision: s.revision + 1,
    dirty: s.dirty + 1,
  }));
}

/** 整本批注换一遍，并记一条撤销（label 显示在撤销提示里）。 */
export function commitObjects(label: string, before: ObjBook, after: ObjBook, pick?: Pick) {
  setObjects(after, pick);
  history.push({ label, undo: () => setObjects(before), redo: () => setObjects(after) });
  bump();
}

export function setInk(book: InkBook) {
  useDoc.setState((s) => ({ ink: book, revision: s.revision + 1, dirty: s.dirty + 1 }));
}

export function commitInk(label: string, before: InkBook, after: InkBook) {
  setInk(after);
  history.push({ label, undo: () => setInk(before), redo: () => setInk(after) });
  bump();
}

/** 往一页上加一条批注对象（一条撤销）。select 传 false 就不选中它（收藏夹连续放置不弹属性条）。 */
export function addObjectTo(page: number, obj: PageObject, label: string, select = true) {
  const before = useDoc.getState().objects;
  const after: ObjBook = { ...before, [page]: [...(before[page] ?? []), obj] };
  commitObjects(label, before, after, select ? { page, id: obj.id } : undefined);
}

/** 选中对象（右键菜单点了要能看出选的是哪条）。 */
export function selectObject(pick: Pick) {
  useDoc.setState({ selected: pick });
}

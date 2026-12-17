// 视图模式：连续 / 单页 / 双页（S28）。
//
// 排版本身早就有了（CanvasArea 的 rows / shownRows，双页会两页并排），缺的只是入口——
// 设置里那一项「默认视图」以前只在打开文档时读一次，改完对屏幕上的这份卷子毫无反应。
//
// 这里只做一件事：把「换视图」收成一个函数，铅笔栏「⋯」菜单和设置面板都调它，
// 于是两处永远读同一份状态（doc.viewMode），不会出现「菜单说双页、设置说单页」。
import { useDoc, type ViewMode } from "../store/doc";
import { useSettings } from "../store/settings";

export const VIEW_CHOICES: { mode: ViewMode; label: string }[] = [
  { mode: "scroll", label: "连续" },
  { mode: "single", label: "单页" },
  { mode: "double", label: "双页" },
];

export function viewLabel(mode: ViewMode): string {
  return VIEW_CHOICES.find((one) => one.mode === mode)?.label ?? "连续";
}

export function isViewMode(value: unknown): value is ViewMode {
  return value === "scroll" || value === "single" || value === "double";
}

/**
 * 换视图模式。
 *
 * 为什么先 `setViewReady(false)`：重排会让每页在文档流里的位置整个变掉（单页只留一张、
 * 双页两张并排），切换那一瞬间浏览器会发一次 scroll 事件，滚动监听会照着「视口中点」
 * 把 currentPage 改掉——老师切一下视图，页码就从第 5 页跳到第 4 页。
 * 关掉落笔（viewReady 是防写错页的那道保险）之后，CanvasArea 自己会把画面重新摆到当前页，
 * 摆稳了才放行。
 *
 * 顺手把选择记进设置里的「默认视图」，下次打开文档还用这一种——这一项以前是摆设，
 * 现在两个入口写的是同一个值。
 */
export function applyViewMode(mode: ViewMode): void {
  const doc = useDoc.getState();
  if (doc.viewMode !== mode) {
    if (doc.pageCount > 0) doc.setViewReady(false);
    doc.setViewMode(mode);
  }
  const settings = useSettings.getState();
  if (settings.values.defaultView !== mode) settings.setValue("defaultView", mode);
}

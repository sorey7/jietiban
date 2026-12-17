// 颜色区右边的三个按钮：‹ 上一页 ｜ ▦ 页面缩略图 ｜ › 下一页。
// 页码跟着变，首页时 ‹ 置灰禁用、末页时 › 置灰禁用。
// ▦ 打开的是铅笔栏上方那块缩略图面板（第十一轮做的），再点一次收起。
import { useDoc } from "../store/doc";
import { settingBool, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { jumpToPage } from "./viewScroll";

export function TrayPager() {
  const pageCount = useDoc((s) => s.pageCount);
  const currentPage = useDoc((s) => s.currentPage);
  const thumbOpen = useUi((s) => s.thumbOpen);
  const toggleThumb = useUi((s) => s.toggleThumb);
  // 设置里「显示缩略图」关掉时，▦ 变灰：按钮位置不动（第九轮验收过 ‹ ▦ › 的坐标），但按了没反应。
  const thumbsOn = settingBool(useSettings((s) => s.values), "showThumbnails", true);
  if (pageCount <= 0) return null;
  const atFirst = currentPage <= 1;
  const atLast = currentPage >= pageCount;
  return (
    <div className="tray-pager" role="group" aria-label="翻页">
      <button
        type="button"
        className="tray-page-step"
        disabled={atFirst}
        title={atFirst ? "已经是第一页" : "上一页"}
        aria-label="上一页"
        onClick={() => !atFirst && jumpToPage(currentPage - 1)}
      >
        ‹
      </button>
      <span className="tray-sep" />
      <button
        type="button"
        className={`tray-page-step ${thumbOpen ? "is-on" : ""}`}
        title={thumbsOn ? (thumbOpen ? "收起页面缩略图" : "页面缩略图") : "缩略图在设置里关掉了"}
        aria-label="页面缩略图"
        aria-pressed={thumbOpen}
        aria-disabled={!thumbsOn}
        data-thumb-toggle="1"
        onClick={() => thumbsOn && toggleThumb()}
      >
        ▦
      </button>
      <span className="tray-sep" />
      <button
        type="button"
        className="tray-page-step"
        disabled={atLast}
        title={atLast ? "已经是最后一页" : "下一页"}
        aria-label="下一页"
        onClick={() => !atLast && jumpToPage(currentPage + 1)}
      >
        ›
      </button>
    </div>
  );
}

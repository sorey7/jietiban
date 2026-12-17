// 底部原来那条状态栏，第八轮并进了铅笔栏：这里只留两块小东西。
// 一块是「上次保存」的时间（设置里的「显示底部状态栏」管它），
// 一块是诊断信息面板（默认收起，从铅笔栏的「⋯」里叫出来）。
import { useDoc } from "../store/doc";
import { settingBool, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { Icon } from "./icons";
import { saveCurrent } from "./useSave";

function clock(ms: number | null): string {
  if (!ms) return "还没有保存";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 铅笔栏右端那一小段「已保存 12:38:43」。点一下 = 把笔记写进 PDF 文件。 */
export function SaveState() {
  const lastSavedAt = useDoc((s) => s.lastSavedAt);
  const fileDirty = useDoc((s) => s.fileDirty);
  const hasDoc = useDoc((s) => s.id !== null);
  const shown = settingBool(useSettings((s) => s.values), "showStatusBar", true);
  if (!shown || !hasDoc) return null;
  return (
    <button
      type="button"
      className={`tray-saved ${fileDirty ? "is-dirty" : ""}`}
      title={
        fileDirty
          ? "笔记有改动还没写进 PDF 文件，点一下保存"
          : "笔记已经写进 PDF 文件了，点一下再存一次"
      }
      onClick={() => void saveCurrent()}
    >
      <span className="dot" />
      {/* 时间那一段单独包一层：操作栏放到左/右两边时（竖条只有 36px 宽）只留小圆点，
          字省掉，悬停提示里还看得到（见 styles/opsbar.css）。 */}
      <span className="saved-text">{fileDirty ? "未保存" : `已保存 ${clock(lastSavedAt)}`}</span>
    </button>
  );
}

export function Diagnostics() {
  // 默认收起，开关在铅笔栏的「⋯」里；展开会浮在页面上，不挤页面宽度。
  const open = useUi((s) => s.diagOpen);
  const toggleDiag = useUi((s) => s.toggleDiag);
  const zoom = useDoc((s) => s.zoom);
  const pointer = useDoc((s) => s.pointer);
  const currentPage = useDoc((s) => s.currentPage);
  const inkKey = useDoc((s) => s.pageOrder[s.currentPage - 1] ?? 0);
  const strokes = useDoc((s) => s.ink[inkKey]?.length ?? 0);
  const lastSavedAt = useDoc((s) => s.lastSavedAt);

  return (
    <div className={`diag ${open ? "is-open" : ""}`}>
      <button type="button" className="diag-head" onClick={toggleDiag}>
        <span>诊断信息</span>
        <Icon name={open ? "chevron" : "chevronUp"} size={16} />
      </button>
      {open && (
        <dl className="diag-body">
          <div>
            <dt>当前缩放</dt>
            <dd>{Math.round(zoom)}%</dd>
          </div>
          <div>
            <dt>笔尖的页面坐标</dt>
            <dd>{pointer ? `横 ${pointer.x.toFixed(1)}，纵 ${pointer.y.toFixed(1)}` : "把笔移到页面上看看"}</dd>
          </div>
          <div>
            <dt>本页笔迹数</dt>
            <dd>
              第 {currentPage} 页：{strokes} 笔
            </dd>
          </div>
          <div>
            <dt>上次保存时间</dt>
            <dd>{clock(lastSavedAt)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

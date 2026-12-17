// 铅笔栏最右那个「⋯」：整块界面唯一的功能入口，竖排浮在页面上，不挤页面宽度。
// 打开文件、导出 PDF、打印、缩略图、目录、书签、搜索、插入、页面管理、设置。
import { useState } from "react";
import { useDoc } from "../store/doc";
import { useUi } from "../store/ui";
import { useSettings } from "../store/settings";
import { InsertMenu } from "./InsertBar";
import { Icon } from "./icons";
import { jumpToPage } from "./viewScroll";
import { useClipboard } from "../store/clipboard";
import { moveTabToNewWindow } from "../store/tabs";
import { saveCurrent, saveWithInk } from "./useSave";
import { applyViewMode, VIEW_CHOICES, viewLabel } from "./viewMode";
import { LINE_STYLES, lineLabel } from "../ink/linestyle";
import type { StrokeLineStyle } from "../ink/types";

interface Props {
  onClose: () => void;
  onOpenFile: () => void;
  onExport: () => void;
  onSettings: () => void;
}

export function TrayMenu({ onClose, onOpenFile, onExport, onSettings }: Props) {
  const openTab = useUi((s) => s.openTab);
  const toggleThumb = useUi((s) => s.toggleThumb);
  const thumbOpen = useUi((s) => s.thumbOpen);
  const toggleDiag = useUi((s) => s.toggleDiag);
  const openPrint = useUi((s) => s.openPrint);
  const openDocTools = useUi((s) => s.openDocTools);
  const openFavorites = useUi((s) => s.openFavorites);
  const openHistory = useUi((s) => s.openHistory);
  const openBatch = useUi((s) => s.openBatch);
  const clipReady = useClipboard((s) => s.ready);
  const pageCount = useDoc((s) => s.pageCount);
  const currentPage = useDoc((s) => s.currentPage);
  const invertPage = useSettings((s) => s.values.invertPage === true);
  const viewMode = useDoc((s) => s.viewMode);
  const lineStyle = useDoc((s) => s.lineStyle);
  const setValue = useSettings((s) => s.setValue);
  const toggleInvert = () => setValue("invertPage", !invertPage);
  const [insertOpen, setInsertOpen] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [lineOpen, setLineOpen] = useState(false);

  const pick = (fn: () => void) => () => {
    fn();
    onClose();
  };
  const size = useDoc.getState().sizeOfKey(useDoc.getState().pageKeyAt(currentPage - 1));

  // 菜单本体和「插入」子菜单是**兄弟**，不是父子（S25）：
  // .tray-menu 是 overflow-y:auto 的滚动容器，子菜单塞在里面长大了会被裁掉一截，
  // 裁出来的那截正好落在铅笔栏底下 —— 787×535 的小窗口里第一排 chip 就这么点不到。
  // 挪到外面、绝对定位贴菜单内侧，谁的裁切都不受。
  return (
    <>
    <div className="tray-menu" role="menu">
      <button type="button" className="menu-item" onClick={pick(onOpenFile)}>
        <Icon name="open" size={16} /> 打开文件
      </button>
      {/* S15：这一份挪到新窗口去（两个窗口各看一份，不用来回切标签）。
          单份文档时标签条不显示，所以这条得在「⋯」里也有一个入口。 */}
      <button
        type="button"
        className="menu-item"
        data-menu="new-window"
        onClick={pick(() => {
          const id = useDoc.getState().id;
          if (id) void moveTabToNewWindow(id);
        })}
      >
        <Icon name="page" size={16} /> 这一份另开一个窗口看
      </button>
      <button type="button" className="menu-item" onClick={pick(() => void saveCurrent())} data-menu="save">
        <Icon name="check" size={16} /> 保存（Ctrl+S）
      </button>
      <button type="button" className="menu-item" onClick={pick(() => void saveWithInk())} data-menu="save-ink">
        <Icon name="export" size={16} /> 保存一份带笔迹的…
      </button>
      <button type="button" className="menu-item" onClick={pick(onExport)}>
        <Icon name="export" size={16} /> 导出…
      </button>
      <button type="button" className="menu-item" onClick={pick(openPrint)}>
        <Icon name="print" size={16} /> 打印
      </button>
      <button type="button" className={`menu-item ${thumbOpen ? "is-on" : ""}`} onClick={pick(toggleThumb)}>
        <Icon name="thumbnails" size={16} /> 缩略图
      </button>
      {/* 插31：「直尺」已搬进铅笔盒固定格（[data-tray-ruler]），这里不再放入口。 */}
      <button
        type="button"
        className={`menu-item ${viewOpen ? "is-on" : ""}`}
        onClick={() => setViewOpen((v) => !v)}
        data-menu="view"
      >
        <Icon name="thumbnails" size={16} /> 视图：{viewLabel(viewMode)}
        <Icon name="chevron" size={12} className="menu-caret" />
      </button>
      {viewOpen && (
        <div className="menu-sub" data-menu="view-sub">
          <div className="menu-sub-row">
            {VIEW_CHOICES.map((one) => (
              <button
                key={one.mode}
                type="button"
                className={`choice ${viewMode === one.mode ? "is-active" : ""}`}
                data-view={one.mode}
                aria-pressed={viewMode === one.mode}
                onClick={() => {
                  applyViewMode(one.mode);
                  onClose();
                }}
              >
                {viewMode === one.mode ? "✓ " : ""}
                {one.label}
              </button>
            ))}
          </div>
          <div className="menu-sub-note">
            连续一直往下滑，单页一次一张，双页像摊开的书。设置里那一项跟着一起变，下次打开也用这一种。
          </div>
        </div>
      )}
      <button
        type="button"
        className={`menu-item ${lineOpen ? "is-on" : ""}`}
        onClick={() => setLineOpen((v) => !v)}
        data-menu="line"
      >
        <Icon name="pen" size={16} /> 线型：{lineLabel(lineStyle)}
        <Icon name="chevron" size={12} className="menu-caret" />
      </button>
      {lineOpen && (
        <div className="menu-sub" data-menu="line-sub">
          <div className="menu-sub-row">
            {LINE_STYLES.map((one) => (
              <button
                key={one.id}
                type="button"
                className={`choice ${lineStyle === one.id ? "is-active" : ""}`}
                data-line={one.id}
                aria-pressed={lineStyle === one.id}
                onClick={() => {
                  useDoc.getState().setLineStyle(one.id as StrokeLineStyle);
                  onClose();
                }}
              >
                {lineStyle === one.id ? "✓ " : ""}
                {one.label}
              </button>
            ))}
          </div>
          <div className="menu-sub-note">
            定的是「接下来画的笔」：实线一笔到底，虚线隔一段空一段，波浪沿笔迹走正弦，删除线是一条细线划过。
            已经画好的笔迹不动；要改它，用「选择」工具点一下那一笔。
          </div>
        </div>
      )}
      <button type="button" className="menu-item" onClick={pick(() => openTab("outline"))}>
        <Icon name="list" size={16} /> 目录
      </button>
      <button type="button" className="menu-item" onClick={pick(() => openTab("bookmark"))}>
        <Icon name="bookmark" size={16} /> 书签
      </button>
      <button type="button" className="menu-item" onClick={pick(() => openTab("search"))}>
        <Icon name="search" size={16} /> 搜索
      </button>
      <button
        type="button"
        className={`menu-item ${insertOpen ? "is-on" : ""}`}
        onClick={() => setInsertOpen((v) => !v)}
      >
        <Icon name="image" size={16} /> 插入
        <Icon name="chevron" size={12} className="menu-caret" />
      </button>
      <button
        type="button"
        className={`menu-item ${pagesOpen ? "is-on" : ""}`}
        onClick={() => setPagesOpen((v) => !v)}
      >
        <Icon name="page" size={16} /> 页面管理
        <Icon name="chevron" size={12} className="menu-caret" />
      </button>
      {pagesOpen && (
        <div className="menu-sub">
          <div className="menu-sub-note">
            第 {currentPage} 页 / 共 {pageCount} 页
            {size ? `，这页 ${Math.round(size.width)}×${Math.round(size.height)} 点` : ""}
          </div>
          <div className="menu-sub-row">
            <button
              type="button"
              className="choice"
              onClick={() => jumpToPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
            >
              上一页
            </button>
            <button
              type="button"
              className="choice"
              onClick={() => jumpToPage(Math.min(pageCount, currentPage + 1))}
              disabled={currentPage >= pageCount}
            >
              下一页
            </button>
          </div>
          <div className="menu-sub-note">
            删页、调页序、转 90°、复制页都在缩略图面板里（铅笔栏那个 ▦，格子右上角有「转 90°」和「复制」）。
          </div>
        </div>
      )}
      <button type="button" className="menu-item" onClick={pick(openHistory)} data-menu="history">
        <Icon name="check" size={16} /> 历史版本…
      </button>
      <button type="button" className="menu-item" onClick={pick(openDocTools)} data-menu="doc-tools">
        <Icon name="page" size={16} /> 文档工具…
      </button>
      <button type="button" className="menu-item" onClick={pick(openFavorites)} data-menu="favorites">
        <Icon name="bookmark" size={16} /> 收藏夹…
      </button>
      {clipReady && (
        <button type="button" className="menu-item" onClick={pick(openBatch)} data-menu="batch">
          <Icon name="thumbnails" size={16} /> 批量粘贴…
        </button>
      )}
      <button type="button" className={`menu-item ${invertPage ? "is-on" : ""}`} onClick={pick(toggleInvert)} data-menu="invert">
        <Icon name="image" size={16} /> 反色 {invertPage ? "（已开）" : ""}
      </button>
      <button type="button" className="menu-item" onClick={pick(onSettings)}>
        <Icon name="settings" size={16} /> 设置
      </button>
      <button type="button" className="menu-item" onClick={pick(toggleDiag)}>
        <Icon name="list" size={16} /> 诊断信息
      </button>
    </div>
    {insertOpen && <InsertMenu onDone={onClose} />}
    </>
  );
}

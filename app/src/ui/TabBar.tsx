// 窗口顶上那条 28px 的标签栏：每份打开着的文档一个标签。
//
// 为什么放在最顶上：以前标签藏在缩略图面板里，还要「标签数 ≥2」才看得见，
// 等于没有——用户根本不知道还能开第二份。这里常驻，但**只有一份文档时整条不显示**，
// 保证单文档时的界面还是原来那张干净的纸。
//
// 高度固定 28px、`flex: none`：它只会把纸往下推一条身份条的高度，
// 不参与缩放，也不碰任何页面坐标（笔迹按页面坐标存，跟它在屏幕上第几像素无关）。
//
// 拖动为什么把 move/up 挂在整条栏上、而不是每个标签上：`setPointerCapture` 在这套
// WebView2 + React 组合里没生效（实测 pointerup 仍落在指针下面的那个标签上，
// 于是「拖到别处松手」永远收不到 up，顺序不动）。挂在容器上就自然吃到了冒泡；
// 拖出栏外松手时靠一个一次性 window 监听兜底。
import { useEffect, useRef, useState } from "react";
import { pickAndOpen } from "./useOpenDoc";
import { moveTabToNewWindow, requestCloseTab, useTabs } from "../store/tabs";
import { useDoc } from "../store/doc";
import { Icon } from "./icons";

/** 文件名太长就截一段；完整的放在 title 上，鼠标停一下就看得见。 */
function shortName(title: string): string {
  const base = (title || "未命名").replace(/\.pdf$/i, "");
  return base.length > 14 ? `${base.slice(0, 14)}…` : base;
}

interface Press {
  id: string;
  index: number;
  x: number;
  /** 已经拖出 6 像素了没有。没拖出去就当普通点击（切过去）。 */
  moved: boolean;
}

export function TabBar() {
  const tabs = useTabs((s) => s.tabs);
  const activeId = useTabs((s) => s.activeId);
  const livePage = useDoc((s) => s.currentPage);
  const livePages = useDoc((s) => s.pageCount);
  const dirty = useDoc((s) => s.dirty);
  const fileDirty = useDoc((s) => s.fileDirty);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  /** 右键某个标签冒出来的小菜单（S15）：把这一份挪到新窗口去。 */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const press = useRef<Press | null>(null);
  /** 拖动过程中最后一个「落在哪个标签上」，松手时用它决定插到第几位。 */
  const overRef = useRef<number | null>(null);

  // 松手 / 取消都在 window 的捕获段收口：拖到栏外松手也照样能收尾，
  // 而且只在这里处理一次，标签自己不再挂 up，不会重复切或重复排序。
  useEffect(() => {
    const finish = (event: PointerEvent) => {
      const start = press.current;
      press.current = null;
      if (!start) return;
      if (start.moved) {
        const over = overAt(event.clientX, event.clientY) ?? overRef.current ?? start.index;
        overRef.current = null;
        setDrag(null);
        useTabs.getState().reorder(start.id, over);
        return;
      }
      setDrag(null);
      if (start.id !== useTabs.getState().activeId) useTabs.getState().switchTo(start.id);
    };
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", finish, true);
    return () => {
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", finish, true);
    };
    // overAt 只是读 DOM，不需要进依赖；这里只挂一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overAt = (clientX: number, clientY: number): number | null => {
    const node = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const slot = node?.closest<HTMLElement>(".tab-item");
    if (!slot) return null;
    const index = Number(slot.dataset.index ?? "-1");
    return index >= 0 ? index : null;
  };

  const menuTab = menu ? tabs.find((one) => one.id === menu.id) : null;

  // 右键菜单开着时按 Esc 收起来（跟页面右键菜单一个习惯）。
  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  // 只有一份文档时不占地方：单文档的用户不该看见一条空标签栏。
  if (tabs.length < 2) return null;

  return (
    <div
      className="tabbar"
      role="tablist"
      aria-label="打开着的文档"
      data-tabbar="1"
      onPointerMove={(event) => {
        const start = press.current;
        if (!start) return;
        if (!start.moved) {
          if (Math.abs(event.clientX - start.x) < 6) return;
          start.moved = true;
          setDrag({ from: start.index, over: start.index });
        }
        const over = overAt(event.clientX, event.clientY);
        if (over !== null) {
          overRef.current = over;
          setDrag((now) => (now ? { ...now, over } : now));
        }
      }}
    >
      <div className="tabbar-flow">
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          // 当前这份的页码是活的（翻页立刻变）；后面那几份只在切走时记过一次。
          const page = active ? livePage : tab.currentPage;
          const pages = active ? livePages : tab.sizes.length;
          const showDot = active ? fileDirty || dirty > 0 : tab.unsaved;
          return (
            <div
              key={tab.id}
              data-index={index}
              data-tab-id={tab.id}
              className={`tab-item ${active ? "is-active" : ""} ${
                drag?.from === index ? "is-drag" : ""
              } ${drag && drag.over === index && drag.from !== index ? "is-drop" : ""}`}
              title={`${tab.title}　第 ${page} / ${pages} 页`}
              onContextMenu={(event) => {
                // 右键这一份：给它一个「挪到新窗口」的入口（他上课要一边看讲义一边写卷子）。
                event.preventDefault();
                if (drag) return;
                press.current = null;
                setMenu({ id: tab.id, x: event.clientX, y: event.clientY });
              }}
              onPointerDown={(event) => {
                if (event.button === 1) {
                  // 中键：直接关，跟浏览器一个习惯（有没保存的照样要问）。
                  event.preventDefault();
                  requestCloseTab(tab.id);
                  return;
                }
                if (event.button !== 0) return;
                if ((event.target as HTMLElement).closest(".tab-close")) return;
                press.current = { id: tab.id, index, x: event.clientX, moved: false };
                overRef.current = null;
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="tab-name"
                onClick={(event) => {
                  // 键盘/无障碍走这条（鼠标的切换在栏上的 pointerup 里做，免得拖完又切一次）。
                  if (event.detail === 0 && !active) useTabs.getState().switchTo(tab.id);
                }}
              >
                {shortName(tab.title)}
              </button>
              <span className="tab-pages" aria-label={`第 ${page} 页，共 ${pages} 页`}>
                {page}
                <i>/</i>
                {pages}
              </span>
              {showDot && <span className="tab-dot" title="还没写进 PDF" aria-label="未保存" />}
              <button
                type="button"
                className="tab-close"
                aria-label={`关掉 ${tab.title}`}
                title="关掉这份文档"
                onClick={(event) => {
                  event.stopPropagation();
                  requestCloseTab(tab.id);
                }}
              >
                <Icon name="close" size={10} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-add"
        title="打开另一份 PDF（Ctrl+O）"
        aria-label="打开另一份 PDF"
        onPointerDown={() => {
          press.current = null;
        }}
        onClick={() => void pickAndOpen()}
      >
        <Icon name="plus" size={12} />
      </button>
      {menu && menuTab && (
        <>
          <div className="obj-menu-veil" onPointerDown={() => setMenu(null)} onContextMenu={(e) => e.preventDefault()} />
          <div
            className="obj-menu tab-menu"
            style={{ left: menu.x, top: menu.y }}
            role="menu"
            data-tab-menu="1"
          >
            <button
              type="button"
              className="obj-menu-item"
              data-act="new-window"
              title={`把《${menuTab.title}》挪到一个新窗口里，原窗口这一份会关掉（笔迹先存好再挪）`}
              onClick={() => {
                setMenu(null);
                void moveTabToNewWindow(menuTab.id);
              }}
            >
              在新窗口打开这一份
            </button>
            <button
              type="button"
              className="obj-menu-item"
              data-act="close-tab"
              onClick={() => {
                setMenu(null);
                requestCloseTab(menuTab.id);
              }}
            >
              关掉这一份
            </button>
          </div>
        </>
      )}
    </div>
  );
}

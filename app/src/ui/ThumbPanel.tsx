// 铅笔栏上方那块页面缩略图面板：点 ▦ 弹出来，再点 ▦ / 点面板外面 / 按 Esc 收起。
// 缩略图是 pdfjs 现画的真图；删页、拖动调序、转 90°、复制页、插入空白页都进撤销栈，入口就在这一块。
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { renderThumbnail } from "../pdf/document";
import { currentDoc } from "../pdf/session";
import { useDoc } from "../store/doc";
import { settingBool, useSettings } from "../store/settings";
import { requestCloseTab, useTabs } from "../store/tabs";
import { useUi } from "../store/ui";
import { Icon } from "./icons";
import { InsertBlankButton } from "./InsertPageDialog";
import { PageTools } from "./PageTools";
import { jumpToPage } from "./viewScroll";

/** 已经画好的缩略图。键带上文档 id，切文档不会串。 */
const cache = new Map<string, string>();

/** 插16：拖上沿拉出来的面板高度记在这里，重开程序还认（单位 px；没有 = 用样式表里的默认 60vh）。 */
const H_KEY = "jietiban.thumbPanelH";
const MIN_PANEL_H = 240;

function readPanelH(): number | null {
  try {
    const raw = Number(window.localStorage.getItem(H_KEY));
    return Number.isFinite(raw) && raw >= MIN_PANEL_H ? raw : null;
  } catch {
    return null;
  }
}

/** 面板最高能到多少：底边钉在 --tray-h + 8px，上沿再留 8px ⇒ 窗口高 - 铅笔栏 - 16。 */
function maxPanelH(): number {
  const tray = document.querySelector<HTMLElement>(".pen-tray");
  const trayH = tray ? tray.getBoundingClientRect().height : 50;
  return Math.max(MIN_PANEL_H, Math.round(window.innerHeight - trayH - 16));
}

function shortName(title: string): string {
  const base = (title || "未命名").replace(/\.pdf$/i, "");
  return base.length > 12 ? `${base.slice(0, 12)}…` : base;
}

function Thumb({
  docId,
  pageKey,
  display,
  ratio,
  rotation,
  marked,
  hasInk,
}: {
  docId: string;
  pageKey: number;
  display: number;
  ratio: number;
  /** 这一页在屏幕上的显示角度（绝对值），缩略图要跟纸面一致。 */
  rotation: number;
  marked: boolean;
  hasInk: boolean;
}) {
  const key = `${docId}:${pageKey}`;
  /** 复制出来的页（负数键）在 PDF 里没有页，缩略图要按它借的原件页画。 */
  const phys = useDoc((s) => s.physOf(pageKey));
  const [url, setUrl] = useState(() => cache.get(key) ?? "");
  const holder = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setUrl(cache.get(key) ?? "");
  }, [key]);

  useEffect(() => {
    if (url) return;
    const el = holder.current;
    if (!el) return;
    const root = el.closest(".thumb-grid");
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((one) => one.isIntersecting)) return;
        observer.disconnect();
        const doc = currentDoc();
        if (!doc) return;
        void renderThumbnail(doc, phys, 120, rotation as 0 | 90 | 180 | 270)
          .then((result) => {
            if (!result.url) return;
            cache.set(key, result.url);
            setUrl(result.url);
          })
          .catch(() => undefined);
      },
      { root: root ?? null, rootMargin: "320px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [url, phys, pageKey, key, rotation]);

  return (
    <span className="thumb-art-box">
      <button
        ref={holder}
        type="button"
        className="thumb-art"
        aria-label={`第 ${display + 1} 页`}
        style={{ aspectRatio: `1 / ${ratio}` }}
        tabIndex={-1}
      >
        {url ? <img src={url} alt="" draggable={false} /> : <span className="thumb-wait" />}
      </button>
      {marked && hasInk && <span className="thumb-dot" title="这一页写过字" />}
    </span>
  );
}

export function ThumbPanel() {
  const open = useUi((s) => s.thumbOpen);
  const closeThumb = useUi((s) => s.closeThumb);
  const docId = useDoc((s) => s.id);
  const pageCount = useDoc((s) => s.pageCount);
  const currentPage = useDoc((s) => s.currentPage);
  const order = useDoc((s) => s.pageOrder);
  const sizes = useDoc((s) => s.sizes);
  const ink = useDoc((s) => s.ink);
  /**
   * 每页的显示角度。缩略图也必须按它画，否则转完 90° 缩略图还是躺着的。
   * （缓存失效靠下面的 `stamp`：转页会把 layoutTick +1，键跟着换。）
   */
  const rotations = useDoc((s) => s.rotations);
  const aliases = useDoc((s) => s.aliases);
  const vRots = useDoc((s) => s.vRots);
  const stamp = useDoc((s) => s.layoutTick); // 插过页/删过页以后页号会变，缩略图缓存跟着它失效
  const tabs = useTabs((s) => s.tabs);
  const marked = settingBool(useSettings((s) => s.values), "markInkedPages", true);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const flowRef = useRef<HTMLDivElement | null>(null);
  const press = useRef<{ index: number; x: number; y: number } | null>(null);
  const movedRef = useRef(false);
  const [drag, setDrag] = useState<{ from: number; at: number | null } | null>(null);
  /** 插16：用户拖出来的高度（null = 用默认 60vh）。 */
  const [panelH, setPanelH] = useState<number | null>(readPanelH);
  const [gripHot, setGripHot] = useState(false);
  const gripState = useRef<{ y: number; h: number } | null>(null);
  const gripCleanup = useRef<(() => void) | null>(null);
  const gripTapAt = useRef(0);
  // 点面板外面、按 Esc，都能收起来（点 ▦ 自己不算「外面」，那是开关）。
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      // 弹层挂在 body 上、盖在面板上面，点它不算「点面板外面」，否则点确认键那一下会把弹层一起收掉。
      if (target.closest("[data-thumb-toggle], .tray-menu, .modal-mask")) return;
      closeThumb();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeThumb();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, closeThumb]);

  useEffect(() => {
    if (open && flowRef.current) flowRef.current.scrollTop = 0;
    if (!open) {
      setDrag(null);
      press.current = null;
    }
  }, [open]);

  const tiles = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, display) => {
        const pageKey = order[display] ?? display;
        // 复制出来的页（负数键）：尺寸和角度都按它借的那一页 / 它自己那本来算。
        const size = useDoc.getState().sizeOfKey(pageKey);
        return {
          display,
          pageKey,
          ratio: size ? size.height / Math.max(1, size.width) : 1.414,
          rotation: useDoc.getState().rotOfKey(pageKey),
          hasInk: (ink[pageKey]?.length ?? 0) > 0,
        };
      }),
    [pageCount, order, sizes, ink, rotations, aliases, vRots],
  );

  /** 指针落在第几格上（0 开始）。落在格子外就取最近的一格。 */
  const indexAt = useCallback((clientX: number, clientY: number): number | null => {
    const nodes = flowRef.current?.querySelectorAll<HTMLElement>(".thumb-slot");
    if (!nodes || nodes.length === 0) return null;
    let best = 0;
    let bestDist = Infinity;
    nodes.forEach((node, i) => {
      const rect = node.getBoundingClientRect();
      const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    return best;
  }, []);

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (!start) return;
    if (!drag && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
    if (!drag) {
      // 真开始拖了才抢指针，手指滑出面板也不会断。
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // 拿不到就算了，拖到面板外面会断，不影响点击。
      }
    }
    movedRef.current = true;
    setDrag({ from: start.index, at: indexAt(event.clientX, event.clientY) });
  };

  const endDrag = () => {
    const start = press.current;
    press.current = null;
    if (drag && start) {
      const from = drag.from;
      const to = drag.at ?? from;
      if (to !== from && to >= 0) useDoc.getState().movePage(from, to);
    }
    setDrag(null);
    if (movedRef.current) window.setTimeout(() => (movedRef.current = false), 250);
  };

  // 插16：窗口变小了就把记下的高度压回上限，免得面板顶出窗口。
  useEffect(() => {
    const onResize = () => setPanelH((cur) => (cur === null ? null : Math.min(cur, maxPanelH())));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 拖到一半面板被收起时，把 window 上的监听摘干净（否则关掉以后还在收 pointermove）。
  useEffect(() => () => gripCleanup.current?.(), []);

  const resetPanelH = () => {
    try {
      window.localStorage.removeItem(H_KEY);
    } catch {
      // 存不进就算了，本班内照样生效
    }
    setPanelH(null);
  };

  /**
   * 拖上沿改高度（插16）。pointerdown 就吃掉、不再传给「点面板外面就收起」那套。
   * setPointerCapture 在 WebView2 + React 下不生效（本项目老坑，拖标签条时踩过），
   * 所以拖动用 window 捕获段；高度攒成浮点再写，不按整数步进。
   */
  const onGripDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const el = panelRef.current;
    if (!el) return;
    const start = { y: event.clientY, h: el.getBoundingClientRect().height };
    gripState.current = start;
    setGripHot(true);
    const onMove = (ev: PointerEvent) => {
      const state = gripState.current;
      if (!state) return;
      const next = Math.min(maxPanelH(), Math.max(MIN_PANEL_H, state.h + (state.y - ev.clientY)));
      setPanelH(next);
    };
    const finish = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      gripCleanup.current = null;
      gripState.current = null;
      setGripHot(false);
      const h = Math.round(panelRef.current?.getBoundingClientRect().height ?? 0);
      if (!h) return;
      // 没拖动的那一下单击：400ms 内再点一次 = 双击 ⇒ 回到默认高度（不写死高度、不落盘）。
      if (Math.abs(h - start.h) < 1) {
        const now = performance.now();
        if (now - gripTapAt.current < 420) {
          gripTapAt.current = 0;
          resetPanelH();
          return;
        }
        gripTapAt.current = now;
      }
      setPanelH(h);
      try {
        window.localStorage.setItem(H_KEY, String(h));
      } catch {
        // 同上
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    gripCleanup.current = finish;
  };

  if (!open || !docId) return null;
  const canDelete = pageCount > 1;

  return (
    <div
      className="thumb-panel"
      ref={panelRef}
      role="dialog"
      aria-label="页面缩略图"
      style={panelH ? { ["--thumb-h" as string]: `${panelH}px` } : undefined}
    >
      <div
        className={`thumb-grip ${gripHot ? "is-drag" : ""}`}
        title="拖动改高度（双击回默认）"
        onPointerDown={onGripDown}
        onDoubleClick={resetPanelH}
      >
        <span />
      </div>
      {tabs.length >= 2 && (
        <div className="thumb-tabs" role="tablist" aria-label="打开着的文档">
          {tabs.map((tab) => (
            <span key={tab.id} className={`thumb-tab ${tab.id === docId ? "is-active" : ""}`}>
              <button
                type="button"
                role="tab"
                aria-selected={tab.id === docId}
                className="thumb-tab-name"
                title={tab.title}
                onClick={() => useTabs.getState().switchTo(tab.id)}
              >
                {shortName(tab.title)}
              </button>
              <button
                type="button"
                className="thumb-tab-close"
                aria-label={`关掉 ${tab.title}`}
                title="关掉这份文档"
                onClick={() => requestCloseTab(tab.id)}
              >
                <Icon name="close" size={9} />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="thumb-grid">
        <div
          className="thumb-flow"
          ref={flowRef}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            const node = event.target as HTMLElement;
            if (node.closest(".thumb-del")) return;
            const slot = node.closest<HTMLElement>(".thumb-slot");
            if (!slot) return;
            movedRef.current = false;
            press.current = {
              index: Number(slot.dataset.display ?? "0"),
              x: event.clientX,
              y: event.clientY,
            };
            // 这里先不抢指针：抢了以后浏览器会把 click 送到这一层，缩略图上就点不动了。
            // 等真的拖出 6 像素再抢（见 onPointerMove）。
          }}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          {tiles.map((tile) => (
            <div
              key={`${tile.pageKey}-${tile.display}`}
              data-display={tile.display}
              className={`thumb-slot ${currentPage === tile.display + 1 ? "is-current" : ""} ${
                drag?.from === tile.display ? "is-drag" : ""
              } ${drag && drag.at === tile.display ? "is-drop" : ""}`}
              onClick={() => {
                if (movedRef.current) return;
                jumpToPage(tile.display + 1);
                closeThumb();
              }}
            >
              <Thumb
                docId={`${docId}:${stamp}`}
                pageKey={tile.pageKey}
                display={tile.display}
                ratio={tile.ratio}
                rotation={tile.rotation}
                marked={marked}
                hasInk={tile.hasInk}
              />
              <button
                type="button"
                className="thumb-del"
                title={canDelete ? `删掉第 ${tile.display + 1} 页` : "只剩一页了，不能删"}
                aria-label={`删掉第 ${tile.display + 1} 页`}
                disabled={!canDelete}
                onClick={(event) => {
                  event.stopPropagation();
                  if (canDelete) useDoc.getState().removePageAt(tile.display);
                }}
              >
                <Icon name="close" size={9} />
              </button>
              <span className="thumb-index">{tile.display + 1}</span>
              <PageTools display={tile.display} />
            </div>
          ))}
        </div>
      </div>
      <div className="thumb-foot">
        共 {pageCount} 页 · 当前第 {currentPage} 页
        <InsertBlankButton />
      </div>
    </div>
  );
}

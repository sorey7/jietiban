// 画布区域：滚动、适应宽度、缩放、按视图模式摆放页面。
// 页面的顺序由 store 里的 pageOrder 决定（删页、拖动调序改的就是它）。
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CSS_PER_POINT } from "../ink/coords";
import { useDoc } from "../store/doc";
import { PageStage, usePageGap } from "./PageStage";
import { pinchView } from "./pinchView";
import { installRightDragPan } from "./rightDragPan";
import { centeredPage, settleView, viewClock } from "./viewScroll";

export function CanvasArea() {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const docId = useDoc((s) => s.id);
  const pageCount = useDoc((s) => s.pageCount);
  const order = useDoc((s) => s.pageOrder);
  const sizes = useDoc((s) => s.sizes);
  const currentPage = useDoc((s) => s.currentPage);
  const viewMode = useDoc((s) => s.viewMode);
  const fitMode = useDoc((s) => s.fitMode);
  const layoutTick = useDoc((s) => s.layoutTick);
  const setZoom = useDoc((s) => s.setZoom);
  const zoom = useDoc((s) => s.zoom);
  const gap = usePageGap();

  // 适应宽度、适应页面：窗口一改或者换页就重新算一次。
  useEffect(() => {
    if (fitMode === "free") return;
    const el = scrollRef.current;
    if (!el || sizes.length === 0) return;
    const compute = () => {
      const page = useDoc.getState().sizeOfKey(order[Math.min(Math.max(currentPage - 1, 0), order.length - 1)]);
      if (!page || el.clientWidth < 80) return;
      const availW = el.clientWidth - 72;
      const availH = el.clientHeight - 72;
      const byWidth = availW / page.width / CSS_PER_POINT * 100;
      const byHeight = availH / page.height / CSS_PER_POINT * 100;
      const percent = fitMode === "page" ? Math.min(byWidth, byHeight) : byWidth;
      setZoom(percent, fitMode);
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fitMode, sizes, order, currentPage, setZoom]);

  // 打开文档 / 换页序 / 删页 / 换视图模式之后：把画面真的摆到当前页上，摆好之前不收落笔。
  // 一帧摆不准（缩放是上面那个 effect 异步算出来的），所以让它多摆几帧。
  // 换视图模式（S28）也走这条路：单页只留一张、双页两张并排，页面在文档流里的位置整个变了，
  // 不重摆的话屏幕会停在一个「哪页都不是」的位置，滚动监听还会顺手把页码改掉。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || pageCount === 0) return;
    const target = useDoc.getState().currentPage;
    const stop = settleView(el, target);
    return stop;
  }, [pageCount, layoutTick, order, viewMode]);

  // 按住 Ctrl 滚轮缩放；不按的时候照常上下滚动。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const doc = useDoc.getState();
      doc.setZoom(doc.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), "free");
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // 右键按住拖动 = 平移页面（插4）。只挂在画布滚动容器上，不动任何一处的右键菜单。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    return installRightDragPan(el);
  }, []);

  // 滚到哪一页，状态栏和自动保存就跟到哪一页。
  // 摆页面的时候（viewReady 还是假的）不听滚动事件，免得自己把自己挤歪。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        if (!useDoc.getState().viewReady) return;
        // 刚摆好的那一下还会再收到一次滚动事件，那不是老师滚的，忽略。
        if (performance.now() - viewClock.settledAt < 260) return;
        const best = centeredPage(el);
        if (useDoc.getState().currentPage !== best) useDoc.getState().setCurrentPage(best);
      });
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // 缩放时把视口中点钉在「同一个文档位置」上。
  // 不钉的话：放大后页面变高，scrollTop 还是原来那个像素值，画面就滑到更靠前的页；
  // 实测 140%→245% 时画面从第 156 页滑到第 90 页，状态栏也跟着改口，老师当场就懵了。
  const anchorRef = useRef<{ page: number; frac: number; y: number } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const capture = () => {
      const y = el.clientHeight / 2;
      const docY = el.scrollTop + y;
      let bestNode: HTMLElement | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      el.querySelectorAll<HTMLElement>(".page-shell").forEach((node) => {
        const top = node.offsetTop;
        const height = node.offsetHeight;
        const distance = docY < top ? top - docY : docY > top + height ? docY - (top + height) : 0;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestNode = node;
        }
      });
      const node = bestNode as HTMLElement | null;
      if (!node) return;
      const height = node.offsetHeight || 1;
      anchorRef.current = {
        page: Number(node.dataset.page ?? "1"),
        frac: (docY - node.offsetTop) / height,
        y,
      };
    };
    capture();
    el.addEventListener("scroll", capture, { passive: true });
    return () => el.removeEventListener("scroll", capture);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    const raf = window.requestAnimationFrame(() => {
      // 双指缩放刚提交过：位置已经按手指中点钉好了，这儿再按「视口中点」摆一次会把中点推走
      if (performance.now() - pinchView.settledAt < 120) return;
      const node = el.querySelector<HTMLElement>(`.page-shell[data-page="${anchor.page}"]`);
      if (!node) return;
      el.scrollTop = node.offsetTop + anchor.frac * node.offsetHeight - anchor.y;
      // 这次滚动是我自己摆的，别让它把页码改掉。
      viewClock.settledAt = performance.now();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [zoom]);

  /**
   * 双指缩放的提交（S23）：手势里只改 CSS transform，松手才改真实 zoom。
   * 这里必须在 layout effect 里做——React 刚把新尺寸写进 DOM、浏览器还没出图，
   * 此刻改滚动位置＋撤 transform，画面是「一帧内从手势层接到真实层」，看不到跳。
   * 放到 useEffect 或 rAF 里都会先闪一帧旧倍率。
   */
  useLayoutEffect(() => {
    const p = pinchView.pending;
    if (!p) return;
    pinchView.pending = null;
    p.el.style.transform = "";
    const el = scrollRef.current;
    if (el) {
      // 内容原点不在 (0,0)：`.canvas-scroll` 有 padding-top: 28px。
      // 锚点（内容坐标）乘完新倍率后要加回 padding，才是它在滚动内容里的位置。
      el.scrollLeft = p.padX + p.anchorX * p.k - (p.mid.x - p.view.left);
      el.scrollTop = p.padY + p.anchorY * p.k - (p.mid.y - p.view.top);
      // 这次滚动是缩放的副产物，别让滚动监听把页码改掉（11-15 的成果）
      viewClock.settledAt = performance.now();
    }
    pinchView.settledAt = performance.now();
  }, [zoom]);

  const rows = useMemo(() => {
    const all = Array.from({ length: pageCount }, (_, i) => i);
    if (viewMode !== "double") return all.map((i) => [i]);
    const paired: number[][] = [];
    for (let i = 0; i < all.length; i += 2) paired.push(all.slice(i, i + 2));
    return paired;
  }, [pageCount, viewMode]);

  const shownRows = useMemo(() => {
    if (viewMode === "scroll") return rows;
    if (viewMode === "double") {
      const index = Math.floor((currentPage - 1) / 2);
      return rows[index] ? [rows[index]] : [];
    }
    return rows[currentPage - 1] ? [rows[currentPage - 1]] : [];
  }, [rows, viewMode, currentPage]);

  return (
    <div className="canvas-scroll" ref={scrollRef}>
      <div className="canvas-pages">
        {shownRows.map((row) => (
          <div className="page-row" key={row.join("-")}>
            {row.map((display) => {
              const key = order[display] ?? display;
              // 复制出来的页（负数键）没有自己的尺寸表，要按它借的原件页算。
              const size = useDoc.getState().sizeOfKey(key);
              if (!size) return null;
              return (
                <PageStage
                  key={`${docId ?? ""}-${key}-${display}`}
                  pageKey={key}
                  displayIndex={display}
                  widthPt={size.width}
                  heightPt={size.height}
                  scrollRef={scrollRef}
                  pageGap={rows.length > 1 && viewMode === "scroll" ? gap : 0}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

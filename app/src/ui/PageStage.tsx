// 一页的四层：PDF 位图（只渲染一次）、墨迹层（按缩放重画）、文字层（框选文字用）、事件层。
// 批注对象（文字框、便签、引线、形状、图片、高亮）画在墨迹层里，选中框单独一层。
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canvasPixels, scaleFromZoom } from "../ink/coords";
import { LiveInk } from "../ink/liveInk";
import { renderInk } from "../ink/render";
import { StrokeCache } from "../ink/strokeCache";
import type { Stroke } from "../ink/types";
import { onImageReady } from "../objects/images";
import type { PageObject } from "../objects/types";
import { currentDoc } from "../pdf/session";
import { renderPageToBitmap } from "../pdf/document";
import { OBJECT_TOOLS, useDoc } from "../store/doc";
import { hitObject, selectObject } from "../store/objects";
import { strokeAt } from "../ink/hit";
import { inkStyleFromSettings, settingBool, settingNumber, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { inkDpr, useInkInput } from "./useInkInput";
import { useObjectInput } from "./useObjectInput";
import { useTouchGesture } from "./useTouchGesture";
import { ObjectLayer } from "./ObjectLayer";
import { InkSelFrame } from "./InkSelFrame";
import { LassoLayer } from "./LassoLayer";
import { PageText } from "./PageText";
import { RulerLayer } from "./RulerLayer";
import { FavGhostLayer } from "./FavGhostLayer";
import { useFavHover } from "../store/favHover";
import { useFavorites } from "../store/favorites";
import { SearchMarks } from "./SearchMarks";

const EMPTY: Stroke[] = [];
const EMPTY_OBJ: PageObject[] = [];

interface Props {
  /** 原件里的第几页（0 开始）。笔迹、批注、PDF 渲染都用它，所以挪动页序不会串。 */
  pageKey: number;
  /** 屏幕上第几张（0 开始）。只用来显示页码。 */
  displayIndex: number;
  widthPt: number;
  heightPt: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  pageGap: number;
}

export function PageStage({ pageKey, displayIndex, widthPt, heightPt, scrollRef, pageGap }: Props) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  /** 事件层自己。指针捕获必须落在这一层，不能落在外层壳上——见 useInkInput。 */
  const eventsRef = useRef<HTMLDivElement | null>(null);
  const pdfRef = useRef<HTMLCanvasElement | null>(null);
  const inkRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef<Stroke | null>(null);
  /** 正在写的这一笔单独一层：事件一到就同步画（S21，见 ink/liveInk.ts）。 */
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveLayerRef = useRef<LiveInk | null>(null);
  if (!liveLayerRef.current) liveLayerRef.current = new LiveInk();
  const rafRef = useRef(0);
  /** 已提交笔迹的离屏缓存：每帧只贴图，不再逐笔重拟合（见 ink/strokeCache.ts）。 */
  const cacheRef = useRef<StrokeCache | null>(null);
  if (!cacheRef.current) cacheRef.current = new StrokeCache();
  /** 已经画好的倍率，换了倍率就必须重画；离开视野时清空，回来重画。 */
  const renderedRef = useRef("");
  /** 每次要重画都换一个号，先回来的旧结果直接丢掉。 */
  const renderSeqRef = useRef(0);
  const [visible, setVisible] = useState(false);
  const [dpr] = useState(inkDpr);

  const zoom = useDoc((s) => s.zoom);
  const tool = useDoc((s) => s.tool);
  /**
   * 当前是「哪一份文档」。底图缓存的键里必须带上它：
   * 两份页尺寸相同的卷子，只按倍率和反色做键时切过去还是上一份的图（用户会以为字写到别的页上了）。
   */
  const docId = useDoc((s) => s.id);
  /**
   * 这一页在屏幕上要显示成多少度。页面框的宽高（sizes）会跟着它换，
   * 底图也必须按同一个角度渲染，否则「纸转了、字没转」（2026-11-22 用户反馈）。
   */
  /**
   * 复制出来的页（负数键）在 PDF 里没有对应的页：底图按它借的原件页去取，
   * 角度读它自己那本（vRots）。原件页就是它自己。
   */
  const physKey = useDoc((s) => s.physOf(pageKey));
  const rotation = useDoc((s) => s.rotOfKey(pageKey));
  const strokes = useDoc((s) => s.ink[pageKey] ?? EMPTY);
  const objects = useDoc((s) => s.objects[pageKey] ?? EMPTY_OBJ);
  const editingId = useUi((s) => s.editingId);
  const values = useSettings((s) => s.values);
  const style = useMemo(() => inkStyleFromSettings(values), [values]);
  /** 页面反色：只影响屏幕上的两层面布，导出的 PDF 还是原色。 */
  const invert = settingBool(values, "invertPage", false);
  // 活笔层的颜色/反色跟着当前设置走：改设置立刻生效，不用等下一页。
  liveLayerRef.current.setStyle(style, invert, settingBool(values, "inkPredict", true));
  const objectMode = OBJECT_TOOLS.includes(tool);

  const scale = scaleFromZoom(zoom);
  const cssW = Math.max(1, Math.round(widthPt * scale));
  const cssH = Math.max(1, Math.round(heightPt * scale));
  const devW = canvasPixels(widthPt, { scale, dpr });
  const devH = canvasPixels(heightPt, { scale, dpr });

  // 只在离窗口不远时才真正挂画布，九十页的卷子也不会吃掉几个 G 内存。
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    const root = scrollRef.current;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setVisible(entry.isIntersecting);
      },
      { root: root ?? null, rootMargin: "900px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [scrollRef]);

  // PDF 位图：先画到离屏画布，画完再一次性换上。
  // 注意：一律「倍率变了就重画」，不能因为「差得不多」就跳过——
  // 跳过的时候画布已经被改成新尺寸（一改尺寸内容就没了），结果是整页空白。
  useEffect(() => {
    if (!visible) {
      // 画布被卸载了，内容跟着没了，回来必须重画。
      renderedRef.current = "";
      // 离屏缓存也一并作废，省得占着几兆内存不放。
      cacheRef.current?.clear();
      return;
    }
    const doc = currentDoc();
    if (!doc || !pdfRef.current) return;
    // 一个点画多少设备像素，封顶 6（再高内存吃不消）并且整页不超过 2400 万像素。
    const area = Math.max(1, widthPt * heightPt);
    const pxPerPt = Math.min(scale * dpr, 6, Math.sqrt(24e6 / area));
    const key = `${docId ?? ""}|${pxPerPt.toFixed(2)}|${invert ? "in" : "out"}|${rotation}`;
    if (renderedRef.current === key) return;
    const seq = ++renderSeqRef.current;
    const timer = window.setTimeout(
      () => {
        void renderPageToBitmap(doc, physKey, pxPerPt, dpr, invert, rotation)
          .then((bitmap) => {
            const canvas = pdfRef.current;
            if (seq !== renderSeqRef.current || !canvas) return;
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(bitmap, 0, 0);
            renderedRef.current = key;
          })
          .catch(() => undefined);
      },
      renderedRef.current ? 180 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [visible, physKey, pageKey, scale, dpr, widthPt, heightPt, invert, docId, rotation]);

  const paint = useCallback(() => {
    const ctx = inkRef.current?.getContext("2d");
    if (!ctx) return;
    const live = liveLayerRef.current;
    // 活笔层能用时，ink 层就不再画这一笔：同一笔画两遍会让荧光笔变深。
    const liveReady = live?.ready === true;
    renderInk(
      ctx,
      strokes,
      { scale, dpr },
      {
        style,
        live: liveReady ? null : liveRef.current,
        dim: tool === "eraser",
        invert,
        objects,
        editingId,
        cache: cacheRef.current,
      },
    );
    // ink 层画完了，这时候收掉活笔层才不会闪。
    live?.afterPaint();
  }, [strokes, objects, editingId, scale, dpr, style, tool, invert]);

  /**
   * 排队的那次重绘一定要用「最新的」paint。
   * 否则落笔途中排队的 rAF 会在提交之后才跑，用的还是提交前的空笔迹，
   * 于是把刚画好的线又清掉——表现就是「有时画得出来，有时画不出来」。
   */
  const paintRef = useRef(paint);
  useLayoutEffect(() => {
    paintRef.current = paint;
    paint();
  }, [paint, devW, devH, visible]);

  const schedulePaint = useCallback(() => {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      paintRef.current();
    });
  }, []);

  // 图片是异步读进来的，读好一张就重画一次。
  useEffect(() => onImageReady(schedulePaint), [schedulePaint]);

  const input = useInkInput(
    pageKey,
    { shellRef, eventsRef, cursorRef, liveRef, liveLayer: liveLayerRef, scrollRef },
    schedulePaint,
  );
  const objectInput = useObjectInput(pageKey, shellRef, eventsRef);

  const drawing = !objectMode || tool === "mark";
  /** 这一页的事件处理是不是「摆批注」那一路（选择/形状/文字/便签/图章…，不含荧光笔标记）。 */
  const objectHandling = objectMode && tool !== "mark";
  const handlers = objectHandling ? objectInput.handlers : input;

  /**
   * 对象工具（选择/形状/文字/便签/图章…）下的手指手势（S30）。
   *
   * 这些工具下事件处理换成 useObjectInput，它明确不接 touch（`pointerType === "touch"` 直接 return），
   * 而 `.page-shell` 上挂着 `touch-action: none`（对象控制点要能拖，第 31 行注释写了为什么），
   * 浏览器的原生滚动也一并关掉了 —— 于是手指按在纸面上滑，一点反应都没有。
   * 用户 2026-11-19 在 Surface 上的原话：画完矩形、点空白取消选中之后翻不动页，只有点一下「笔」才恢复。
   *
   * 补一条只在「对象工具」下挂的手势（笔工具那一路仍由 useInkInput 自己管，两条路不会同时吃一根手指）。
   * 只认「纸面本身」：批注选中框、控制点、直尺各有自己的拖动，别和它们抢同一根手指。
   */
  const paperTouch = useTouchGesture({ scrollRef, cancelStroke: () => {} });
  const paperTouching = objectHandling;
  /** 起手是不是落在「纸面本身」上（批注框、控制点、直尺不算）。 */
  const onPaper = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    return (
      t === shellRef.current ||
      t.classList.contains("obj-layer") ||
      t.classList.contains("layer-events") ||
      t.classList.contains("layer-ink")
    );
  };
  const paperDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!paperTouching || e.pointerType !== "touch" || !onPaper(e)) return;
    // 这里的 sincePenMs 没有意义（对象工具下不会有笔正在写），给个大数让「刚写完的手掌」那条规则不误伤。
    paperTouch.down(e, 9999);
  };
  const paperMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!paperTouching || e.pointerType !== "touch") return;
    paperTouch.move(e);
  };

  const showCursor = settingBool(values, "penCursor", true) && tool !== "eraser" && tool !== "lasso" && drawing;
  const penWidth =
    tool === "highlighter" ? useDoc.getState().highlighterWidth : useDoc.getState().width;
  const cursorSize = Math.max(6, penWidth * scale);

  /**
   * 收藏夹悬在笔尖（插32）：捕获段优先于 `.layer-events` 的落笔处理。
   * 左键落在纸内 = 放下（左上角=指针点），右键 = 取消悬停（吞掉这一趟的右键菜单，不弹页面菜单）。
   */
  const swallowFavMenuRef = useRef(0);
  const onShellPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const hover = useFavHover.getState().itemId;
    if (!hover) return;
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      swallowFavMenuRef.current = performance.now();
      useFavHover.getState().end();
      return;
    }
    if (e.button !== 0) return;
    const rect = shellRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (e.clientX - rect.left) / scale;
    const py = (e.clientY - rect.top) / scale;
    if (px < 0 || py < 0 || px > widthPt || py > heightPt) return;
    e.preventDefault();
    e.stopPropagation();
    void useFavorites.getState().placeAt(hover, pageKey, px, py);
  };
  const onShellContextMenuCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (swallowFavMenuRef.current && performance.now() - swallowFavMenuRef.current < 500) {
      swallowFavMenuRef.current = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (useFavHover.getState().itemId) {
      e.preventDefault();
      e.stopPropagation();
      useFavHover.getState().end();
    }
  };

  return (
    <div
      ref={shellRef}
      data-page={displayIndex + 1}
      data-key={pageKey}
      className={invert ? "page-shell is-inverted" : "page-shell"}
      style={{ width: cssW, height: cssH, marginBottom: pageGap }}
      // 手指手势兜底（S30）：事件层换了人，纸面上的单指平移不能跟着丢。
      // 起手按纸面才吃（见 paperDown），抬手一律交回去，免得上一次的手指头留在表里。
      onPointerDown={paperDown}
      onPointerDownCapture={onShellPointerDownCapture}
      onContextMenuCapture={onShellContextMenuCapture}
      onPointerMove={paperMove}
      onPointerUp={paperTouch.up}
      onPointerCancel={paperTouch.up}
      /**
       * 右键纸面 = 页面菜单（S35）：复制这一页（新页不带手写）、转 90°。
       * 插33：这里同时是**统一的右键命中入口**，不挑当前工具（不靠 ObjectLayer 的 pointer-events）。
       * 先看批注对象（hitObject 跳过 baked 白块），再看手写笔迹（strokeAt），都不是才走页面菜单。
       * 命中后带显式 target 弹对象菜单：选择工具下顺手选中（对象/笔迹两块选中互斥），
       * 非选择工具下只弹菜单、不切选中、不弹属性条（不打断手里的笔，也不触发 InkProps 清 inkSel）。
       */
      onContextMenu={(e) => {
        const rect = shellRef.current?.getBoundingClientRect();
        if (rect) {
          const px = (e.clientX - rect.left) / scale;
          const py = (e.clientY - rect.top) / scale;
          const hit = hitObject(pageKey, px, py);
          const stroke = hit ? null : strokeAt(useDoc.getState().ink[pageKey] ?? EMPTY, px, py);
          if (hit || stroke) {
            e.preventDefault();
            e.stopPropagation();
            if (useDoc.getState().tool === "select") {
              if (hit) {
                selectObject(pageKey, hit.id);
                useUi.getState().selectInk(null, null);
              } else if (stroke) {
                useDoc.setState({ selected: null });
                useUi.getState().selectInk(pageKey, stroke.id);
              }
            }
            useUi.getState().openObjMenu({
              x: e.clientX,
              y: e.clientY,
              target: hit
                ? { page: pageKey, kind: "object", id: hit.id }
                : { page: pageKey, kind: "stroke", id: stroke!.id },
            });
            return;
          }
        }
        e.preventDefault();
        const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 226));
        const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 96));
        useUi.getState().openPageMenu({ x, y, display: displayIndex });
      }}
    >
      {visible && (
        <>
          {/* 这张画布的像素尺寸由渲染函数自己设：交给 React 设，一改尺寸内容就被清空。 */}
          <canvas ref={pdfRef} className="layer layer-pdf" style={{ width: cssW, height: cssH }} />
          <canvas
            ref={inkRef}
            className="layer layer-ink"
            style={{ width: cssW, height: cssH }}
            width={devW}
            height={devH}
          />
          {/* 正在写的这一笔自己一层：只画新增的一段，抬手后由 ink 层接管（S21）。 */}
          <canvas
            ref={(el) => {
              liveCanvasRef.current = el;
              liveLayerRef.current?.attach(el);
            }}
            className="layer layer-live"
            style={{ width: cssW, height: cssH }}
            width={devW}
            height={devH}
          />
        </>
      )}
      {!visible && <div className="layer layer-placeholder" />}
      {visible && <PageText pageIndex={pageKey} scale={scale} />}
      <SearchMarks pageIndex={pageKey} scale={scale} />
      <div
        ref={eventsRef}
        className={`layer layer-events ${tool === "mark" ? "is-marking" : ""}`}
        onPointerDown={handlers.onPointerDown}
        onPointerMove={handlers.onPointerMove}
        onPointerUp={handlers.onPointerUp}
        onPointerCancel={handlers.onPointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        onPointerLeave={() => useDoc.getState().setPointer(null)}
      >
        {showCursor && (
          <div
            ref={cursorRef}
            className="pen-cursor"
            style={{ width: cursorSize, height: cursorSize }}
          />
        )}
      </div>
      {visible && (
        <ObjectLayer
          pageIndex={pageKey}
          scale={scale}
          draft={objectInput.draft}
          draftPath={objectInput.draftPath}
        />
      )}
      {/* 单笔选中（插13-班1）：只读 inkSel 的一层虚线框，压在墨迹之上、不接事件、不进导出。 */}
      {/* 单笔选中（插13-班1）：只读 inkSel 的一层虚线框，压在墨迹之上、不接事件、不进导出。 */}
      <InkSelFrame pageKey={pageKey} scale={scale} strokes={strokes} />
      {/* 套索（S37）：压在事件层之上，只在套索工具下接事件；别的工具下不挡一笔。 */}
      <LassoLayer pageKey={pageKey} scale={scale} />
      {/* 直尺：只画在它锚定的那一页上，压在事件层之上才拖得动。 */}
      <RulerLayer pageKey={pageKey} scale={scale} />
      {/* 收藏夹悬在笔尖（插32）：只读 favHover 的幽灵，不接事件（指针/点击由壳与 window 监听处理）。 */}
      <FavGhostLayer pageKey={pageKey} scale={scale} shellRef={shellRef} />
      <div className="page-number">{displayIndex + 1}</div>
    </div>
  );
}

/** 用设置里的「页面间距」，让外面的列表和页面保持一致。 */
export function usePageGap(): number {
  const values = useSettings((s) => s.values);
  return settingNumber(values, "pageGap", 24);
}

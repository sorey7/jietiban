// 触屏手势：单指平移、双指缩放，掌托按「接触面积」忽略，落笔只认笔。
//
// 为什么单独一个文件：useInkInput.ts 已经贴着 300 行天花板，而这套手势和
// 「怎么把点变成墨迹」是两件事，分开也更好读。
//
// 三条和需求一一对应的规矩：
// 1. 接触面积超过 PALM_AREA（CSS 像素²）就当手掌压上来了 —— 连平移都不做，直接忽略。
// 2. 设置里「触屏只认笔」开着（默认）时，手指永远不会画出线，只平移；
//    关掉以后单指也能写，但两根手指上来时先把已经起的那一笔整个丢掉（不留半条线），再进缩放。
// 3. 鼠标完全不走这里（useInkInput 只把 pointerType === "touch" 丢进来），桌面用户开箱即用。
import { useEffect, useRef } from "react";
import { useDoc } from "../store/doc";
import { useSettings } from "../store/settings";
import { pinchView } from "./pinchView";

/**
 * 手掌的接触面积阈值（CSS 像素²）。
 * 手指一般 30×30～45×45（900～2000），一掌上来至少 60×60 起步。
 * 原来写 2500，在 Surface 这种高倍屏上正常手指报出来的包围盒就能顶到 2500+，
 * 结果「一根手指按下去当作掌托直接丢掉」——双指缩放时灵时不灵有一半是这个原因
 * （2026-11-15 用户在 Surface 上实测）。放宽到 9000，掌托照样能挡住。
 */
export const PALM_AREA = 9000;

/**
 * 单指甩动惯性（S32-b）。
 * 以前的写法抬手就停，页面走多远完全取决于手指最后停在哪儿 ——
 * 想让一页往下翻半屏，只能一直贴着屏幕推，推快了松手就断在半路。
 * 现在按抬起瞬间的速度接着走，速度按时间常数 TAU 指数衰减。
 * 行进距离 ≈ v0 × TAU，与初速成正比 ⇒ 初速两倍、距离两倍（判据 1.6～2.4 倍就是这么来的）。
 */
const FLING_TAU = 220; // 速度衰减时间常数（ms）
const FLING_MIN = 0.35; // 抬手速度低于 0.35px/ms（350px/s）当停手，不甩
const FLING_MAX = 9; // 起步速度封顶（px/ms），免得一甩飞出去几十页
const FLING_STOP = 0.02; // 衰减到这个速度就收工
/** 估抬手速度只看最后这么长一段（ms）：手指先慢后快时，别被前面那段拖平。 */
const VEL_WINDOW = 90;

/**
 * 惯性的运行状态放模块级，不放 ref。
 * 页面上同时挂着两个手势层（useInkInput 的纸面层、PageStage 的对象层，按工具二选一），
 * 各自一份 ref 的话，一层甩出去、另一层按下来停不掉 —— 手按住了页面还在自己滑。
 * 模块级只有一份，「谁接手谁就停」天然成立。
 */
let flingRaf = 0;
let velSamples: { t: number; x: number; y: number }[] = [];

/** 立刻停掉正在跑的惯性。任何一处理解成「人来接手了」都该调一下。 */
export function stopScrollFling() {
  if (flingRaf) {
    cancelAnimationFrame(flingRaf);
    flingRaf = 0;
  }
}

interface Spot {
  x: number;
  y: number;
}

export interface TouchCtx {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  /** 丢掉正在画的那一笔（不落盘、不留半条线）。 */
  cancelStroke: () => void;
}

function distance(a: Spot, b: Spot): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function middle(a: Spot, b: Spot): Spot {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function useTouchGesture({ scrollRef, cancelStroke }: TouchCtx) {
  const touches = useRef(new Map<number, Spot>());
  const pan = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  /**
   * 双指缩放（S23）：手势进行中只改 `.canvas-pages` 的 CSS transform，
   * **一次都不调 setZoom**。以前的写法每来一个 pointermove 就提交一次倍率，
   * 一次手势实测要全量重排 24 次（209 页的卷子是 209 个页面壳一起重排）、
   * 每页的位图与墨迹缓存还跟着重建，主线程一次最长被占 64ms —— 这就是「卡」。
   * 而且位图重建有 180ms 防抖：手指慢下来就会在半路换一张位图，
   * 于是「糊 → 清 → 又糊」，看着就是「一闪一闪」。
   *
   * 现在：手势里 transform 缩放（GPU 合成，零重排、零重建），
   * 松手或 120ms 没动静才提交一次真实 zoom，位图与新倍率一次到位。
   */
  const pinch = useRef<{
    /** 两根手指这一趟开始时的间距（算 k 的基准）。 */
    dist: number;
    /** 这一趟开始时的倍率。 */
    base: number;
    /** 这一趟开始时的两指中点（client 坐标）。 */
    mid0: Spot;
    /** 内容容器在 client 坐标系里的左上角（不含 transform 的那一份）。 */
    origin: Spot;
    /** 这一趟开始时滚动容器的位置（client 坐标）与内容锚点（内容坐标系）。 */
    view: { left: number; top: number };
    anchorX: number;
    anchorY: number;
    /**
     * `.canvas-scroll` 的内边距（S32-a）。
     * 内容原点（`.canvas-pages` 左上角）不在滚动内容的 (0,0)，而在 (padX, padY)。
     * 锚点换算必须扣掉它，提交时再加回来 —— 漏掉这一项，
     * 提交后内容会正好偏 28×(k−1) px（放大 2 倍跳 28px、3 倍跳 56px），就是「双指放大后往下跳一点」。
     * 用 computed padding 而不是写死 28：样式改了这里自动跟上。
     */
    padX: number;
    padY: number;
    /** 这一趟开始时内容容器的布局宽度，用来判断新倍率有没有真的落到布局上。 */
    width: number;
    /** 已经提交过就置真：手指还在动也不再缩放，等新布局到位再重新起算。 */
    committed: boolean;
  } | null>(null);
  const midNow = useRef<Spot>({ x: 0, y: 0 });
  /** 120ms 没有新的双指事件就当作手势结束。 */
  const idleTimer = useRef(0);

  const pagesEl = () => scrollRef.current?.querySelector<HTMLElement>(".canvas-pages") ?? null;

  /**
   * 抬手：拿最后 VEL_WINDOW 毫秒的位移算速度，接着往下滚（S32-b）。
   * 采样是 client 坐标，手指往左移 ⇒ scrollLeft 变大，所以速度要取负。
   */
  const startFling = () => {
    const scroll = scrollRef.current;
    const s = velSamples;
    velSamples = [];
    if (!scroll || s.length < 2) return;
    const last = s[s.length - 1];
    let first = s[0];
    for (let i = s.length - 1; i >= 0; i -= 1) {
      if (last.t - s[i].t > VEL_WINDOW) break;
      first = s[i];
    }
    const dt = last.t - first.t;
    if (dt < 8) return;
    let vx = -(last.x - first.x) / dt;
    let vy = -(last.y - first.y) / dt;
    const sp = Math.hypot(vx, vy);
    if (sp < FLING_MIN) return;
    if (sp > FLING_MAX) {
      vx = (vx / sp) * FLING_MAX;
      vy = (vy / sp) * FLING_MAX;
    }
    let prev = performance.now();
    // 自己攒浮点位置，别在 scrollTop 上原地累加：
    // scrollTop 读回来是量化过的（Windows 上按设备像素取整），慢甩时一帧只走 7~8px，
    // 每帧被抹掉半像素，四十来帧下来少走二十几像素 —— 表现就是「慢慢甩一下，滑得比该有的短」。
    let posL = scroll.scrollLeft;
    let posT = scroll.scrollTop;
    const step = (now: number) => {
      // 掉帧时按真实间隔积分（封顶 64ms），否则卡一下手指的余速就白给了
      const d = Math.min(64, Math.max(1, now - prev));
      prev = now;
      posL += vx * d;
      posT += vy * d;
      scroll.scrollLeft = posL;
      scroll.scrollTop = posT;
      // 撞到底：浏览器把值夹住了，这一轴就别再推（否则每帧都在撞，白白唤醒合成线程）
      if (Math.abs(scroll.scrollLeft - posL) > 0.5) {
        vx = 0;
        posL = scroll.scrollLeft;
      }
      if (Math.abs(scroll.scrollTop - posT) > 0.5) {
        vy = 0;
        posT = scroll.scrollTop;
      }
      const decay = Math.exp(-d / FLING_TAU);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) < FLING_STOP) {
        flingRaf = 0;
        return;
      }
      flingRaf = requestAnimationFrame(step);
    };
    stopScrollFling();
    flingRaf = requestAnimationFrame(step);
  };

  // 组件卸载时别留一个还在滚的 rAF
  useEffect(
    () => () => {
      stopScrollFling();
    },
    [],
  );

  /** 从当前布局起一趟新的缩放（手势开始、或停顿提交之后接着划）。 */
  const arm = (a: Spot, b: Spot) => {
    const scroll = scrollRef.current;
    const el = pagesEl();
    const base = useDoc.getState().zoom;
    const mid = middle(a, b);
    midNow.current = mid;
    pinch.current = null;
    if (!scroll || !el) return;
    const view = scroll.getBoundingClientRect();
    const origin = el.getBoundingClientRect();
    // 内容原点在滚动内容里的位置 = padding（`.canvas-scroll` 是 `padding: 28px 0`）。
    // 读 computed 而不是拿 rect 相减：rect 会带上 transform，手势中途量就不准了。
    const cs = getComputedStyle(scroll);
    const padX = parseFloat(cs.paddingLeft) || 0;
    const padY = parseFloat(cs.paddingTop) || 0;
    pinch.current = {
      dist: Math.max(1, distance(a, b)),
      base,
      mid0: mid,
      origin: { x: origin.left, y: origin.top },
      view: { left: view.left, top: view.top },
      // 两指中点此刻对应的**内容坐标**（提交后靠它把中点钉回去）
      anchorX: scroll.scrollLeft + (mid.x - view.left) - padX,
      anchorY: scroll.scrollTop + (mid.y - view.top) - padY,
      padX,
      padY,
      width: el.offsetWidth,
      committed: false,
    };
  };

  const clearTransform = () => {
    const p = pinch.current;
    if (p && !p.committed) {
      pagesEl()?.style.removeProperty("transform");
    }
  };

  /**
   * 提交这次缩放。真正的滚动位置与 transform 撤销交给 CanvasArea 的 layout effect
   * （必须与重排同一帧，见 ui/pinchView.ts）。
   */
  const commit = () => {
    if (idleTimer.current) {
      window.clearTimeout(idleTimer.current);
      idleTimer.current = 0;
    }
    const p = pinch.current;
    const el = pagesEl();
    if (!p || !el || p.committed) return;
    p.committed = true;
    // 现在挂上去的倍率：从 transform 里读不回来，用「手指当前间距 ÷ 起始间距」再算一次
    const k = Math.min(400, Math.max(20, Math.round(p.base * lastK.current))) / p.base;
    const zoom = Math.round(p.base * k);
    const doc = useDoc.getState();
    if (zoom === doc.zoom) {
      el.style.removeProperty("transform");
      p.committed = false;
      return;
    }
    pinchView.pending = {
      zoom,
      k,
      mid: { x: midNow.current.x, y: midNow.current.y },
      view: p.view,
      anchorX: p.anchorX,
      anchorY: p.anchorY,
      padX: p.padX,
      padY: p.padY,
      el,
    };
    doc.setZoom(zoom, "free");
  };

  /** 已经挂上去的倍率（每次 pointermove 更新，提交时用）。 */
  const lastK = useRef(1);

  /** 一次手势结束时清干净，免得上一次的残留把下一次带歪。 */
  const reset = () => {
    touches.current.clear();
    pan.current = null;
    velSamples = [];
    if (idleTimer.current) {
      window.clearTimeout(idleTimer.current);
      idleTimer.current = 0;
    }
    // 刚提交、CanvasArea 还没撤 transform：交给它撤（它和重排同一帧做，不会闪一帧）
    const p = pinch.current;
    if (p && p.committed && pinchView.pending) {
      pinch.current = null;
      return;
    }
    clearTransform();
    pinch.current = null;
    lastK.current = 1;
  };
  /**
   * 手指按下来。返回 "handled" 表示这根手指已经被手势吃掉（平移/缩放/掌托），
   * 返回 "draw" 表示设置里允许手指写字，交回落笔流程。
   */
  const down = (e: React.PointerEvent<HTMLDivElement>, sincePenMs: number): "handled" | "draw" => {
    // 手指再落下来就是「我要接手」：正在滑的惯性立刻停，不然按住了页面还在自己跑
    stopScrollFling();
    velSamples = [];
    const values = useSettings.getState().values;
    const guard = values.palmRejection !== false;
    const w = Number(e.width) || 0;
    const h = Number(e.height) || 0;
    // 一掌按上来：面积一看就不对，什么都不做（不落笔、不平移、不缩放）。
    // 例外——已经有一根手指按着了，这第二根哪怕面积偏大也当缩放指收下：
    // 双指缩放里总有一根按得更实、面积更大，为这个把缩放判死不值。
    if (guard && w * h > PALM_AREA && touches.current.size === 0) return "handled";
    const ignoreMs = typeof values.touchIgnoreMs === "number" ? values.touchIgnoreMs : 300;
    const penOnly = values.touchPenOnly !== false;
    // 关掉「只认笔」以后手指能写，但刚写完那一瞬间的手掌还得防一下。
    if (!penOnly && guard && sincePenMs < ignoreMs) return "handled";

    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const spots = [...touches.current.values()];
    if (spots.length >= 2) {
      // 双指：正在画的那一笔（手指画的）先整个丢掉，再进缩放，绝不把缩放串成一条线。
      cancelStroke();
      pan.current = null;
      // 手势里只改 `.canvas-pages` 的 transform，不影响布局（offsetTop/scrollTop 一个都不变）
      arm(spots[0], spots[1]);
      return "handled";
    }
    if (penOnly) {
      const scroll = scrollRef.current;
      if (scroll) {
        pan.current = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          left: scroll.scrollLeft,
          top: scroll.scrollTop,
        };
        velSamples = [{ t: performance.now(), x: e.clientX, y: e.clientY }];
      }
      return "handled";
    }
    return "draw";
  };

  const move = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const scroll = scrollRef.current;
    if (!scroll) return;
    const spots = [...touches.current.values()];
    if (spots.length >= 2) {
      const p = pinch.current;
      if (!p) {
        // 一根手指先按下、第二根后到（down 里没齐），这里补一趟
        arm(spots[0], spots[1]);
        return;
      }
      if (p.committed) {
        // 停顿/抬手提交过：等新倍率真的落到布局上再重新起算，否则基准点是旧的，一接就跳
        const el = pagesEl();
        if (!el || el.offsetWidth === p.width) return;
        arm(spots[0], spots[1]);
        return;
      }
      const raw = p.base * (distance(spots[0], spots[1]) / p.dist);
      const k = Math.min(400, Math.max(20, raw)) / p.base;
      lastK.current = k;
      const mid = middle(spots[0], spots[1]);
      midNow.current = mid;
      const el = pagesEl();
      if (el) {
        // 以「这一趟开始时的两指中点」为基准：先按 k 缩放，再把中点挪回手指现在的位置。
        // 基准点固定用 mid0，否则手指一移动就会自己滚雪球（越划越快）。
        const ox = p.mid0.x - p.origin.x;
        const oy = p.mid0.y - p.origin.y;
        const tx = ox - k * ox + (mid.x - p.mid0.x);
        const ty = oy - k * oy + (mid.y - p.mid0.y);
        el.style.transform = `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${k.toFixed(4)})`;
      }
      // 手指停住 120ms 就当这一趟结束（作业单要求），别一直挂着一层 transform。
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => {
        idleTimer.current = 0;
        commit();
      }, 120);
      return;
    }
    const start = pan.current;
    if (start && start.id === e.pointerId) {
      scroll.scrollLeft = start.left - (e.clientX - start.x);
      scroll.scrollTop = start.top - (e.clientY - start.y);
      // 记下这一下：抬手时只拿最后 90ms 估速度，前面慢的那段不参与
      const now = performance.now();
      const v = velSamples;
      v.push({ t: now, x: e.clientX, y: e.clientY });
      while (v.length > 2 && now - v[0].t > 160) v.shift();
    }
  };

  const up = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!touches.current.has(e.pointerId)) return;
    touches.current.delete(e.pointerId);
    const wasPan = pan.current?.id === e.pointerId;
    if (wasPan) pan.current = null;
    if (touches.current.size < 2 && pinch.current && !pinch.current.committed) {
      // 一根手指抬起来就当这一趟缩放完了：立刻提交，不等 120ms 的闲等
      commit();
    }
    if (touches.current.size === 0) {
      // 单指平移抬手：接着滑一段（必须在 reset 之前，reset 要清采样）
      if (wasPan) startFling();
      reset();
    }
  };

  return { down, move, up };
}

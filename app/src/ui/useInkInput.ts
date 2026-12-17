// 一页上的落笔处理。从 PageStage 里搬出来单独放，只因为那一个文件快碰到 300 行天花板。
// 三条不能动的约定（踩过坑，别再改回去）：1) 指针捕获设在 .layer-events 自己身上，不设外层 .page-shell；
// 2) 收笔只认 pointerup / pointercancel，绝不拿 e.buttons 判断左键是否松开（有些笔在 move 里根本不填）；
// 3) 屏幕坐标换算只能走 ink/coords.ts 的 screenToPage，和绘制、导出共用。
import { useCallback, useEffect, useRef } from "react";
import { scaleFromZoom, screenToPage } from "../ink/coords";
import { makeId } from "../ink/geometry";
import { GAMMA_DEFAULT, isPressureCurve, isTipMode, StrengthSense, taperStrokeEnd, type TipMode } from "../ink/tip";
import { isNibShape } from "../ink/nib";
import { ERASER_RADIUS_DEFAULT } from "../ink/eraser";
import type { LiveInk } from "../ink/liveInk";
import type { Command } from "../ink/history";
import type { InkPoint, Stroke } from "../ink/types";
import { newStroke, useDoc } from "../store/doc";
import { afterToolUse } from "../store/pens";
import { settingBool, settingNumber, settingText, useSettings } from "../store/settings";
import { useTouchGesture, stopScrollFling } from "./useTouchGesture";
import { snapClient } from "./ruler";

/** 画布的像素倍率，和 PageStage 里那份是同一个算法，两边必须一致。 */
export function inkDpr(): number {
  return Math.min(window.devicePixelRatio || 1, 2.5);
}

export interface InkInputRefs {
  shellRef: React.RefObject<HTMLDivElement | null>;
  eventsRef: React.RefObject<HTMLDivElement | null>;
  cursorRef: React.RefObject<HTMLDivElement | null>;
  /** 正在写、还没抬手的那一笔，重绘时要一起画出来。 */
  liveRef: React.MutableRefObject<Stroke | null>;
  /** 正在写的这一笔有自己的层：事件一到就同步画上去，不等下一帧（S21）。 */
  liveLayer: React.MutableRefObject<LiveInk | null>;
  /** 页面外层的滚动容器，触屏单指平移要用它改 scrollTop。 */
  scrollRef: React.RefObject<HTMLDivElement | null>;
}

export interface InkInputHandlers {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export function useInkInput(
  pageIndex: number,
  refs: InkInputRefs,
  schedulePaint: () => void,
): InkInputHandlers {
  const activeRef = useRef<{ stroke: Stroke; start: InkPoint } | null>(null);
  /** 正在擦的这一趟：before 是擦之前的笔迹（提交撤销用），radius 定下这一趟擦多大。 */
  const erasingRef = useRef<{ before: Stroke[]; radius: number } | null>(null);
  /** 这一笔的「多重」从哪来：真压感还是速度模拟，每一笔各自算。 */
  const senseRef = useRef<StrengthSense | null>(null);
  const lastPointerPush = useRef(0);
  const lastPenAt = useRef(0);
  /** 这一笔是谁画的：笔、手指还是鼠标。双指上来时只取消「手指画的」那一笔。 */
  const activeType = useRef<string>("");
  const timers = useRef<number[]>([]);
  /** 上一次从 pointerrawupdate 拿到点是什么时候。有它的时候 pointermove 只当备胎。 */
  const rawAt = useRef(0);
  /** 挂在元素上的 rawupdate 回调永远是同一个引用，靠这个 ref 换成最新的实现。 */
  const onRawRef = useRef<(ev: PointerEvent) => void>(() => {});

  /** 双指缩放上来时把正在画的那一笔整个丢掉：不落盘、不留半条线。 */
  const cancelStroke = useCallback(() => {
    activeRef.current = null;
    activeType.current = "";
    refs.liveRef.current = null;
    refs.liveLayer.current?.clear();
    schedulePaint();
  }, [refs.liveLayer, refs.liveRef, schedulePaint]);

  const touch = useTouchGesture({ scrollRef: refs.scrollRef, cancelStroke });

  useEffect(() => {
    return () => {
      for (const id of timers.current) window.clearTimeout(id);
      timers.current = [];
    };
  }, []);

  const values = useSettings.getState().values;

  /**
   * 屏幕点 → 页面点。所有落笔点都必须从这里过。
   * allowSnap 为真时先问一句直尺（S27）：笔尖在吸附带里就把落点投影到尺边上，
   * 尺边在屏幕上是条直线，投影完再换算，笔画、活笔层、导出自然一致。
   * 橡皮走 false：擦除位置不该被尺子掰。
   */
  const toPage = useCallback(
    (clientX: number, clientY: number, allowSnap = true): InkPoint => {
      let sx = clientX;
      let sy = clientY;
      if (allowSnap) {
        const snapped = snapClient(clientX, clientY);
        if (snapped) {
          sx = snapped.x;
          sy = snapped.y;
        }
      }
      const el = refs.shellRef.current;
      const rect = el ? el.getBoundingClientRect() : { left: 0, top: 0 };
      const p = screenToPage(sx - rect.left, sy - rect.top, {
        scale: scaleFromZoom(useDoc.getState().zoom),
        dpr: inkDpr(),
      });
      return { x: p.x, y: p.y, p: 0.5 };
    },
    [refs.shellRef],
  );

  /**
   * 把这一批指针点收进正在写的那一笔。返回真的收了几个点。
   * pointermove 和 pointerrawupdate 共用这一段：rawupdate 是没被合并过的原始点，
   * 浏览器把好几个点压进一个 move 时，只有它能拿到中间那些。
   */
  const collect = useCallback(
    (ev: PointerEvent) => {
      const active = activeRef.current;
      if (!active) return 0;
      const coalesced =
        typeof ev.getCoalescedEvents === "function" ? ev.getCoalescedEvents() : [];
      const sense = senseRef.current ?? new StrengthSense(ev.pointerType);
      senseRef.current = sense;
      const points = active.stroke.points;
      const predict = settingBool(values, "predictive", false);
      let added = 0;
      const one = (x: number, y: number, t: number) => {
        const p = toPage(x, y);
        const tip = points[points.length - 1];
        const gap = Math.hypot(p.x - tip.x, p.y - tip.y);
        if (gap < 0.35) return;
        // 压感一律用外层事件的值：有些环境里中间点的 pressure 是浏览器给的默认值，
        // 拿它算会把一笔的粗细算歪。
        p.p = sense.push(p.x, p.y, t, ev.pressure);
        // 「画快时补点」：两次取样离得远时插一个中间点，转急弯不会变成折角。
        if (predict && gap > 2.5) {
          points.push({ x: (tip.x + p.x) / 2, y: (tip.y + p.y) / 2, p: (tip.p + p.p) / 2 });
        }
        points.push(p);
        added += 1;
      };
      if (coalesced.length) {
        for (const c of coalesced) one(c.clientX, c.clientY, c.timeStamp || ev.timeStamp || Date.now());
      } else {
        one(ev.clientX, ev.clientY, ev.timeStamp || Date.now());
      }
      return added;
    },
    [toPage, values],
  );

  /**
   * 同步把活笔画到它自己那一层上（不等 rAF）。返回 false 表示这层用不了，
   * 调用方必须退回「排一次重绘」的老路 —— 宁可慢一帧，也不能把线画丢。
   */
  const paintLive = useCallback(() => {
    const layer = refs.liveLayer.current;
    const active = activeRef.current;
    if (!layer || !layer.ready || !active) return false;
    layer.draw(active.stroke);
    return true;
  }, [refs.liveLayer]);

  /**
   * 笔尖的原始采样（S21）。它比 pointermove 早、而且没被合并，
   * 一到就收点+同步画，墨就不会落在笔尖后面。
   * 触屏不接：手指的高频点只喂给手势，别在这里抢 CPU。
   */
  useEffect(() => {
    onRawRef.current = (ev: PointerEvent) => {
      if (ev.pointerType === "touch" || !activeRef.current) return;
      collect(ev);
      rawAt.current = performance.now();
      paintLive();
    };
  }, [collect, paintLive]);

  const eraseHere = useCallback(
    (point: InkPoint, radiusOverride?: number) => {
      const mode = settingText(values, "eraserMode", "whole") === "partial" ? "partial" : "whole";
      // 橡皮擦多大只看设置里的「橡皮半径」（S24）。以前这条路上有两种算法：橡皮工具借上一支笔的
      // 粗细、笔侧键写死 24 点直径，用户按细笔就擦不动、按侧键又大得没法用。现在两处同一个值。
      const radius = Math.max(
        2,
        Number.isFinite(radiusOverride as number)
          ? (radiusOverride as number)
          : settingNumber(values, "eraserRadius", ERASER_RADIUS_DEFAULT),
      );
      useDoc.getState().applyErase(pageIndex, point.x, point.y, radius, mode);
    },
    [pageIndex, values],
  );

  /**
   * 拉直：抬笔后等「墨迹拉直等待」秒，再看这一笔是不是本来就接近直线。
   * 设成 0 就一个定时器都不排，等于彻底关掉这个行为。
   * cmd 是这一笔压进撤销栈的那条「写字」命令——拉直要折进它，不能另记一步。
   */
  const scheduleStraighten = useCallback(
    (strokeId: string, cmd: Command) => {
      const delay = settingNumber(values, "straightenDelay", 0.6);
      if (!(delay > 0)) return;
      const id = window.setTimeout(() => {
        timers.current = timers.current.filter((t) => t !== id);
        useDoc.getState().tryStraighten(pageIndex, strokeId, undefined, cmd);
      }, Math.round(delay * 1000));
      timers.current.push(id);
    },
    [pageIndex, values],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const doc = useDoc.getState();
      // 画面还没摆到该在的那一页：这一笔宁可丢掉，也不能写到别的页上去。
      if (!doc.viewReady) return;
      // 套索（S37）：这一下是在圈选，不是在写字。圈选由 ui/LassoLayer.tsx 自己接事件，
      // 这里兜一道底 —— 万一那一层没挂上，也不能把圈画成一条墨线。
      if (doc.tool === "lasso") return;
      // 手指刚甩出去的页面还在滑：这一下不管是指、是笔、是鼠标，都算「人接手了」，
      // 先把滑动停住 —— 否则笔尖落在一页上，那页还在往下跑，画出来是一条歪的。
      stopScrollFling();
      if (e.pointerType === "pen") lastPenAt.current = Date.now();
      // 触屏：笔正写着的时候插进来的手指一律不理（不打断这一笔、也不另起一笔）；
      // 其余交给手势（掌托忽略 / 单指平移 / 双指缩放），手势吃掉就到此为止。
      if (e.pointerType === "touch") {
        if (activeRef.current && activeType.current === "pen") return;
        if (touch.down(e, Date.now() - lastPenAt.current) === "handled") return;
      }
      // 手写笔侧键：按住就当橡皮，松开手里还是原来那支笔。
      // Windows 把侧键报成 button 2（和鼠标右键同一个位），所以必须靠 pointerType 先认出笔，
      // 不能让它掉进下面那条「右键 = 什么都不做」的规则里（以前就是这样，侧键完全没反应）。
      // **鼠标右键不再当橡皮**（插4，2026-12-02）：右键按住拖现在是平移页面，
      // 两者同按同一个键，留着擦会把「拖一下看看」变成「拖一下擦掉一片」。
      // 笔的侧键照旧；鼠标要擦用铅笔盒里的橡皮。
      const barrel =
        e.pointerType === "pen" && (e.button === 2 || e.button === 5 || (e.buttons & 2) !== 0);
      if (barrel) {
        const layer = refs.eventsRef.current;
        if (layer) {
          try {
            layer.setPointerCapture(e.pointerId);
          } catch {
            // 拿不到捕获也能擦，只是拖出页面会断。
          }
        }
        const radius = Math.max(2, settingNumber(values, "eraserRadius", ERASER_RADIUS_DEFAULT));
        erasingRef.current = { before: doc.strokesOf(pageIndex), radius };
        eraseHere(toPage(e.clientX, e.clientY, false), radius);
        schedulePaint();
        return;
      }
      if (e.button !== 0 && e.button !== -1) return;
      if ((e.buttons & 2) !== 0 || (e.buttons & 4) !== 0) return;
      // 捕获必须落在「事件层」自己身上。捕获生效后事件目标会变成被捕获的元素，
      // 而 React 是按目标元素的祖先链派发的：捕获给外层壳，.layer-events 就成了子节点，
      // 后续 move / up 一个都收不到，表现是「点一下有个点，按住拖不出线」。
      const layer = refs.eventsRef.current;
      if (layer) {
        try {
          layer.setPointerCapture(e.pointerId);
        } catch {
          // 有些环境拿不到指针捕获，写字本身不受影响。
        }
        // 原始点事件（S21）：pointermove 是浏览器合并过的、还压在帧边界上，
        // 拿它画永远慢半拍。同一个回调重复 add 是空操作，所以每次落笔都挂一次不重复。
        layer.addEventListener("pointerrawupdate", onRawRef.current as EventListener, { passive: true });
      }
      const point = toPage(e.clientX, e.clientY);
      // 落笔算哪一页：看屏幕上这一张是第几张（壳上的 data-page），不认内存里的页码。
      // 这样「状态栏」「画面上那一页」「落盘页」永远是同一个数。
      const shown = Number(refs.shellRef.current?.dataset.page ?? "0");
      if (shown > 0 && doc.currentPage !== shown) useDoc.getState().setCurrentPage(shown);
      if (doc.tool === "eraser") {
        erasingRef.current = {
          before: doc.strokesOf(pageIndex),
          radius: Math.max(2, settingNumber(useSettings.getState().values, "eraserRadius", ERASER_RADIUS_DEFAULT)),
        };
        eraseHere(toPage(e.clientX, e.clientY, false));
        schedulePaint();
        return;
      }
      const isHighlighter = doc.tool === "highlighter";
      // 笔尖方式存在设置里（铅笔盒参数面板的三张卡片改的就是它）。
      const sv = useSettings.getState().values;
      const stored = sv.penTip;
      const tip: TipMode = isTipMode(stored) ? stored : "variable";
      // 鼠标/触控板/手指没有真压力：设置里「鼠标按速度模拟压感」开着才按速度起伏，默认关（粗细恒定）。
      const speedSim = settingBool(sv, "mousePressure", false);
      const simSpeed = e.pointerType === "pen" || speedSim;
      const sense = new StrengthSense(e.pointerType, speedSim);      senseRef.current = sense;
      const strength = sense.push(point.x, point.y, e.timeStamp || Date.now(), e.pressure);
      const stroke = newStroke(
        doc.tool,
        isHighlighter ? doc.highlighterColor : doc.color,
        isHighlighter ? doc.highlighterWidth : doc.width,
        point.x,
        point.y,
        strength,
        doc.opacity,
      );
      stroke.tip = simSpeed ? tip : "fixed";
      // 线型（S29）跟着这一笔记下来：以后再换线型，已经画好的笔迹一点都不会变。
      // 实线不写字段（老文件、老笔迹也是这个意思），省得每一笔都多一行。
      if (doc.lineStyle !== "solid") stroke.line = doc.lineStyle;
      // 笔尖形状和压感曲线都跟着这一笔记下来：以后再改设置，已经画好的笔迹一点都不会变。
      stroke.nib = isNibShape(sv.penNib) ? sv.penNib : "round";
      stroke.pc = simSpeed
        ? {
            curve: isPressureCurve(sv.pressureCurve) ? sv.pressureCurve : "normal",
            sense: typeof sv.pressureSense === "number" ? sv.pressureSense : 50,
            // 轻写变细（S22）：跟这一笔一起记下来，以后改设置不影响已经画好的笔迹。
            gamma: Number.isFinite(sv.pressureGamma) ? Number(sv.pressureGamma) : GAMMA_DEFAULT,
          }
        : undefined;
      activeRef.current = { stroke, start: { ...point } };
      activeType.current = e.pointerType;
      refs.liveLayer.current?.begin({ scale: scaleFromZoom(doc.zoom), dpr: inkDpr() });
      refs.liveRef.current = stroke;
      // 第一点也立刻出墨。活笔层用不了才退回「排一次重绘」。
      if (!paintLive()) schedulePaint();
    },
    [eraseHere, pageIndex, paintLive, refs.eventsRef, refs.liveLayer, refs.liveRef, schedulePaint, toPage, values],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 手指：只走平移/缩放，不画线、也不更新十字光标。
      if (e.pointerType === "touch") {
        touch.move(e);
        return;
      }
      const now = Date.now();
      if (now - lastPointerPush.current > 70) {
        lastPointerPush.current = now;
        useDoc.getState().setPointer(toPage(e.clientX, e.clientY));
      }
      if (refs.cursorRef.current) {
        const rect = refs.shellRef.current?.getBoundingClientRect();
        if (rect) {
          refs.cursorRef.current.style.transform = `translate(${e.clientX - rect.left}px, ${
            e.clientY - rect.top
          }px)`;
        }
      }
      if (erasingRef.current) {
        eraseHere(toPage(e.clientX, e.clientY, false), erasingRef.current.radius);
        schedulePaint();
        return;
      }
      const active = activeRef.current;
      if (!active) return;
      // 中途按了中键/右键当作收笔。左键松手一律交给 pointerup。
      if ((e.buttons & 2) !== 0 || (e.buttons & 4) !== 0) {
        onPointerUpRef.current(e);
        return;
      }
      // 笔这一路已经有 pointerrawupdate 在喂点了（它更及时、没被合并），
      // move 里这批是同一批采样的重复投递，再收一遍只会把压感斜坡算歪。
      // 用时间窗兜底：万一某个环境突然不发 rawupdate 了，120ms 后 move 自动接回来。
      if (performance.now() - rawAt.current > 120) {
        collect(e.nativeEvent);
      }
      if (!paintLive()) schedulePaint();
    },
    [collect, eraseHere, paintLive, refs.cursorRef, refs.shellRef, schedulePaint, toPage],
  );

  const finishStroke = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch") {
        // 手指抬手：把这一根从手势表里划掉；如果这一笔是手指画的，下面照常收笔。
        touch.up(e);
        if (!activeRef.current) return;
        // 笔正写着的时候手指抬手，不许把这一笔收掉：那一笔要等笔自己抬起来才收。
        if (activeType.current === "pen") return;
      }
      const layer = refs.eventsRef.current;
      if (layer?.hasPointerCapture(e.pointerId)) layer.releasePointerCapture(e.pointerId);
      if (erasingRef.current) {
        useDoc.getState().commitErase(pageIndex, erasingRef.current.before);
        erasingRef.current = null;
        schedulePaint();
        afterToolUse();
        return;
      }
      const active = activeRef.current;
      activeRef.current = null;
      if (!active) return;
      if (active.stroke.points.length === 1) {
        // 点一下也留一个墨点，和真笔一样。
        active.stroke.points.push({ ...active.stroke.points[0] });
      }
      // 收笔收锋：压掉抬笔前那一下压力上跳造成的「一坨」（见 ink/tip.ts）。
      taperStrokeEnd(active.stroke);
      const stroke: Stroke = { ...active.stroke, id: makeId() };
      refs.liveRef.current = null;
      // 活笔层先留着，等 ink 层把这一笔真的画出来再清（先清会闪一帧空白）。
      refs.liveLayer.current?.done();
      const cmd = useDoc.getState().addStroke(pageIndex, stroke);
      scheduleStraighten(stroke.id, cmd);
      // 锁定开关（S33）：这一条不锁定的话，写完一笔就回默认钢笔；锁定就继续用它。
      afterToolUse();
    },
    [pageIndex, refs.eventsRef, refs.liveLayer, refs.liveRef, schedulePaint, scheduleStraighten],
  );

  const onPointerUpRef = useRef(finishStroke);
  useEffect(() => {
    onPointerUpRef.current = finishStroke;
  }, [finishStroke]);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: finishStroke,
    onPointerCancel: finishStroke,
  };
}

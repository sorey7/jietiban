// 套索（S37 / S37b / 插21）：圈选一片手写笔迹**和形状** → 页内整体移动 / 整体缩放 / 整片删除 → 跨页搬运笔迹。
//
// 位置：底部工具盒里的一条（`store/pens.ts` 的 `tool: "lasso"`），点一下切过来。
// 分工（**2026-12-10 11:27 用户改口**，覆盖 11-22 的「套索只管笔迹」）：
//   底部的套索**同时**圈手写笔迹和批注对象（矩形/圆/文字框/便签/引线/图片/图章）；
//   「选择」工具继续管单选（点一个对象改它的属性）。两者不合并，只是套索多圈一类。
//
// 交互（照用户定义做，不发挥）：
//   ① 笔尖画一个不规则圈 → 抬手 → **碰到就算**的笔迹与形状全部选中（判定在 ink/lasso.ts）
//   ② 在选中的框里按住拖 = 整体平移；拖四个角 = 以对角为锚点整体缩放（线宽跟着变）
//   ③ 框上方按钮：删掉这一片 / 取消选择（笔迹还能「存这一片」进收藏夹）
//   ④ 每一次手势只记**一条**撤销命令（拖动一次、缩放一次、删一片各一条）——
//      笔迹和形状装进同一条命令，Ctrl+Z 一次两类一起回，不是只回一半
//   ⑤ 跨页（S37b）：拖到别的页上松手 = 这一片**笔迹**搬到那页去，
//      目标页按**原件页号**认（`data-key`，他拖过页序也不会错），
//      源页清空 + 目标页接住是**同一条**撤销命令（Ctrl+Z 一次两页同时回原样）。
//      **形状不跟着跨页**（插21 明确不做）：只要圈里有形状，这一趟就钉在本页平移。
//
// 拖动为什么要走 window 监听、而不是只靠这一层自己的 pointermove：
//   指针一离开这张纸就落到隔壁页的 `.lasso-layer` 上，元素级的手势当场就断。
//   WebView2 里 `setPointerCapture` 并不牢靠（见作业单「已定的教训」），
//   所以「在框里按住」这一路改成 window 捕获段统一吃 move/up，跨页才拖得动。
//   圈、拖角这两路没这个需要，仍旧走元素自己那套，一行没改。
import { useEffect, useMemo, useRef, useState } from "react";
import {
  boxOfStrokes,
  boxTouchedByPoly,
  lassoSelect,
  scaleStroke,
  translateStroke,
  type Box,
  type LassoPt,
} from "../ink/lasso";
import type { Stroke } from "../ink/types";
import { boxOfObjects, scaleObject, translateObject, unionBox } from "../objects/lassoMove";
import { boundsOf, isBaked, type PageObject } from "../objects/types";
import { useDoc } from "../store/doc";
import { DEFAULT_GROUP, useFavorites } from "../store/favorites";
import { commitCrossPage, commitMixed, commitStrokes, deleteStrokes, objectsOn, previewStrokes, strokesOn } from "../store/lasso";
import { previewObjects } from "../store/objects";
import { useUi } from "../store/ui";
import { useFeedback } from "./feedback";
import { viewClock } from "./viewScroll";

const EMPTY: Stroke[] = [];
const EMPTY_OBJS: PageObject[] = [];

/** 拖角缩放时一个角最多放到多大（点小屏也能拉出明显变化，但不至于一下飞出页面）。 */
const K_MAX = 12;
const K_MIN = 0.05;

/**
 * 套索圈形状的容差（页面点）：形状描边宽度的一半。
 * 反向验证 R1 就是把这个数改成 -1e9（命中判定永远不成立）。
 */
const SHAPE_PAD = 2;

/** 拖到离视口上下边多少像素开始自动滚，以及一帧最多滚多少（S37b 判据 ③）。 */
const EDGE_PX = 72;
const SCROLL_STEP = 20;

type LassoDrag = { mode: "lasso"; pts: LassoPt[] };

/**
 * 「在框里按住拖」这一路（S37b 扩成可以跨页）。
 * 全部状态放 ref 里：拖动途中不靠 React 重渲染，笔迹预览直接写 store。
 */
type MoveDrag = {
  mode: "move";
  ids: Set<string>;
  /** 源页拖动开始时的笔迹（撤销要原样放回）。 */
  before: Stroke[];
  /** 一起拖的形状（插21）；空集 = 纯笔迹，行为和 S37b 一模一样。 */
  objIds: Set<string>;
  beforeObjs: PageObject[];
  startClient: { x: number; y: number };
  /** 按下时指针在**源页**里的位置（页面点）；跨页位移要对它算，不能对屏幕坐标算。 */
  startPage: { x: number; y: number };
  moved: boolean;
  pointerId: number;
  /** 指针现在压在哪一页（**原件页号**）。落在页缝里就保持上一次的值。 */
  target: number;
  /** 本次拖动写过哪些页 —— 收手/换页时按快照退回。 */
  written: Set<number>;
  /** 这些页在拖动开始时的样子（目标页专用；源页用 before）。 */
  pre: Map<number, Stroke[]>;
  lastClient: { x: number; y: number };
  /** 自动滚那一帧的句柄。 */
  raf: number;
};

type ScaleDrag = {
  mode: "scale";
  ids: Set<string>;
  before: Stroke[];
  /** 一起缩放的形状（插21）。 */
  objIds: Set<string>;
  beforeObjs: PageObject[];
  /** 缩放锚点（对角那个点，页面坐标）。 */
  anchor: LassoPt;
  start: LassoPt;
  k: number;
};

type Drag = LassoDrag | MoveDrag | ScaleDrag;

interface Props {
  /** 原件页号（和笔迹、批注同一套键）。 */
  pageKey: number;
  /** 一点多少屏幕像素。 */
  scale: number;
}

export function LassoLayer({ pageKey, scale }: Props) {
  const tool = useDoc((s) => s.tool);
  const strokes = useDoc((s) => s.ink[pageKey] ?? EMPTY);
  const objects = useDoc((s) => s.objects[pageKey] ?? EMPTY_OBJS);
  const group = useUi((s) => s.inkGroup);
  const objGroup = useUi((s) => s.objGroup);
  const active = tool === "lasso";
  const mine = group && group.page === pageKey ? group : null;
  const myObjs = objGroup && objGroup.page === pageKey ? objGroup : null;
  /** 正在画的圈（页面坐标）；抬手就清掉——选完只剩选中框。 */
  const [path, setPath] = useState<LassoPt[] | null>(null);
  /** 跨页拖动时左上角那个小牌子：「移到第 N 页」（屏幕页码）。 */
  const [crossTo, setCrossTo] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  /** window 监听存这儿，收手时按引用摘掉。 */
  const winRef = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void } | null>(null);
  const crossRef = useRef<number | null>(null);
  /** 手势开始时那一帧的 pageKey / scale：window 监听在别的渲染里跑，读这里才不串。 */
  const propsRef = useRef({ pageKey, scale });
  propsRef.current = { pageKey, scale };

  /** 选中框 = 笔迹并集 ∪ 形状并集（插21：「空圈」也得能靠形状算出框，不能只看笔迹）。 */
  const box: Box | null = useMemo(() => {
    const inkIds = new Set(mine?.ids ?? []);
    const objIds = new Set(myObjs?.ids ?? []);
    if (inkIds.size === 0 && objIds.size === 0) return null;
    const inkBox = inkIds.size ? boxOfStrokes(strokes.filter((one) => inkIds.has(one.id))) : null;
    const objBox = objIds.size ? boxOfObjects(objects.filter((one) => objIds.has(one.id))) : null;
    return unionBox(inkBox, objBox);
  }, [mine, myObjs, strokes, objects]);

  // 换走别的工具就把圈选收掉：套索的选中框不该留在钢笔底下（那时它也不接事件，看着像卡住了）。
  useEffect(() => {
    if (tool !== "lasso") {
      const ui = useUi.getState();
      if (ui.inkGroup || ui.objGroup) ui.selectLasso(null, null, null);
    }
  }, [tool]);

  // 卸载时把 window 监听和自动滚的 rAF 收干净（换文档、换视图模式时这一层会整个重挂）。
  useEffect(
    () => () => {
      const d = drag.current;
      if (d?.mode === "move" && d.raf) window.cancelAnimationFrame(d.raf);
      detachWindow();
    },
    [],
  );

  /** 屏幕坐标 → 页面坐标。和落笔、批注框用同一套换算（除以缩放比例）。 */
  const pageXY = (e: React.PointerEvent<HTMLDivElement>): LassoPt | null => {
    const shell = (e.currentTarget as HTMLElement).closest(".page-shell") as HTMLElement | null;
    if (!shell) return null;
    const rect = shell.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  const clear = () => useUi.getState().selectLasso(null, null, null);

  const scrollEl = () => (layerRef.current?.closest(".canvas-scroll") as HTMLElement | null) ?? null;

  /** 这个屏幕点压在哪一页上（返回**原件页号**，不是屏幕第几张）。页缝/页外返回 null。 */
  const pageAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const shell = el?.closest(".page-shell") as HTMLElement | null;
    if (!shell) return null;
    const key = Number(shell.dataset.key);
    return Number.isFinite(key) ? key : null;
  };

  const snapOf = (key: number): Stroke[] => useDoc.getState().ink[key] ?? [];

  /**
   * 屏幕点 → **某一页**的页面坐标。
   * 跨页拖动靠它换算：两页在屏幕上的位置差多少都不影响结果，
   * 笔尖落在这页的哪个相对位置，笔迹就落到哪个相对位置（抓到哪儿就还留在哪儿）。
   */
  const pagePointOf = (key: number, x: number, y: number): LassoPt | null => {
    const shell = document.querySelector(`.page-shell[data-key="${key}"]`) as HTMLElement | null;
    if (!shell) return null;
    const r = shell.getBoundingClientRect();
    return { x: (x - r.left) / propsRef.current.scale, y: (y - r.top) / propsRef.current.scale };
  };

  /** 原件页号 → 屏幕页码（牌子给人看，用他数得出来的那个号）。 */
  const displayOf = (key: number): number => {
    const i = useDoc.getState().pageOrder.indexOf(key);
    return i >= 0 ? i + 1 : key + 1;
  };

  /**
   * 按「指针现在在哪」把预览写进 store。
   * 同页 = 仍在源页平移；跨页 = 源页把这一片让出去、目标页接住（坐标跟着手指，与页无关）。
   */
  const applyPreview = (d: MoveDrag) => {
    const { pageKey: src, scale: k } = propsRef.current;
    // 形状不跟着跨页（插21 明确不做）：圈里有形状，这一趟就钉在本页平移。
    if (d.objIds.size > 0 && d.target !== src) d.target = src;
    // 位移一律按「指针在目标页里的位置 − 按下时在源页里的位置」算：
    // 同页时就等于屏幕位移；跨页时两页在屏幕上的高低差不会混进来（否则落点会差一整页）。
    const at = pagePointOf(d.target, d.lastClient.x, d.lastClient.y);
    const dx = at ? at.x - d.startPage.x : (d.lastClient.x - d.startClient.x) / k;
    const dy = at ? at.y - d.startPage.y : (d.lastClient.y - d.startClient.y) / k;
    if (!d.moved && Math.hypot(d.lastClient.x - d.startClient.x, d.lastClient.y - d.startClient.y) > 0.6) {
      d.moved = true;
    }
    const want = new Map<number, Stroke[]>();
    if (d.target === src) {
      want.set(
        src,
        d.before.map((one) => (d.ids.has(one.id) ? translateStroke(one, dx, dy) : one)),
      );
    } else {
      // 源页先空出来：这一片已经跟着手指走了。
      want.set(
        src,
        d.before.filter((one) => !d.ids.has(one.id)),
      );
      if (!d.pre.has(d.target)) d.pre.set(d.target, snapOf(d.target));
      const carry = d.before
        .filter((one) => d.ids.has(one.id))
        .map((one) => translateStroke(one, dx, dy));
      want.set(d.target, [...(d.pre.get(d.target) ?? []), ...carry]);
      // 选中框是拿「这一页的笔迹」算出来的：不把选中搬到目标页，框会跟着源页一起消失。
      const now = useUi.getState().inkGroup;
      if (!now || now.page !== d.target) useUi.getState().selectInkGroup(d.target, [...d.ids]);
    }
    // 之前写过、这次不写了（拖回来了 / 又换到第三页）：按快照退回去。
    for (const key of d.written) {
      if (want.has(key)) continue;
      previewStrokes(key, key === src ? d.before : (d.pre.get(key) ?? []));
    }
    for (const [key, list] of want) previewStrokes(key, list);
    d.written = new Set(want.keys());

    // 形状跟着同一个 (dx, dy) 走（预览不记撤销，抬手才 commitMixed）。跨页那一路 objIds 必为空。
    if (d.objIds.size > 0) {
      previewObjects(
        src,
        d.beforeObjs.map((one) => (d.objIds.has(one.id) ? translateObject(one, dx, dy) : one)),
      );
    }

    const next = d.target === src ? null : displayOf(d.target);
    if (next !== crossRef.current) {
      crossRef.current = next;
      setCrossTo(next);
      if (next === null) setGhost(null);
    }
    if (next !== null) setGhost({ x: d.lastClient.x + 16, y: d.lastClient.y + 18 });
  };

  /** 拖到视口上下边就自己滚（跨页要能翻到第 7 页，不能逼他先松手再滚）。 */
  const autoScroll = (d: MoveDrag) => {
    const sc = scrollEl();
    if (!sc) return;
    const r = sc.getBoundingClientRect();
    let dv = 0;
    if (d.lastClient.y > r.bottom - EDGE_PX) {
      dv = Math.min(SCROLL_STEP, ((d.lastClient.y - (r.bottom - EDGE_PX)) / EDGE_PX) * SCROLL_STEP);
    } else if (d.lastClient.y < r.top + EDGE_PX) {
      dv = -Math.min(SCROLL_STEP, ((r.top + EDGE_PX - d.lastClient.y) / EDGE_PX) * SCROLL_STEP);
    }
    if (!dv) return;
    const was = sc.scrollTop;
    sc.scrollTop = Math.max(0, was + dv);
    if (sc.scrollTop === was) return;
    // 这是我自己滚的，别让滚动监听把页码改掉 —— 一改就会触发「适应宽度」重算，拖动中画面会跳。
    viewClock.settledAt = performance.now();
    // 滚完同一根手指下压着的可能已经是下一页了。
    const hover = pageAt(d.lastClient.x, d.lastClient.y);
    if (hover !== null) d.target = hover;
    applyPreview(d);
  };

  const detachWindow = () => {
    const h = winRef.current;
    if (!h) return;
    window.removeEventListener("pointermove", h.move, true);
    window.removeEventListener("pointerup", h.up, true);
    window.removeEventListener("pointercancel", h.up, true);
    winRef.current = null;
  };

  /** 收手：同页记一条「移动笔迹」，跨页记一条「跨页移动笔迹」（两页同时回原样）。 */
  const finishMove = (d: MoveDrag) => {
    if (drag.current !== d) return; // 重复的 up（window + 元素各一次）只认第一次
    drag.current = null;
    if (d.raf) window.cancelAnimationFrame(d.raf);
    detachWindow();
    const src = propsRef.current.pageKey;
    if (d.moved && d.target !== src) {
      commitCrossPage(src, d.target, d.before, d.pre.get(d.target) ?? [], [...d.ids], "跨页移动笔迹");
      useUi.getState().selectInkGroup(d.target, [...d.ids]);
    } else if (d.moved) {
      // 笔迹 + 形状装进**同一条**命令：Ctrl+Z 一次两类一起回，不是只回一半。
      if (d.objIds.size > 0) commitMixed(src, d.before, d.beforeObjs, "移动笔迹与形状", true);
      else commitStrokes(src, d.before, "移动笔迹", true);
    } else {
      // 一按下就松开：临时样子（含目标页）全部退回原样，撤销栈里不留空步。
      for (const key of d.written) {
        previewStrokes(key, key === src ? d.before : (d.pre.get(key) ?? []));
      }
      if (d.objIds.size > 0) previewObjects(src, d.beforeObjs);
    }
    crossRef.current = null;
    setCrossTo(null);
    setGhost(null);
  };

  const attachWindow = (d: MoveDrag) => {
    const move = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return;
      d.lastClient = { x: e.clientX, y: e.clientY };
      const hover = pageAt(e.clientX, e.clientY);
      if (hover !== null) d.target = hover;
      applyPreview(d);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== d.pointerId) return;
      finishMove(d);
    };
    winRef.current = { move, up };
    // 捕获段：先于任何页面自己的 onPointerMove 跑到，跨页时不会被隔壁页抢走。
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
  };

  const startAutoScroll = (d: MoveDrag) => {
    const tick = () => {
      const cur = drag.current;
      if (!cur || cur.mode !== "move") return;
      autoScroll(cur);
      cur.raf = window.requestAnimationFrame(tick);
    };
    d.raf = window.requestAnimationFrame(tick);
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active || e.button !== 0) return;
    const at = pageXY(e);
    if (!at) return;
    const el = e.currentTarget as HTMLElement;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 拿不到捕获也能圈，只是拖出这一页会断（拖动那一路另有 window 监听兜着）。
    }
    // 已经有选中框、而且按在框里 ⇒ 整体平移（框边留 6 点的余量，手指不必压在线上）。
    if (box) {
      const pad = 6 / scale;
      if (at.x >= box.x - pad && at.x <= box.x + box.w + pad && at.y >= box.y - pad && at.y <= box.y + box.h + pad) {
        const d: MoveDrag = {
          mode: "move",
          ids: new Set(mine?.ids ?? []),
          before: strokes,
          objIds: new Set(myObjs?.ids ?? []),
          beforeObjs: objects,
          startClient: { x: e.clientX, y: e.clientY },
          startPage: at,
          moved: false,
          pointerId: e.pointerId,
          target: pageKey,
          written: new Set(),
          pre: new Map(),
          lastClient: { x: e.clientX, y: e.clientY },
          raf: 0,
        };
        drag.current = d;
        attachWindow(d);
        startAutoScroll(d);
        return;
      }
    }
    // 否则：清掉旧的选中，重新圈。
    if (mine) clear();
    drag.current = { mode: "lasso", pts: [at] };
    setPath([at]);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === "move") return; // 这一路由 window 监听统一处理（要跨页）
    const at = pageXY(e);
    if (!at) return;
    if (d.mode === "lasso") {
      const last = d.pts[d.pts.length - 1];
      // 点太密就并掉：圈的形状靠 1.2 点一个点已经足够，点多了判定会白算几万次。
      if (Math.hypot(at.x - last.x, at.y - last.y) < 1.2) return;
      d.pts.push(at);
      setPath([...d.pts]);
      return;
    }
    // 缩放：把「指针相对锚点的位移」投影到「按下时指针相对锚点的方向」上取比例。
    // 用投影而不是直线距离，斜着拖、手抖都不会让比例乱跳。
    const vx = d.start.x - d.anchor.x;
    const vy = d.start.y - d.anchor.y;
    const len2 = vx * vx + vy * vy;
    if (len2 < 1) return;
    const k = Math.min(K_MAX, Math.max(K_MIN, ((at.x - d.anchor.x) * vx + (at.y - d.anchor.y) * vy) / len2));
    d.k = k;
    previewStrokes(
      pageKey,
      d.before.map((one) => (d.ids.has(one.id) ? scaleStroke(one, k, d.anchor.x, d.anchor.y) : one)),
    );
    // 形状按同一个 k、同一个锚点缩放（线性映射；折线/多边形的相对顶点自然跟着对）。
    if (d.objIds.size > 0) {
      previewObjects(
        pageKey,
        d.beforeObjs.map((one) => (d.objIds.has(one.id) ? scaleObject(one, k, d.anchor.x, d.anchor.y) : one)),
      );
    }
  };

  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === "move") {
      finishMove(d); // 同一次 up，window 那边先到，这里只是兜底；finishMove 自己有去重
      return;
    }
    drag.current = null;
    try {
      const el = e.currentTarget as HTMLElement;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
    if (d.mode === "lasso") {
      setPath(null);
      if (d.pts.length >= 3) {
        // 一次手势同时落定两类：笔迹「碰到就算」+ 形状「框碰到就算」（压制过的白块当纸，圈不中）。
        const pts = d.pts;
        const inkIds = lassoSelect(strokes, pts);
        const objIds = objects
          .filter((one) => !isBaked(one) && boxTouchedByPoly(boundsOf(one), pts, SHAPE_PAD))
          .map((one) => one.id);
        useUi.getState().selectLasso(pageKey, inkIds, objIds);
        // 套索选中了东西就把「选择」工具的单选清掉：两条框不能同时压在纸上。
        if (inkIds.length > 0 || objIds.length > 0) useDoc.setState({ selected: null });
      }
      return;
    }
    if (d.objIds.size > 0) commitMixed(pageKey, d.before, d.beforeObjs, "缩放笔迹与形状", Math.abs(d.k - 1) > 0.001);
    else commitStrokes(pageKey, d.before, "缩放笔迹", Math.abs(d.k - 1) > 0.001);
  };

  const onCancel = () => {
    const d = drag.current;
    if (!d) {
      setPath(null);
      return;
    }
    if (d.mode === "move") {
      // 手势被系统取消（换工具、双指上来）：两页都退回原样，什么都不记。
      drag.current = null;
      if (d.raf) window.cancelAnimationFrame(d.raf);
      detachWindow();
      const src = propsRef.current.pageKey;
      for (const key of d.written) previewStrokes(key, key === src ? d.before : (d.pre.get(key) ?? []));
      if (d.objIds.size > 0) previewObjects(src, d.beforeObjs);
      crossRef.current = null;
      setCrossTo(null);
      setGhost(null);
      return;
    }
    drag.current = null;
    setPath(null);
    // 中途被取消：把临时样子还原，一个字都不留。
    if (d.mode === "scale") {
      previewStrokes(pageKey, d.before);
      if (d.objIds.size > 0) previewObjects(pageKey, d.beforeObjs);
    }
  };

  /** 拖四个角：锚点是对角那个角（和批注对象的缩放手柄同一个直觉）。 */
  const startScale = (fx: number, fy: number) => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!active || !box) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const shell = (e.currentTarget as HTMLElement).closest(".page-shell") as HTMLElement | null;
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    drag.current = {
      mode: "scale",
      ids: new Set(mine?.ids ?? []),
      before: strokes,
      objIds: new Set(myObjs?.ids ?? []),
      beforeObjs: objects,
      anchor: { x: box.x + (1 - fx) * box.w, y: box.y + (1 - fy) * box.h },
      start: { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale },
      k: 1,
    };
  };

  if (!active && !box && !path) return null;

  const count = mine?.ids.length ?? 0;
  const objCount = myObjs?.ids.length ?? 0;
  const handle = (fx: number, fy: number) =>
    active && box ? (
      <span
        key={`${fx}-${fy}`}
        className="lasso-handle"
        data-h={`${fx}${fy}`}
        style={{ left: `calc(${fx * 100}% - 6px)`, top: `calc(${fy * 100}% - 6px)` }}
        onPointerDown={startScale(fx, fy)}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      />
    ) : null;

  return (
    <div
      ref={layerRef}
      className={`lasso-layer ${active ? "is-active" : ""}`}
      data-lasso={pageKey}
      data-count={count}
      data-count-obj={objCount}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onCancel}
    >
      {path && path.length > 1 && (
        <svg className="lasso-path" aria-hidden="true">
          <polyline
            points={path.map((p) => `${(p.x * scale).toFixed(1)},${(p.y * scale).toFixed(1)}`).join(" ")}
            fill="rgba(79,124,255,0.10)"
            stroke="rgba(79,124,255,0.95)"
            strokeWidth={1.4}
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {box && (
        <div
          className="lasso-frame"
          data-box={`${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.w)},${Math.round(box.h)}`}
          style={{
            left: box.x * scale,
            top: box.y * scale,
            width: Math.max(2, box.w * scale),
            height: Math.max(2, box.h * scale),
          }}
        >
          <span className="lasso-count">
            {count} 笔{objCount > 0 ? ` · ${objCount} 个形状` : ""}
          </span>
          {handle(0, 0)}
          {handle(1, 0)}
          {handle(0, 1)}
          {handle(1, 1)}
        </div>
      )}
      {box && active && (
        <div
          className="lasso-actions"
          style={{
            left: box.x * scale,
            // 框上方放不下（贴着纸顶）就落到框里第一行，绝不掉到纸外面去。
            top: Math.max(4, box.y * scale - 34),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="chip is-danger"
            data-lasso-act="delete"
            title="把圈中的笔迹和形状一起删掉（Ctrl+Z 一次就能回来）"
            onClick={() => {
              const inkIds = mine?.ids ?? [];
              const objIds = myObjs?.ids ?? [];
              if (inkIds.length === 0 && objIds.length === 0) return;
              if (objIds.length === 0) {
                deleteStrokes(pageKey, inkIds);
              } else {
                // 笔迹 + 形状一次删完，记**一条**命令：撤销一次两类一起回来。
                const beforeInk = strokesOn(pageKey);
                const beforeObjs = objectsOn(pageKey);
                const goneInk = new Set(inkIds);
                const goneObjs = new Set(objIds);
                previewStrokes(pageKey, beforeInk.filter((one) => !goneInk.has(one.id)));
                previewObjects(pageKey, beforeObjs.filter((one) => !goneObjs.has(one.id)));
                commitMixed(pageKey, beforeInk, beforeObjs, "删除圈中的内容", true);
              }
              clear();
            }}
          >
            {objCount > 0 ? `删除这 ${count} 笔 + ${objCount} 个` : `删除这 ${count} 笔`}
          </button>
          {count > 0 && (
            <button
              type="button"
              className="chip"
              data-lasso-act="fav"
              title="把圈中的这几笔连粗细、颜色、线型一起收进收藏夹（换一份文档也能放回来）"
              onClick={async () => {
                if (!mine) return;
                // 取「此刻这一页的真笔迹」而不是 props 里的旧引用：刚拖过/缩过，选中框是旧的也算得对。
                const ids = new Set(mine.ids);
                const list = strokesOn(pageKey).filter((one) => ids.has(one.id));
                const saved = await useFavorites.getState().addStrokes(list, DEFAULT_GROUP);
                if (saved) {
                  useFeedback.getState().toast(`「${saved.name}」存进收藏夹了。`, "done");
                  clear();
                } else {
                  useFeedback.getState().toast("这几笔没存进去，看看收藏夹的文件还在不在。", "warn");
                }
              }}
            >
              存这一片（{count} 笔）
            </button>
          )}
          <button type="button" className="chip" data-lasso-act="clear" onClick={clear}>
            取消选择
          </button>
        </div>
      )}
      {/* 跨页拖动时的去处提示：贴在指针右下角，说清「这一片要落到第几页」。 */}
      {crossTo !== null && ghost && (
        <div className="lasso-cross" data-cross-to={crossTo} style={{ left: ghost.x, top: ghost.y }}>
          移到第 {crossTo} 页
        </div>
      )}
    </div>
  );
}

// 鼠标右键按住拖动 = 平移页面（插4，2026-12-02 23:28 他的规格）
//
// 规格原话：「右键按下不松就是拖动，单击右键是弹出选项框」。
// 三条硬规矩，动之前先看清楚：
// 1. 按下那一刻什么都不做、也**不** preventDefault —— 一 preventDefault，原有五处右键菜单当场哑掉。
// 2. 只有「拖动过」的那一趟才吞 contextmenu，而且必须在 **window 捕获段**吞：
//    React 的 onContextMenu 一行不用改；ObjectLayer 里有 stopPropagation，冒泡段根本拦不到。
// 3. 5px 阈值是给手抖留的余量：抖 3px 不该被当成拖动、把菜单吞掉。
//
// 插19（2026-12-10 11:17 他当面报「手写笔侧键使用橡皮擦时，页面会跟着上下移动」）：
// Windows 把手写笔侧键报成 **button 2，和鼠标右键同一个位**，插4 当初只排除了 touch，
// 于是侧键既被 useInkInput 认成橡皮、又被这里当成右键平移 —— 又擦又滚。
// 现在：**笔（pointerType==="pen"）一律不平移**，只把这一趟随后的 contextmenu 吞掉。
// 鼠标右键的行为一行没改。
//
// 位置改 scrollLeft/scrollTop，并且「自攒浮点再写回」：滚动位置是整数，
// 慢速拖动时每帧都 += 一个不到 1px 的位移，原地加会被截成 0，实测少走 18%。
// 这里改成「起点位置 + 累计位移」，不受量化影响。
import { stopScrollFling } from "./useTouchGesture";

/** 位移超过这么多 CSS 像素才算拖动（手抖不算）。 */
export const PAN_THRESHOLD = 5;
/** 拖完这一趟之后，这段时间内来的 contextmenu 一律吞掉（Chromium 在 mouseup 之后才发它）。 */
const SWALLOW_WINDOW = 300;

/**
 * 把「右键拖动 = 平移」挂到画布滚动容器上，返回卸载函数。
 * 不做全局：铅笔盒自己的右键/中键用途不受影响。
 */
export function installRightDragPan(el: HTMLElement): () => void {
  let armed = false;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseLeft = 0;
  let baseTop = 0;
  let swallow = false;
  let swallowTimer = 0;
  /** 笔侧键正按着：这一段既不平移、也不让菜单出来（抬笔那一下才算结束）。 */
  let penHeld = false;

  /** 重新起算「这段内来的 contextmenu 吞掉」（一次 contextmenu 会把 swallow 用掉，所以要能续）。 */
  const armSwallow = () => {
    swallow = true;
    window.clearTimeout(swallowTimer);
    swallowTimer = window.setTimeout(() => {
      swallow = false;
    }, SWALLOW_WINDOW);
  };

  // 笔侧键抬起：这一趟的 contextmenu 可能是抬笔之后才到的（Windows 就是），所以从抬起这一刻再给一段。
  const penUp = (e: PointerEvent) => {
    if (!penHeld || e.pointerType !== "pen") return;
    penHeld = false;
    armSwallow();
    window.removeEventListener("pointerup", penUp, true);
    window.removeEventListener("pointercancel", penUp, true);
  };

  const move = (e: PointerEvent) => {
    // 兜底：混用笔和鼠标时，鼠标右键已经 arm 了也不许笔事件推滚动。
    if (e.pointerType === "pen") return;
    if (!armed) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!dragging) {
      if (Math.hypot(dx, dy) < PAN_THRESHOLD) return;
      dragging = true;
      el.classList.add("is-panning");
    }
    // 拖左（dx 为负）⇒ 内容跟着手往左走 ⇒ scrollLeft 变大。
    const wantLeft = baseLeft - dx;
    const wantTop = baseTop - dy;
    el.scrollLeft = Math.round(wantLeft);
    el.scrollTop = Math.round(wantTop);
    // 撞到边界：把基准拉回来，否则往回拖要先「空走」掉超出那一段。
    if (Math.abs(el.scrollLeft - wantLeft) > 1) baseLeft = el.scrollLeft + dx;
    if (Math.abs(el.scrollTop - wantTop) > 1) baseTop = el.scrollTop + dy;
  };

  const end = () => {
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    if (dragging) {
      // 这一趟是拖动：随后的 contextmenu 吞掉，光标复原。
      armSwallow();
      el.classList.remove("is-panning");
    }
    armed = false;
    dragging = false;
  };

  const down = (e: PointerEvent) => {
    if (e.button !== 2 || e.pointerType === "touch") return;
    // 手写笔侧键 = 橡皮（useInkInput 认这一条）。这里一格都不许滚：
    // 不 arm、不 preventDefault（preventDefault 会把橡皮那条路上的其它监听一起打哑）、不碰 scroll。
    if (e.pointerType === "pen") {
      penHeld = true;
      armSwallow(); // 有的平台按下就发 contextmenu，按住期间也要吞
      window.addEventListener("pointerup", penUp, true);
      window.addEventListener("pointercancel", penUp, true);
      return;
    }
    // 页面还在靠惯性自己滑：先停住，否则基准位置一直在变，拖起来会飘。
    stopScrollFling();
    armed = true;
    dragging = false;
    startX = e.clientX;
    startY = e.clientY;
    baseLeft = el.scrollLeft;
    baseTop = el.scrollTop;
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", end, true);
    window.addEventListener("pointercancel", end, true);
  };

  // 捕获段：比 React 的 onContextMenu、也比 ObjectLayer 的 stopPropagation 都早。
  const onContextMenu = (e: MouseEvent) => {
    // 拖动中就来（有的平台按下就发）也要吞；正常 Windows 是 mouseup 之后才发。
    if (!swallow && !(armed && dragging)) return;
    swallow = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  el.addEventListener("pointerdown", down);
  window.addEventListener("contextmenu", onContextMenu, true);
  return () => {
    el.removeEventListener("pointerdown", down);
    window.removeEventListener("contextmenu", onContextMenu, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    window.removeEventListener("pointerup", penUp, true);
    window.removeEventListener("pointercancel", penUp, true);
    window.clearTimeout(swallowTimer);
    penHeld = false;
    el.classList.remove("is-panning");
  };
}

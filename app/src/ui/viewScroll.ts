// 「画面停在哪一页」这件事只在这里算，别处不要再抄一份。
//
// 上一轮留下的毛病：打开文档时状态栏写着上次那页，画面却停在第 1 页，
// 老师照着屏幕写字，字落到了看不见的那一页上。修法就是下面两个函数：
//   placePage —— 真的把那一页的页首滚到容器顶部（误差 ≤ 8px）；
//   settleView —— 一直摆到「摆稳了」才放行落笔。
import { useDoc } from "../store/doc";

/** 摆到哪一页的页首跟容器顶部对齐时，允许差多少像素。 */
export const ALIGN_TOLERANCE = 8;

/**
 * 把第 page 页（1 开始）的页首滚到容器顶部。
 * 返回和顶部还差多少像素（正数表示这一页还在下面），摆成功时绝对值 ≤ 8。
 */
export function placePage(root: HTMLElement, page: number): number | null {
  const shell = root.querySelector<HTMLElement>(`.page-shell[data-page="${page}"]`);
  if (!shell) return null;
  const delta = shell.getBoundingClientRect().top - root.getBoundingClientRect().top;
  if (Math.abs(delta) > 0.5) root.scrollTop += delta;
  const after = shell.getBoundingClientRect().top - root.getBoundingClientRect().top;
  return Math.round(after * 10) / 10;
}

/** 画面里「在中间」的那一页（1 开始），和滚轮滚动时用的是同一个算法。 */
export function centeredPage(root: HTMLElement): number {
  const nodes = root.querySelectorAll<HTMLElement>(".page-shell");
  const middle = root.scrollTop + root.clientHeight / 2;
  let best = 1;
  let bestDistance = Number.POSITIVE_INFINITY;
  nodes.forEach((node) => {
    const center = node.offsetTop + node.offsetHeight / 2;
    const distance = Math.abs(center - middle);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = Number(node.dataset.page ?? "1");
    }
  });
  return best;
}

/**
 * 跳到第 page 页（1 开始）：翻页按钮、页码输入框、缩略图、目录、书签都走这里。
 * 一定要「真的滚过去」，不能只改内存里的页码 —— 那正是这一轮要修的毛病。
 */
export function jumpToPage(page: number): void {
  const el = document.querySelector<HTMLElement>(".canvas-scroll");
  useDoc.getState().setCurrentPage(page);
  if (!el) return;
  useDoc.getState().setViewReady(false);
  const stop = settleView(el, page);
  window.setTimeout(stop, 1500);
}

/** 摆好画面的时刻。滚动事件在摆好后的这一小段里还要再来一次，别让它把页码改掉。 */
export const viewClock = { settledAt: 0 };

/**
 * 一直摆到稳：页面数量、缩放、页序变了以后布局会跟着变，所以多摆几帧。
 * 连续两帧都对得上（≤8px）才算摆好，然后才把落笔放行。
 */
export function settleView(root: HTMLElement, page: number): () => void {
  let frames = 0;
  let good = 0;
  let stopped = false;
  let raf = 0;
  const tick = () => {
    if (stopped) return;
    const delta = placePage(root, page);
    frames++;
    if (delta !== null && Math.abs(delta) <= ALIGN_TOLERANCE) good++;
    else good = 0;
    if (good >= 2 || frames >= 40) {
      viewClock.settledAt = performance.now();
      useDoc.getState().setViewReady(true);
      return;
    }
    raf = window.requestAnimationFrame(tick);
  };
  raf = window.requestAnimationFrame(tick);
  return () => {
    stopped = true;
    if (raf) window.cancelAnimationFrame(raf);
  };
}

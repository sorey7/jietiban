// 双指缩放的「手势中 / 提交」交接（S23）。
//
// 为什么要有这个文件：手势进行中只改 CSS transform（GPU 合成，不重排、不重建位图），
// 松手（或 120ms 没动静）才提交真实 zoom。提交那一刻有两件事必须**同一帧**完成：
//   1) 按新倍率重排后的滚动位置（把两指中点钉在同一个文档位置）；
//   2) 把临时 transform 撤掉。
// 第 2 件事只能由 CanvasArea 的 layout effect 做——它跑在 React 改完 DOM、浏览器出图之前，
// 早一帧（transform 撤了但还没重排）= 画面先缩回去一下，晚一帧 = 先放大一下，都是肉眼可见的跳。
// 所以这里只放一个「待办」，两边共用。
export interface PinchCommit {
  /** 要提交的倍率（已取整、已夹到 20~400）。 */
  zoom: number;
  /** 提交后的倍率 ÷ 手势开始时的倍率。 */
  k: number;
  /** 松手时两指中点（client 坐标）。 */
  mid: { x: number; y: number };
  /** 松手时滚动容器的位置（client 坐标）。 */
  view: { left: number; top: number };
  /** 手势开始时两指中点对应的文档坐标（内容坐标系）。 */
  anchorX: number;
  anchorY: number;
  /**
   * 内容原点在滚动内容里的偏移（`.canvas-scroll` 的 padding，见 useTouchGesture.arm）。
   * 提交时要加回来：scrollTop = padY + anchorY×k − (mid.y − view.top)。
   * 漏掉它，放大 k 倍就整体偏 28×(k−1) px（S32-a 的「往下跳一点」）。
   */
  padX: number;
  padY: number;
  /** 挂着 transform 的那个元素，提交后由 CanvasArea 把 transform 撤掉。 */
  el: HTMLElement;
}

export const pinchView = {
  pending: null as PinchCommit | null,
  /** 上一次双指提交成功的时刻。CanvasArea 的「保持中点」逻辑要让路 120ms。 */
  settledAt: 0,
};

// 选中一笔时纸面上的提示（插13-班1，判据 E1）。
//
// 为什么要有这一层：1.0.5 以前点中一笔，只有左下角冒一条面板，纸面上一点变化都没有
// （选中前后同一块截图 hash 一字不差），于是「点了跟没点一样」，用户自然觉得「不能改」。
// 这里只画一个虚线框 + 四个角点：**只画不存**、不进 `笔迹.json`、不进撤销栈、不进导出
// （导出走 pdf/，不读 inkSel）。所以它压在墨迹层之上、事件层之下，pointer-events 一律 none。
import { useMemo } from "react";
import { boxOfStrokes } from "../ink/lasso";
import type { Stroke } from "../ink/types";
import { useUi } from "../store/ui";

interface Props {
  /** 原件页号，跟 `inkSel.page` 是同一套键。 */
  pageKey: number;
  /** 一个页面点显示成多少屏幕像素（和墨迹层同一个倍率）。 */
  scale: number;
  /** 这一页的笔迹（PageStage 已经订阅过，直接传进来，省一次订阅）。 */
  strokes: Stroke[];
}

export function InkSelFrame({ pageKey, scale, strokes }: Props) {
  const sel = useUi((s) => s.inkSel);
  const box = useMemo(() => {
    if (!sel || sel.page !== pageKey) return null;
    const one = strokes.find((s) => s.id === sel.id);
    if (!one) return null;
    const raw = boxOfStrokes([one]);
    if (!raw) return null;
    // 外框要包住笔迹本身的粗细（一笔竖线在 bbox 里宽度是 0），再留 3 点呼吸。
    // 老笔迹可能没有 width 字段（判据 E8）：读成 NaN 会把整个框算成 NaN，所以先兜底成 0。
    const halfWidth = Number.isFinite(one.width) ? one.width / 2 : 0;
    const pad = Math.max(halfWidth, 2) + 3;
    return { x: raw.x - pad, y: raw.y - pad, w: raw.w + pad * 2, h: raw.h + pad * 2, id: one.id };
  }, [sel, pageKey, strokes]);

  if (!box) return null;

  const dot = (fx: number, fy: number) => (
    <span
      key={`${fx}-${fy}`}
      className="ink-sel-dot"
      data-h={`${fx}${fy}`}
      style={{ left: `calc(${fx * 100}% - 3px)`, top: `calc(${fy * 100}% - 3px)` }}
    />
  );

  return (
    <div
      className="ink-sel-frame"
      data-ink-frame={box.id}
      // 页面点坐标，尺子拿它对账（别用屏幕像素，缩放一变就对不上）。
      data-box={`${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.w)},${Math.round(box.h)}`}
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: Math.max(2, box.w * scale),
        height: Math.max(2, box.h * scale),
      }}
    >
      {dot(0, 0)}
      {dot(1, 0)}
      {dot(0, 1)}
      {dot(1, 1)}
    </div>
  );
}

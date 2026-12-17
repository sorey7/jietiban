// 直尺的尺身（S27）。挂在页面上，跟着那一页缩放、滚动。
//
// 三层结构，位置都以「尺边中点为原点、尺长方向为 x 轴」：
//   .ruler-strip  可见的长条，从尺边往上长（局部 y 从 -厚 到 0），不接事件
//   .ruler-grab   上面那截「抓手」，按住拖整体；留出贴边 16 点不接事件，笔尖才画得下去
//   .ruler-knob   两端的圆把手，按住转角度，按 Shift 按 15° 一档
import { useRef } from "react";
import { useUi } from "../store/ui";
import { normalizeAngle, RULER_KNOB, RULER_THICK, snapAngle } from "./ruler";

type Drag =
  | { mode: "move"; x: number; y: number; xPt: number; yPt: number }
  | { mode: "rotate"; cx: number; cy: number; angle: number; bearing: number };

interface Props {
  /** 这一页的原件页号。尺子只画在它锚定的那一页上。 */
  pageKey: number;
  /** 一点多少屏幕像素。 */
  scale: number;
}

export function RulerLayer({ pageKey, scale }: Props) {
  const ruler = useUi((s) => s.ruler);
  const setRuler = useUi((s) => s.setRuler);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  if (!ruler.on || ruler.pageKey !== pageKey) return null;

  const len = Math.max(40, ruler.lenPt * scale);
  const thick = RULER_THICK * scale;
  const knob = RULER_KNOB * scale;
  // 抓手只占靠里的那一截：贴边 16 点留给笔，不然笔尖一碰尺边就被尺子抢走。
  const grabH = Math.max(6, thick - 16 * scale);

  const onMoveDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode: "move", x: e.clientX, y: e.clientY, xPt: ruler.xPt, yPt: ruler.yPt };
  };

  /**
   * 按住一端转角度。这里记的是「按下时指针相对轴心的方位角」，转的是**方位角的变化量**，
   * 不是「把尺子的方向直接对到指针上」——把手装在尺身中线，跟尺边差着半个厚度（约 8.7°），
   * 一按下就对指针的话，尺子会先自己跳一下。按变化量走，按下那一刻是「零位移」，不跳。
   */
  const onKnobDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const root = rootRef.current?.getBoundingClientRect();
    if (!root) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // 0×0 的定位点就是旋转轴（尺边中点），转的时候它不会动，量一次就够。
    drag.current = {
      mode: "rotate",
      cx: root.left,
      cy: root.top,
      angle: ruler.angle,
      bearing: (Math.atan2(e.clientY - root.top, e.clientX - root.left) * 180) / Math.PI,
    };
  };

  const onDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === "move") {
      // 位移在屏幕上是各向同性的，旋转不影响它，直接除缩放比例就是点数。
      setRuler({ xPt: d.xPt + (e.clientX - d.x) / scale, yPt: d.yPt + (e.clientY - d.y) / scale });
      return;
    }
    const bearing = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI;
    const deg = normalizeAngle(d.angle + (bearing - d.bearing));
    setRuler({ angle: e.shiftKey ? snapAngle(deg) : deg });
  };

  const onDragUp = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      ref={rootRef}
      className="ruler"
      data-ruler={pageKey}
      data-angle={ruler.angle}
      style={{
        left: ruler.xPt * scale,
        top: ruler.yPt * scale,
        transform: `rotate(${ruler.angle}deg)`,
      }}
    >
      <div className="ruler-strip" style={{ left: -len / 2, top: -thick, width: len, height: thick }}>
        <div className="ruler-edge" style={{ height: Math.max(1, 2 * scale) }} />
      </div>
      <div
        className="ruler-grab"
        style={{ left: -len / 2 + knob / 2, top: -thick, width: Math.max(8, len - knob), height: grabH }}
        onPointerDown={onMoveDown}
        onPointerMove={onDragMove}
        onPointerUp={onDragUp}
        onPointerCancel={onDragUp}
      >
        <span className="ruler-grip" />
      </div>
      {[-1, 1].map((sign) => (
        <div
          key={sign}
          className="ruler-knob"
          style={{
            left: sign * (len / 2) - knob / 2,
            top: -thick / 2 - knob / 2,
            width: knob,
            height: knob,
          }}
          onPointerDown={onKnobDown}
          onPointerMove={onDragMove}
          onPointerUp={onDragUp}
          onPointerCancel={onDragUp}
        />
      ))}
    </div>
  );
}

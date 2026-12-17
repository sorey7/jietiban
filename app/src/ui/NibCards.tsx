// 笔尖形状三选（圆头 / 斜头 / 平头）。和「笔尖粗细怎么变」那张卡片分开摆：
// 一个是横截面形状，一个是粗细随压力的变化，两件事可以自由组合。
// 三个小示意是用 SVG 现画的，不引图片，反色时颜色跟着主题走。
import { NIB_SHAPES, type NibShape } from "../ink/nib";

interface Props {
  value?: NibShape;
  onPick: (nib: NibShape) => void;
  /** 反色时线条要用浅色，否则黑底上一条黑线看不见。 */
  invert?: boolean;
}

/** 每一格里的示意：同一根「竖着再横着」的折线，三种笔尖画出来的粗细不一样。 */
function NibSample({ nib, color }: { nib: NibShape; color: string }) {
  if (nib === "chisel") {
    return (
      <svg viewBox="0 0 40 18" width="40" height="18" aria-hidden="true">
        <path d="M10 2 L10 14" stroke={color} strokeWidth="4.4" strokeLinecap="butt" fill="none" />
        <path d="M10 14 L34 14" stroke={color} strokeWidth="1.3" strokeLinecap="butt" fill="none" />
      </svg>
    );
  }
  const width = nib === "flat" ? 3.2 : 3.2;
  return (
    <svg viewBox="0 0 40 18" width="40" height="18" aria-hidden="true">
      <path
        d="M10 2 L10 14 L34 14"
        stroke={color}
        strokeWidth={width}
        strokeLinecap={nib === "flat" ? "butt" : "round"}
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export function NibCards({ value, onPick, invert }: Props) {
  const color = invert ? "#e5e7eb" : "#111827";
  return (
    <div className="nib-cards" role="group" aria-label="笔尖形状">
      {NIB_SHAPES.map((one) => (
        <button
          key={one.id}
          type="button"
          className={`nib-card ${(value ?? "round") === one.id ? "is-on" : ""}`}
          data-nib={one.id}
          title={`${one.label} · ${one.note}`}
          aria-pressed={(value ?? "round") === one.id}
          onClick={() => onPick(one.id)}
        >
          <NibSample nib={one.id} color={color} />
          <span className="nib-card-label">{one.label}</span>
        </button>
      ))}
    </div>
  );
}

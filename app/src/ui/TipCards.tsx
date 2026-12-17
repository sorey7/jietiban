// 笔尖三选：三张并排的卡片，每张带一条示意曲线（宽 → 窄 / 忽粗忽细 / 竖粗横细）。
// 曲线是用 SVG 现画的，不引图片；颜色跟着主题，所以反色、浅色主题都不会变成一坨黑。
import { TIP_MODES, type TipMode } from "../ink/tip";

/** 三种笔尖各画一条示意：横着过去，线下面就是粗细包络。 */
function Sample({ mode }: { mode: TipMode }) {
  const top: string[] = [];
  const bottom: string[] = [];
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let f = 1;
    if (mode === "variable") f = 0.35 + 0.65 * Math.sin(t * Math.PI);
    if (mode === "calligraphy") {
      // 竖粗横细：这一条示意线走的是「上坡 → 平 → 下坡」，平的地方正好细下去。
      const slope = Math.abs(Math.cos(t * Math.PI * 2));
      f = 0.32 + 0.68 * slope;
      const fade = Math.min(1, 6 * t, 6 * (1 - t));
      f *= 0.45 + 0.55 * fade;
    }
    const x = 4 + t * 92;
    const y = 15;
    const w = 1 + f * 6;
    top.push(`${x.toFixed(1)},${(y - w / 2).toFixed(1)}`);
    bottom.push(`${x.toFixed(1)},${(y + w / 2).toFixed(1)}`);
  }
  const d = `M ${top.join(" L ")} L ${bottom.reverse().join(" L ")} Z`;
  return (
    <svg className="tip-sample" viewBox="0 0 100 30" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export function TipCards({ value, onChange }: { value: TipMode; onChange: (next: TipMode) => void }) {
  return (
    <div className="tip-cards" role="radiogroup" aria-label="笔尖">
      {TIP_MODES.map((mode) => (
        <button
          key={mode.id}
          type="button"
          role="radio"
          aria-checked={value === mode.id}
          className={`tip-card ${value === mode.id ? "is-on" : ""}`}
          title={mode.note}
          onClick={() => onChange(mode.id)}
        >
          <Sample mode={mode.id} />
          <span className="tip-name">{mode.label}</span>
        </button>
      ))}
    </div>
  );
}

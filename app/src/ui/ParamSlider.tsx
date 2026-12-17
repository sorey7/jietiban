// 一条「滑条 + 档位按钮 + 数字框 + 右边的当前值」。
// 钢笔、荧光笔、橡皮、形状的描边和填充都用这一套，不一个工具一种长相。
// 单位只有 pt 和 % 两种，这里不做任何单位换算（写多少就是多少）。
import { useEffect, useRef } from "react";

interface Props {
  label: string;
  /** 当前值，粗细是点，透明度是 0~100 的百分数。 */
  value: number;
  min: number;
  max: number;
  step: number;
  /** 单位，画在数字后面：粗细是 "pt"，透明度是 "%"，橡皮半径是 "点"（S24）。 */
  unit: string;
  /** 档位按钮，点一下直接跳到那个值。 */
  presets: number[];
  onChange: (next: number) => void;
  /**
   * 插30：拖动滑条中途（range 的 input 事件）每动一步调一次；不传就还是走 onChange。
   * 形状线宽行用它做「拖动中只预览不记撤销」。
   */
  onLive?: (next: number) => void;
  /**
   * 插30：松手 / 键盘一次调整结束（原生 change 事件）时调一次。
   * 档位按钮和数字框不走这里，仍走 onChange（一步一条撤销）。
   */
  onCommit?: () => void;
  /** 滑条旁边那句灰字。 */
  hint?: string;
}

/** 2.2 就显示 2.2、14 就显示 14，不硬加小数点，也不四舍五入成整数。 */
export function formatValue(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function ParamSlider({ label, value, min, max, step, unit, presets, onChange, onLive, onCommit, hint }: Props) {
  const shown = formatValue(value);
  const rangeRef = useRef<HTMLInputElement | null>(null);
  const commitRef = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    commitRef.current = onCommit;
  });
  // 原生 change：range 松手（或键盘一次调整结束）时才触发，和 input 的连续触发分得开。
  useEffect(() => {
    const el = rangeRef.current;
    if (!el) return;
    const onNativeChange = () => commitRef.current?.();
    el.addEventListener("change", onNativeChange);
    return () => el.removeEventListener("change", onNativeChange);
  }, []);
  const norm = (raw: number) => Math.min(max, Math.max(min, Math.round(raw * 10) / 10));
  const commit = (raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    onChange(Math.min(max, Math.max(min, Math.round(n * 10) / 10)));
  };
  return (
    <div className="param-slider">
      <div className="params-label">
        <span>{label}</span>
        <span className="params-value" data-value={shown}>
          {shown} {unit}
        </span>
      </div>
      <input
        ref={rangeRef}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => {
          const next = norm(Number(e.target.value));
          if (onLive) onLive(next);
          else onChange(next);
        }}
      />
      <div className="params-presets">
        {presets.map((one) => (
          <button
            key={one}
            type="button"
            className={`preset ${Math.abs(one - value) < 0.05 ? "is-on" : ""}`}
            onClick={() => onChange(one)}
            title={`${formatValue(one)} ${unit}`}
          >
            {formatValue(one)}
          </button>
        ))}
        <input
          className="params-box"
          type="number"
          min={min}
          max={max}
          step={step}
          value={shown}
          aria-label={`${label}（直接填数字）`}
          onChange={(e) => commit(e.target.value)}
        />
      </div>
      {hint && <div className="params-hint">{hint}</div>}
    </div>
  );
}

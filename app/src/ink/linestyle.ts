// 笔迹的线型（S29）：实线 / 虚线 / 波浪线 / 删除线。
//
// 屏幕（ink/stroke.ts）、活笔层（ink/liveInk.ts）、导出 PDF（pdf/export.ts）三处
// 都从这一份「把一串采样点切成几段要填的轮廓」里拿结果，所以屏幕上什么样、纸上就什么样。
//
// 三条边界：
//  1) 实线原样返回整串点（一段），已有的实线路径一个像素都没变；
//  2) 只改「采样点数组」，不动 Stroke 结构、不动 ink/render.ts、不动橡皮命中判定
//     （橡皮和导出仍按原始点算，见 ink/outline.ts 开头那两条约定）；
//  3) 全是纯函数，不碰 React、不碰画布。
import type { Sample } from "./stroke";
import type { StrokeLineStyle } from "./types";

export const LINE_STYLES: { id: StrokeLineStyle; label: string }[] = [
  { id: "solid", label: "实线" },
  { id: "dashed", label: "虚线" },
  { id: "wavy", label: "波浪" },
  { id: "strike", label: "删除线" },
];

export function isLineStyle(value: unknown): value is StrokeLineStyle {
  return value === "solid" || value === "dashed" || value === "wavy" || value === "strike";
}

/** 旧笔迹没有 line 字段：一律按实线读，绝不抛错。 */
export function lineOf(value: unknown): StrokeLineStyle {
  return isLineStyle(value) ? value : "solid";
}

export function lineLabel(value: StrokeLineStyle): string {
  return LINE_STYLES.find((one) => one.id === value)?.label ?? "实线";
}

/** 一段实线的长度与空白长度：都跟着笔宽走，细笔不至于碎成点，粗笔不至于连成一片。 */
function dashOn(w: number): number {
  return Math.max(3.2, w * 1.9);
}
function dashGap(w: number): number {
  return Math.max(2.4, w * 1.15);
}

/** 波浪的振幅与周期（页面点）。振幅夹在 2~5 点，太细看不出来、太大就成锯齿了。 */
function waveAmp(w: number): number {
  return Math.min(5, Math.max(2, w * 0.42));
}
function wavePeriod(w: number): number {
  return Math.max(9, w * 1.8);
}

/** 删除线：沿笔迹中心划一条细线，粗细压在 1.4~3.4 点。 */
function strikeWidth(w: number): number {
  return Math.min(3.4, Math.max(1.4, w * 0.22));
}

function lerpSample(a: Sample, b: Sample, t: number): Sample {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    w: a.w + (b.w - a.w) * t,
  };
}

/**
 * 虚线：按弧长一段实、一段空。
 * 切点落在两采样点之间时插一个新采样点，所以虚线两头不会因为采样稀疏而长短不齐。
 */
function dashRuns(samples: Sample[]): Sample[][] {
  const runs: Sample[][] = [];
  let run: Sample[] = [samples[0]];
  let phase = 0; // 当前这一段已经走了多长
  let on = true; // 现在处在「实」还是「空」
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) {
      if (on) run.push(b);
      continue;
    }
    let t = 0;
    let guard = 0;
    while (t < 1 && guard++ < 512) {
      const need = (on ? dashOn(b.w) : dashGap(b.w)) - phase;
      const remain = (1 - t) * len;
      if (remain <= need) {
        phase += remain;
        t = 1;
        if (on) run.push(b);
        break;
      }
      const cut = t + need / len;
      const c = lerpSample(a, b, cut);
      if (on) {
        run.push(c);
        if (run.length > 1) runs.push(run);
        else runs.push([c]);
        run = [];
      } else {
        // 空白结束：新的实线从切点起，保证空白正好那么长。
        run = [c];
      }
      on = !on;
      phase = 0;
      t = cut;
    }
  }
  if (on && run.length > 0) runs.push(run);
  return runs;
}

/**
 * 波浪线：沿笔迹路径做正弦偏移（法向 ±振幅），**不是**两条平行线。
 * 偏移长度从起笔算起，所以整条的周期是连续的；起笔那个点偏移 0，落笔位置不变。
 */
function waveSamples(samples: Sample[]): Sample[] {
  const n = samples.length;
  const out: Sample[] = new Array(n);
  let travel = 0;
  for (let i = 0; i < n; i++) {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const nx = len < 1e-6 ? 0 : -dy / len;
    const ny = len < 1e-6 ? 0 : dx / len;
    if (i > 0) travel += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
    const w = samples[i].w;
    const off = Math.sin((travel / wavePeriod(w)) * Math.PI * 2) * waveAmp(w);
    out[i] = { x: samples[i].x + nx * off, y: samples[i].y + ny * off, w };
  }
  return out;
}

/**
 * 把采样点按线型切成「要填的轮廓段」。实线永远返回 [原样那一段]。
 * 调用方逐段 outlinePoints + fill 就行（导出 PDF 走同一份）。
 */
export function styleRuns(samples: Sample[], line: StrokeLineStyle): Sample[][] {
  if (samples.length === 0) return [];
  if (line === "dashed") return dashRuns(samples);
  if (line === "wavy") return [waveSamples(samples)];
  if (line === "strike") return [samples.map((s) => ({ x: s.x, y: s.y, w: strikeWidth(s.w) }))];
  return [samples];
}

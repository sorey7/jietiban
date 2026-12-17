// 屏幕反色用的颜色换算。
// 只影响「画在屏幕上」的颜色：导出的 PDF 一律用笔迹原本的颜色，绝不经过这里。
//
// 两条约定：
// 1. 页面位图（PDF 那层）用浏览器的 CSS 滤镜 INVERT_FILTER，白纸变黑、黑字变白，
//    带颜色的插图色相也基本保得住。
// 2. 笔迹是矢量描出来的，不走滤镜，按同一套矩阵自己算颜色，
//    这样「反色后这一笔是什么颜色」是能算出来、能测出来的确定值。

/** 页面位图那块画布用的滤镜。笔迹的颜色换算必须和它等价。 */
export const INVERT_FILTER = "invert(1) hue-rotate(180deg)";

/** 屏幕反色时页面和笔迹的底色，和 CSS 里 --paper-invert 一致。 */
export const INVERT_PAPER = "#000000";

function clampByte(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

/** 把 #rgb / #rrggbb 拆成三个 0~255 的数；不是这个格式就返回 null。 */
export function parseHex(hex: string): [number, number, number] | null {
  const text = hex.trim();
  if (!text.startsWith("#")) return null;
  const body = text.slice(1);
  if (body.length === 3) {
    const r = parseInt(body[0] + body[0], 16);
    const g = parseInt(body[1] + body[1], 16);
    const b = parseInt(body[2] + body[2], 16);
    if ([r, g, b].every((n) => Number.isFinite(n))) return [r, g, b];
    return null;
  }
  if (body.length === 6) {
    const r = parseInt(body.slice(0, 2), 16);
    const g = parseInt(body.slice(2, 4), 16);
    const b = parseInt(body.slice(4, 6), 16);
    if ([r, g, b].every((n) => Number.isFinite(n))) return [r, g, b];
    return null;
  }
  return null;
}

/**
 * 反色后的 RGB。
 * 先按 invert(1) 把每个通道翻过来（r → 255−r），再用 hue-rotate(180deg)。
 * 后一步的系数就是 CSS 滤镜规范里 θ=180 的那组（cos=−1、sin=0），
 * 所以纯黑会变成纯白、纯白变成纯黑，红的还是偏红，不会变成青。
 */
export function invertRgb(r: number, g: number, b: number): [number, number, number] {
  const r1 = 255 - clampByte(r);
  const g1 = 255 - clampByte(g);
  const b1 = 255 - clampByte(b);
  const nr = -0.574 * r1 + 1.43 * g1 + 0.144 * b1;
  const ng = 0.426 * r1 + 0.43 * g1 + 0.144 * b1;
  const nb = 0.426 * r1 + 1.43 * g1 - 0.856 * b1;
  return [clampByte(nr), clampByte(ng), clampByte(nb)];
}

function toHex(r: number, g: number, b: number): string {
  const part = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** 反色后的颜色写法。认不出来就原样返回，画出来至少还看得见。 */
export function invertHex(hex: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const out = invertRgb(rgb[0], rgb[1], rgb[2]);
  return toHex(out[0], out[1], out[2]);
}

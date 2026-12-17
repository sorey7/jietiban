// 颜色换算：界面上的 #rrggbb 换成 pdf-lib 要的 0~1 三个分量。
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const n = Number.parseInt(full, 16);
  if (Number.isNaN(n)) return { r: 0, g: 0, b: 0 };
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

/** 白色纸面与某个颜色按 alpha 混合后的实色，画在小图预览里用。 */
export function blendOnPaper(hex: string, alpha: number): Rgb {
  const c = hexToRgb(hex);
  return {
    r: c.r * alpha + (1 - alpha),
    g: c.g * alpha + (1 - alpha),
    b: c.b * alpha + (1 - alpha),
  };
}

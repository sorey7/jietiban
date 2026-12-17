// 文字怎么折行：屏幕上画、导出 PDF 都用这一份算法，
// 所以屏幕上看到的行数、导出后纸上的行数一定一致，不会「屏幕上三行、纸上四行」。
// 中文字一个一个排，西文按字母算窄一点，这个估计和黑体、雅黑都差不多。

/** 一行的行高是字号的 1.35 倍，宽高都按点算。 */
export function lineHeight(size: number): number {
  return size * 1.35;
}

/** 一个字占多宽：中日韩整字按一个字号宽，西文按 0.56，空格 0.3。 */
export function charWidth(ch: string, size: number): number {
  const code = ch.codePointAt(0) ?? 0;
  if (ch === " " || ch === "\t") return size * 0.3;
  if (code < 0x2e80) return size * 0.56;
  return size;
}

export function measure(text: string, size: number): number {
  let total = 0;
  for (const ch of text) total += charWidth(ch, size);
  return total;
}

/**
 * 按宽度折行。保留原文里的换行；一个西文单词尽量不拆开，
 * 但一个词比整行还宽的时候就按字符硬拆，免得冲出框外。
 */
export function wrapText(text: string, width: number, size: number): string[] {
  if (width <= 0) return [];
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (paragraph.length === 0) {
      out.push("");
      continue;
    }
    let line = "";
    let lineWidth = 0;
    for (const ch of paragraph) {
      const w = charWidth(ch, size);
      if (lineWidth + w > width && line.length > 0) {
        // 遇到西文单词就在空格处断开，找不到空格才硬拆。
        const cut = line.lastIndexOf(" ");
        if (cut > 0 && ch !== " ") {
          out.push(line.slice(0, cut));
          line = line.slice(cut + 1) + ch;
          lineWidth = measure(line, size);
          continue;
        }
        out.push(line);
        line = ch;
        lineWidth = w;
        continue;
      }
      line += ch;
      lineWidth += w;
    }
    out.push(line);
  }
  return out;
}

/** 一段文字在给定宽度下要占多高（点）。 */
export function textHeight(text: string, width: number, size: number): number {
  const rows = wrapText(text, width, size);
  return Math.max(lineHeight(size), rows.length * lineHeight(size));
}

/** 文字外框自动长高时用：只加行，不动上下位置。 */
export function fitTextHeight(text: string, width: number, size: number, min: number): number {
  return Math.max(min, textHeight(text, width, size) + size * 0.4);
}

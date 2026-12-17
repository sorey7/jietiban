// 半透明。
// 注意：pdf-lib 1.17.1 的 drawLine / drawRectangle / drawCircle / drawSvgPath 虽然接受
// opacity 参数，但根本不往 PDF 里写 /ca（拿脚本量过：ExtGState 0 个、内容流里 0 个 gs），
// 所以屏幕上半透明的笔迹、填充，导出后会变成实色。这里自己塞一份 ExtGState，
// 再用内容流里的 q / GS gs / Q 把这段包起来——这是 PDF 标准的做法，任何阅读器都认。
import { PDFOperator, PDFOperatorNames as Ops, type PDFName, type PDFPage } from "pdf-lib";

const cache = new WeakMap<PDFPage, Map<number, PDFName>>();

/** 取（或建）这一页上透明度为 alpha 的 ExtGState，返回它的名字。 */
function gsName(page: PDFPage, alpha: number): PDFName {
  let byPage = cache.get(page);
  if (!byPage) {
    byPage = new Map();
    cache.set(page, byPage);
  }
  const key = Math.round(alpha * 100) / 100;
  const hit = byPage.get(key);
  if (hit) return hit;
  const dict = page.doc.context.obj({ Type: "ExtGState", ca: key, CA: key });
  const name = page.node.newExtGState(`GS`, dict);
  byPage.set(key, name);
  return name;
}

/** 画之前调用：透明度 < 1 就压一段 q / gs，返回 true 表示画完要收 Q。 */
export function beginAlpha(page: PDFPage, alpha: number): boolean {
  if (!(alpha < 0.995)) return false;
  page.pushOperators(
    PDFOperator.of(Ops.PushGraphicsState),
    PDFOperator.of(Ops.SetGraphicsStateParams, [gsName(page, alpha)]),
  );
  return true;
}

export function endAlpha(page: PDFPage, opened: boolean): void {
  if (opened) page.pushOperators(PDFOperator.of(Ops.PopGraphicsState));
}

/** 包一段画的动作，里面的图元都用这个透明度。 */
export function withAlpha(page: PDFPage, alpha: number, draw: () => void): void {
  const opened = beginAlpha(page, alpha);
  try {
    draw();
  } finally {
    endAlpha(page, opened);
  }
}

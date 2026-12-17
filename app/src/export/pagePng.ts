// 导出当前页的 PNG：用 pdfjs 把这一页按 2 倍画出来，再把墨迹层按同一比例叠上去。
// 整张图是离屏画出来的，屏幕上一条工具栏也不会混进来。
import { renderInk } from "../ink/render";
import type { InkStyle } from "../ink/stroke";
import type { Stroke } from "../ink/types";
import type { PageObject } from "../objects/types";
import { renderPageToBitmap } from "../pdf/document";
import { currentDoc } from "../pdf/session";

export interface PngResult {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/** 一页上的字和笔迹离屏画成 PNG。scale 是「一个点画成几个像素」，导出用 2（A4 宽 595 → 1190 像素）。 */
export async function renderPagePng(opts: {
  pageKey: number;
  strokes: Stroke[];
  objects: PageObject[];
  style: InkStyle;
  scale?: number;
}): Promise<PngResult | null> {
  const doc = currentDoc();
  if (!doc) return null;
  const scale = opts.scale ?? 2;
  const base = await renderPageToBitmap(doc, opts.pageKey, scale, 1);
  const canvas = document.createElement("canvas");
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(base, 0, 0);

  // 墨迹和批注单独画在一张同尺寸的画布上，再整张叠上去（笔迹是矢量重画，不糊）。
  const layer = document.createElement("canvas");
  layer.width = canvas.width;
  layer.height = canvas.height;
  const layerCtx = layer.getContext("2d");
  if (!layerCtx) return null;
  renderInk(layerCtx, opts.strokes, { scale, dpr: 1 }, { style: opts.style, objects: opts.objects });
  ctx.drawImage(layer, 0, 0);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
  if (!blob) return null;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
}

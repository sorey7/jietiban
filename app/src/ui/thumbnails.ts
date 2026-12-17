// 首页卡片要的缩略图：打开一份文档时，顺手把第一页画成小图存进 `缩略图/第1页.png`。
// 已经有了就不再画，打开旧文档不会因为这一下变慢。
import type { OpenedPdf } from "../pdf/document";
import { renderPageToBitmap } from "../pdf/document";
import { saveThumbnail, thumbnailExists } from "../store/annotationFiles";

/** 缩略图宽度大约 300 像素，够卡片显示又不太占地方。 */
export async function ensureThumbnail(docId: string, opened: OpenedPdf): Promise<void> {
  try {
    if (await thumbnailExists(docId)) return;
    const size = opened.sizes[0];
    if (!size) return;
    const pxPerPt = Math.min(0.6, 320 / Math.max(1, size.width));
    const bitmap = await renderPageToBitmap(opened.doc, 0, pxPerPt, 1, false);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await saveThumbnail(docId, bytes);
  } catch {
    // 缩略图是锦上添花，画不出来不影响打开文档。
  }
}

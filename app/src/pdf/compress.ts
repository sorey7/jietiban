// 导出时把内嵌图片压一压：重采样到 96 dpi 的 JPEG（质量 0.7），笔迹仍然是矢量。
// 只动页资源里的位图（XObject），碰不到线条和文字；拿不准的（比如带透明蒙版）就原样留着。
import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFPage,
} from "pdf-lib";

/** 一段字节变成一个 Blob（TS 对 Uint8Array 的 buffer 类型管得紧，这里统一收口）。 */
function asBlob(bytes: Uint8Array, type?: string): Blob {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Blob([buffer], type ? { type } : undefined);
}


/** 一页上图片的重采样账本：找到几张、换掉几张、字节数前后各多少。 */
export interface ImageTally {
  found: number;
  replaced: number;
  before: number;
  after: number;
  skipped: number;
}

export const emptyTally = (): ImageTally => ({ found: 0, replaced: 0, before: 0, after: 0, skipped: 0 });

/** 目标像素：96 dpi 铺满这一页该多大（只往下缩，绝不放大）。 */
function targetPixels(pageWidthPt: number, pageHeightPt: number, w: number, h: number) {
  const capW = Math.round((pageWidthPt / 72) * 96);
  const capH = Math.round((pageHeightPt / 72) * 96);
  if (w <= capW && h <= capH) return null;
  const scale = Math.min(capW / w, capH / h);
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

async function inflate(raw: Uint8Array): Promise<Uint8Array> {
  const stream = asBlob(raw).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 把一块像素（RGB 或灰度）画进画布，缩到目标尺寸，再吐成 JPEG 0.7。 */
async function toJpeg(
  pixels: Uint8Array,
  srcW: number,
  srcH: number,
  gray: boolean,
  want: { w: number; h: number },
): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return null;
  const rgba = new Uint8ClampedArray(srcW * srcH * 4);
  for (let i = 0, p = 0; i < srcW * srcH; i++) {
    const r = gray ? pixels[i] : pixels[i * 3];
    const g = gray ? pixels[i] : pixels[i * 3 + 1];
    const b = gray ? pixels[i] : pixels[i * 3 + 2];
    rgba[p++] = r;
    rgba[p++] = g;
    rgba[p++] = b;
    rgba[p++] = 255;
  }
  const from = document.createElement("canvas");
  from.width = srcW;
  from.height = srcH;
  const fromCtx = from.getContext("2d");
  if (!fromCtx) return null;
  fromCtx.putImageData(new ImageData(rgba, srcW, srcH), 0, 0);

  const to = document.createElement("canvas");
  to.width = want.w;
  to.height = want.h;
  const toCtx = to.getContext("2d");
  if (!toCtx) return null;
  // 先铺白：原来的图可能有透明区，按纸的样子压成白底 JPEG，免得变成黑块。
  toCtx.fillStyle = "#ffffff";
  toCtx.fillRect(0, 0, want.w, want.h);
  toCtx.imageSmoothingQuality = "high";
  toCtx.drawImage(from, 0, 0, want.w, want.h);
  const blob = await new Promise<Blob | null>((resolve) => to.toBlob((b) => resolve(b), "image/jpeg", 0.7));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

async function decodeJpeg(bytes: Uint8Array): Promise<ImageData | null> {
  if (typeof document === "undefined") return null;
  const bitmap = await createImageBitmap(asBlob(bytes, "image/jpeg"));
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function reencodeJpeg(
  bytes: Uint8Array,
  want: { w: number; h: number },
): Promise<Uint8Array | null> {
  const decoded = await decodeJpeg(bytes);
  if (!decoded || typeof document === "undefined") return null;
  const from = document.createElement("canvas");
  from.width = decoded.width;
  from.height = decoded.height;
  const fromCtx = from.getContext("2d");
  if (!fromCtx) return null;
  fromCtx.putImageData(decoded, 0, 0);
  const to = document.createElement("canvas");
  to.width = want.w;
  to.height = want.h;
  const toCtx = to.getContext("2d");
  if (!toCtx) return null;
  toCtx.fillStyle = "#ffffff";
  toCtx.fillRect(0, 0, want.w, want.h);
  toCtx.imageSmoothingQuality = "high";
  toCtx.drawImage(from, 0, 0, want.w, want.h);
  const blob = await new Promise<Blob | null>((resolve) => to.toBlob((b) => resolve(b), "image/jpeg", 0.7));
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * 数一数这份 PDF 里有没有内嵌位图（导出对话框据此决定「压缩内嵌图片」能不能点）。
 * 只是数，不改任何东西。
 */
export async function countEmbeddedImages(sourceBytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(sourceBytes, { ignoreEncryption: true, updateMetadata: false });
  const seen = new Set<string>();
  for (const page of pdf.getPages()) {
    const xobjects = page.node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!xobjects) continue;
    for (const [, ref] of xobjects.entries()) {
      if (!(ref instanceof PDFRef)) continue;
      const stream = pdf.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      if (stream.dict.get(PDFName.of("Subtype"))?.toString() === "/Image") seen.add(ref.toString());
    }
  }
  return seen.size;
}

/**
 * 一页上的位图全部试着重采样到 96 dpi 的 JPEG。
 * done 记已经换过的对象（多页共用一张图时不会越压越小）。
 */
export async function compressPageImages(
  pdf: PDFDocument,
  page: PDFPage,
  done: Set<string>,
  tally: ImageTally,
): Promise<void> {
  const resources = page.node.Resources();
  const xobjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  if (!xobjects) return;
  const pageW = page.getWidth();
  const pageH = page.getHeight();

  for (const [name, ref] of xobjects.entries()) {
    if (!(ref instanceof PDFRef)) continue;
    const stream = pdf.context.lookup(ref);
    if (!(stream instanceof PDFStream) && !(stream instanceof PDFRawStream)) continue;
    const dict = (stream as PDFRawStream).dict;
    if (dict.get(PDFName.of("Subtype"))?.toString() !== "/Image") continue;
    tally.found++;
    // 带透明蒙版、或本来就是 1 位的图，压了会碎，原样保留。
    if (dict.has(PDFName.of("SMask")) || dict.has(PDFName.of("Mask")) || dict.has(PDFName.of("ImageMask"))) {
      tally.skipped++;
      continue;
    }
    const key = ref.toString();
    if (done.has(key)) continue;
    const filter = dict.get(PDFName.of("Filter"))?.toString() ?? "";
    const width = Number(dict.get(PDFName.of("Width"))?.toString() ?? 0);
    const height = Number(dict.get(PDFName.of("Height"))?.toString() ?? 0);
    const raw = (stream as PDFRawStream).getContents();
    const before = raw.length;
    const want = targetPixels(pageW, pageH, width, height);
    if (!want) {
      // 已经比 96 dpi 还小，不放大，也不算它。
      tally.before += before;
      tally.after += before;
      continue;
    }

    let jpeg: Uint8Array | null = null;
    if (filter === "/DCTDecode") {
      jpeg = await reencodeJpeg(raw, want);
    } else if (filter === "/FlateDecode" && !dict.has(PDFName.of("DecodeParms"))) {
      const bpc = Number(dict.get(PDFName.of("BitsPerComponent"))?.toString() ?? 8);
      const space = dict.get(PDFName.of("ColorSpace"))?.toString() ?? "";
      if (bpc === 8 && (space === "/DeviceRGB" || space === "/DeviceGray")) {
        const pixels = await inflate(raw);
        const need = width * height * (space === "/DeviceGray" ? 1 : 3);
        if (pixels.length >= need) jpeg = await toJpeg(pixels, width, height, space === "/DeviceGray", want);
      }
    }

    if (!jpeg || jpeg.length >= before) {
      tally.before += before;
      tally.after += before;
      tally.skipped++;
      continue;
    }

    const next = PDFDict.withContext(pdf.context);
    for (const [k, v] of dict.entries()) {
      const n = k.toString();
      if (n === "Filter" || n === "Length" || n === "DecodeParms" || n === "Decode") continue;
      next.set(k, v);
    }
    next.set(PDFName.of("Width"), PDFNumber.of(want.w));
    next.set(PDFName.of("Height"), PDFNumber.of(want.h));
    next.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
    next.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
    next.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
    next.set(PDFName.of("Length"), PDFNumber.of(jpeg.length));
    pdf.context.assign(ref, PDFRawStream.of(next, jpeg));
    done.add(key);
    tally.replaced++;
    tally.before += before;
    tally.after += jpeg.length;
    xobjects.set(name, ref);
  }
}

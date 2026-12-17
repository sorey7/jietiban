// 打开 PDF、取得每页尺寸、把页面画成图片。用到 pdfjs，全部本地，没有网络请求。
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { displayedSize, type Rotation } from "../ink/coords";
import { INVERT_FILTER, INVERT_PAPER } from "../ink/invert";
import type { PageBox } from "../ink/types";

GlobalWorkerOptions.workerSrc = workerUrl;

export interface OpenedPdf {
  doc: PDFDocumentProxy;
  /** 每页显示出来的尺寸（点），已经算过页面自带的旋转。 */
  sizes: PageBox[];
  /** 每页未旋转的原始尺寸（点），导出时要用。 */
  rawSizes: PageBox[];
  rotations: Rotation[];
}

export class PdfError extends Error {
  kind: "broken" | "password";
  constructor(kind: "broken" | "password", message: string) {
    super(message);
    this.kind = kind;
  }
}

function rotationOf(angle: number): Rotation {
  const a = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return (a === 90 || a === 180 || a === 270 ? a : 0) as Rotation;
}

/** 打开一份 PDF。文件损坏和带密码两种情况分别抛中文提示。 */
export async function openPdf(bytes: Uint8Array): Promise<OpenedPdf> {
  // pdfjs 会接管这块内存，先复制一份，调用方还能继续用。
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  let doc: PDFDocumentProxy;
  try {
    doc = await getDocument({
      data: copy,
      isEvalSupported: false,
      useSystemFonts: true,
      disableFontFace: false,
    }).promise;
  } catch (err) {
    const name = (err as { name?: string })?.name ?? "";
    if (name === "PasswordException") {
      throw new PdfError(
        "password",
        "这个 PDF 有打开密码，解题板暂时打不开加密文档。可以先用别的软件去掉密码再导入。",
      );
    }
    throw new PdfError("broken", "这个 PDF 打不开，文件可能已经损坏。换一份试试。");
  }

  const sizes: PageBox[] = [];
  const rawSizes: PageBox[] = [];
  const rotations: Rotation[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const raw = page.getViewport({ scale: 1, rotation: 0 });
    const shown = page.getViewport({ scale: 1 });
    const rot = rotationOf(page.rotate);
    rawSizes.push({ width: raw.width, height: raw.height });
    const d = displayedSize(raw.width, raw.height, rot);
    sizes.push({ width: d.width || shown.width, height: d.height || shown.height });
    rotations.push(rot);
  }
  return { doc, sizes, rawSizes, rotations };
}

/** 判断是不是 PDF 文件，用文件头，不看扩展名。 */
export function looksLikePdf(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

/**
 * 把一页画成一张离屏画布并返回。pxPerPt 是「一个点画成多少设备像素」。
 * 画在离屏画布上、画完再换到界面上，缩放时就不会先白一下。
 *
 * invert 为真时（设置里开了「页面反色」）在最后一步套一次 CSS 滤镜：
 * 白纸变黑、黑字变白，带颜色的插图色相也保得住。滤镜只作用在这张离屏画布上，
 * 原页面没有任何改动，导出时也不会走到这里。
 */
export async function renderPageToBitmap(
  doc: PDFDocumentProxy,
  pageIndex: number,
  pxPerPt: number,
  dpr: number,
  invert = false,
  /**
   * 这一页**要显示成多少度**（0/90/180/270，绝对值，不是增量）。
   *
   * 页面的方向在解题板里记在 store 的 `rotations` 上（原件.pdf 里的 /Rotate 一个字不动，
   * 导出时才补）。所以渲染底图必须把这个角度喂给 pdfjs，否则会出事：
   * 页面框按 `sizes` 换成了转过来的宽高，底图却还是原方向画出来的 ——
   * 用户看到的就是「纸转了、字没转」（2026-11-22 用户实测反馈）。
   *
   * pdfjs 的 `rotation` 是**绝对**角度（不传才用它自己读到的 /Rotate），
   * 而 store 里的 `rotations` 初值就取自 /Rotate、每次旋转 +90，所以直接传进来正好。
   */
  rotation: Rotation = 0,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale: pxPerPt / dpr, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
  canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画布不可用");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, viewport.width, viewport.height);
  await page.render({
    canvasContext: ctx,
    viewport,
    intent: "display",
  }).promise;
  page.cleanup();
  if (!invert) return canvas;

  const flipped = document.createElement("canvas");
  flipped.width = canvas.width;
  flipped.height = canvas.height;
  const fctx = flipped.getContext("2d");
  if (!fctx) return canvas;
  fctx.fillStyle = INVERT_PAPER;
  fctx.fillRect(0, 0, flipped.width, flipped.height);
  fctx.filter = INVERT_FILTER;
  fctx.drawImage(canvas, 0, 0);
  return flipped;
}

/** 缩略图：把一页画成小 PNG 的地址，宽度按缩略图栏的宽度来。 */
export async function renderThumbnail(
  doc: PDFDocumentProxy,
  pageIndex: number,
  widthPx: number,
  /** 同 renderPageToBitmap：这一页要显示成多少度（绝对值）。不传就按原件自己的方向。 */
  rotation: Rotation = 0,
): Promise<{ url: string; height: number }> {
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1, rotation });
  const scale = widthPx / base.width;
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) return { url: "", height: canvas.height };
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, intent: "display" }).promise;
  const url = canvas.toDataURL("image/png");
  page.cleanup();
  return { url, height: canvas.height };
}

/** 关掉文档，释放 pdfjs 占用的内存。 */
export async function closePdf(doc: PDFDocumentProxy | null): Promise<void> {
  if (!doc) return;
  try {
    await doc.destroy();
  } catch {
    // 关不掉也不影响退出，忽略。
  }
}

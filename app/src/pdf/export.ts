// 把笔迹和批注对象烧进 PDF。位置换算和屏幕上共用 src/ink/coords.ts，所以打印出来不会错位。
import {
  PDFDocument,
  closePath,
  degrees,
  fill,
  lineTo,
  moveTo,
  rgb,
  setFillingRgbColor,
  type PDFImage,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import { displayToPdf, type Rotation } from "../ink/coords";
import { sampleStroke, strokeAlpha, type InkStyle } from "../ink/stroke";
import { nibCap } from "../ink/nib";
import { lineOf, styleRuns } from "../ink/linestyle";
import { outlinePoints } from "../ink/outline";
import type { Stroke } from "../ink/types";
import type { PageObject } from "../objects/types";
import { hexToRgb } from "./color";
import { beginAlpha, endAlpha } from "./alpha";
import { compressPageImages, emptyTally, type ImageTally } from "./compress";
import { drawObjectsOnPage, usedFamilies } from "./exportObjects";
import { embedFonts } from "./fonts";

export interface ExportRequest {
  sourceBytes: Uint8Array;
  ink: Record<number, Stroke[]>;
  style: InkStyle;
  /** 只导出写过字的页。 */
  onlyInked: boolean;
  /** 纯色或半透明。 */
  colorMode: "solid" | "translucent";
  /** 指定要哪几页（0 开始的原页码）。打印走这里，好只送选中的页。 */
  pages?: number[];
  /** 屏幕上的页序（原页码的排列）。删页、拖动调序以后导出要跟着走。 */
  order?: number[];
  /** 每页在屏幕上被转成了多少度（0/90/180/270）。没传就用 PDF 自带的旋转。 */
  rotations?: Rotation[];
  /**
   * 复制出来的页（负数页键）借的是原件第几页（插2，见 store/vpages.ts）。
   * `order` / `pages` 里给的是**页键**，复制页在 PDF 里没有对应的页，
   * 所以取页时按这张表换成原件页，笔迹/批注/方向仍按页键取。
   */
  aliases?: Record<number, number>;
  /** 复制出来的页各自的方向（原件页仍在 rotations 里）。 */
  vRot?: Record<number, number>;
  /** 把内嵌图片重采样到 96 dpi 的 JPEG（质量 0.7）。笔迹仍然是矢量。 */
  compress?: boolean;

  /** 每页的批注对象：文字框、便签、引线、形状、图片、文字高亮。 */
  objects?: Record<number, PageObject[]>;
  /** 按相对路径读图片原始字节，导出时按原分辨率嵌入。 */
  readImage?: (file: string) => Promise<{ bytes: Uint8Array; mime: string } | null>;
  onProgress?: (page: number, total: number) => void;
  isCancelled?: () => boolean;
}

export interface ExportResult {
  bytes: Uint8Array;
  pages: number;
  cancelled: boolean;
  /** 这次画上纸的批注对象个数，验收时用这个数。 */
  objects: number;
  /** 写进 PDF 的每一页对应原文档的第几页（0 开始），验收时用这个数。 */
  pageNumbers: number[];
  /** 内嵌图片的重采样账本（找到/换掉/字节数前后）。 */
  images: ImageTally;
}

/** PDF 页面自带的旋转，用 pdf-lib 的读数换算成四种角度。 */
function pageRotation(angle: number): Rotation {
  const a = ((Math.round(angle / 90) * 90) % 360 + 360) % 360;
  return (a === 90 || a === 180 || a === 270 ? a : 0) as Rotation;
}

/**
 * 导出：保留每页原始尺寸、方向、旋转，笔迹按页面坐标画进去。
 * 笔迹是矢量线条，不是图片，所以打印多少 dpi 都清楚；
 * 插入的图片按原始像素嵌入，不重新编码。
 */
export async function exportPdfWithInk(req: ExportRequest): Promise<ExportResult> {
  const src = await PDFDocument.load(req.sourceBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const wanted: number[] = [];
  // 页序：删过页、调过顺序以后，导出要跟屏幕上一模一样（默认还是 0,1,2…）。
  const order = req.order && req.order.length > 0 ? req.order : src.getPages().map((_page, index) => index);
  if (req.pages && req.pages.length > 0) {
    // 打印用：直接按传进来的页码和顺序，不管有没有笔迹。
    for (const index of req.pages) wanted.push(index);
  } else {
    for (const index of order) {
      const strokes = req.ink[index] ?? [];
      const objects = req.objects?.[index] ?? [];
      if (req.onlyInked && strokes.length === 0 && objects.length === 0) continue;
      wanted.push(index);
    }
  }
  if (wanted.length === 0) {
    // 一页都没有内容，就整本照原样导出，不让老师导出空文件。
    for (const index of order) wanted.push(index);
  }

  const allObjects = Object.values(req.objects ?? {}).flat().filter(Boolean) as PageObject[];
  // 只嵌这几种页上真正用到的字体（中文按字体分三份，各自只取用到的字）；没有批注就一份都不嵌。
  const fonts = await embedFonts(out, usedFamilies(allObjects));

  const embed = async (bytes: Uint8Array, mime: string): Promise<PDFImage | null> => {
    try {
      if (/jpe?g/i.test(mime)) return await out.embedJpg(bytes);
      return await out.embedPng(bytes);
    } catch {
      return null;
    }
  };
  const readImage = req.readImage ?? (async () => null);
  // 同一张图在一份导出里只读一次、只嵌一次（多页多图时省掉重复解压和重复编码）。
  const imageCache = new Map<string, Promise<PDFImage | null>>();

  // 复制出来的页（负数页键）在 PDF 里没有对应的页：按别名换成它借的那一页再取。
  const phys = wanted.map((key) => {
    const borrowed = key < 0 ? req.aliases?.[key] : undefined;
    return Number.isInteger(borrowed) ? (borrowed as number) : key;
  });
  /**
   * 一页原件可能被取出两次（复制页借的就是它）。pdf-lib 的 `copyPages` 内部用**同一个**
   * 对象拷贝器，同一个源页拷两次会返回**同一个节点**——于是两页共享一条内容流，
   * 往其中一页画笔迹，另一页也跟着出现（实测：复制页上那一笔同时出现在原页上）。
   * 所以先按去重后的页号拷一次，重复的那几页各自再拷一次（每次 copyPages 都是新的拷贝器）。
   */
  const usedKeys = new Set<number>();
  const firstByPhys = new Map<number, PDFPage>();
  const distinct = [...new Set(phys)];
  if (distinct.length > 0) {
    const firstPass = await out.copyPages(src, distinct);
    distinct.forEach((key, i) => firstByPhys.set(key, firstPass[i]));
  }
  const copied: PDFPage[] = [];
  for (const key of phys) {
    const fresh = firstByPhys.get(key);
    if (fresh && !usedKeys.has(key)) {
      usedKeys.add(key);
      copied.push(fresh);
      continue;
    }
    const [again] = await out.copyPages(src, [key]);
    copied.push(again);
  }
  let done = 0;
  let objectsDrawn = 0;
  const images = emptyTally();
  const compressedRefs = new Set<string>();
  for (let i = 0; i < copied.length; i++) {
    if (req.isCancelled?.()) {
      return { bytes: new Uint8Array(), pages: done, cancelled: true, objects: objectsDrawn, pageNumbers: wanted.slice(0, done), images };
    }
    const page = out.addPage(copied[i]);
    const sourceIndex = wanted[i];
    // 屏幕上被转过 90° 的页，导出的 PDF 里也要转过来（/Rotate），否则纸转了字没转。
    const native = pageRotation(page.getRotation().angle);
    const rotation =
      req.rotations?.[sourceIndex] ??
      ((sourceIndex < 0 ? req.vRot?.[sourceIndex] : undefined) as Rotation | undefined) ??
      native;
    if (rotation !== native) page.setRotation(degrees(rotation));

    const w = page.getWidth();
    const h = page.getHeight();
    const pageObjects = req.objects?.[sourceIndex] ?? [];
    if (pageObjects.length > 0) {
      objectsDrawn += await drawObjectsOnPage(page, pageObjects, {
        fonts,
        image: readImage,
        translucent: req.colorMode === "translucent",
        rotation,
        pageWidth: w,
        pageHeight: h,
        embed,
        imageCache,
        raster: async (dataUrl) => {
          try {
            return await out.embedPng(dataUrl);
          } catch {
            return null;
          }
        },
      });
    }
    const strokes = req.ink[sourceIndex] ?? [];
    for (const stroke of strokes) {
      const color = hexToRgb(stroke.color);
      // 笔自己的透明度永远说了算（铅笔盒里 50% 就是 50%，导出也得是半透明）；
      // 「纯色」这个设置只把荧光笔压到 45% 的浅色，不会把 50% 的钢笔变回实色。
      const own = strokeAlpha(stroke, req.style);
      const baseAlpha =
        req.colorMode === "solid" && stroke.tool === "highlighter" ? Math.min(0.45, own) : own;
      const samples = sampleStroke(stroke, req.style);
      if (samples.length === 0) continue;
      // 笔的透明度要真的写进 PDF（pdf-lib 的 opacity 参数不管用，见 pdf/alpha.ts）。
      const opened = beginAlpha(page, baseAlpha);
      if (samples.length === 1) {
        const p = displayToPdf(samples[0].x, samples[0].y, rotation, w, h);
        page.drawCircle({
          x: p.x,
          y: p.y,
          size: Math.max(samples[0].w / 2, 0.4),
          color: rgb(color.r, color.g, color.b),
        });
        endAlpha(page, opened);
        continue;
      }
      // 一笔算一次轮廓、一次 fill（S26）：和屏幕上的 drawStroke 走同一份 ink/outline.ts，
      // 纸上拐角就不会再有「逐段圆头互相叠加」鼓出来的那一坨，屏幕上什么样纸上就什么样。
      // 顺带把每段一条 m/l/S 的内容流换成一条闭合路径，笔多的时候文件反而更小。
      // 线型（S29）也走屏幕那一份 styleRuns：实线仍是一段，虚线/波浪/删除线是几段，各填各的。
      for (const run of styleRuns(samples, lineOf(stroke.line))) {
        const pts = outlinePoints(run, nibCap(stroke));
        if (pts.length < 3) continue;
        const ops: PDFOperator[] = [setFillingRgbColor(color.r, color.g, color.b)];
        for (let k = 0; k < pts.length; k++) {
          const p = displayToPdf(pts[k].x, pts[k].y, rotation, w, h);
          // 轮廓点上千个，坐标留两位小数就够（0.01 点是 1/7200 英寸，谁都看不出来），
          // 这一条能把整条路径的字节省下三成。
          const px = Math.round(p.x * 100) / 100;
          const py = Math.round(p.y * 100) / 100;
          ops.push(k === 0 ? moveTo(px, py) : lineTo(px, py));
        }
        ops.push(closePath(), fill());
        page.pushOperators(...ops);
      }
      endAlpha(page, opened);
    }
    done++;
    if (req.compress) await compressPageImages(out, page, compressedRefs, images);
    req.onProgress?.(done, copied.length);
  }
  const bytes = await out.save();
  return { bytes, pages: copied.length, cancelled: false, objects: objectsDrawn, pageNumbers: wanted, images };
}

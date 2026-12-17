// 打印：和「导出 PDF」走同一条路——先把选中页生成一份矢量 PDF（笔迹是线条不是图片），
// 再把这份 PDF 交给系统打印对话框。这样打印机拿到的就是矢量内容，多少 dpi 都清楚。
//
// 为什么不是 window.print()：屏幕上那一页是两张画布叠的，浏览器打印只认 DOM，
// 笔迹那层经常打不出来；要用它就得先把每页画成图片，那又回到发虚的老问题上。
import { exportPdfWithInk } from "../pdf/export";
import type { Rotation } from "../ink/coords";
import type { InkStyle } from "../ink/stroke";
import type { Stroke } from "../ink/types";
import type { PageObject } from "../objects/types";
import { printPdfBytes, type PrintResult } from "../platform/print";

export interface PrintJob {
  sourceBytes: Uint8Array;
  /** 要打印的页码，1 开始，按顺序（屏幕上的第几页）。 */
  pages: number[];
  /** 屏幕上的页序：第几页对应原件第几页。删页、调序以后靠它换算。 */
  order?: number[];
  /** 按页码存的笔迹，键是 1 开始。 */
  ink: Record<number, Stroke[]>;
  style: InkStyle;
  colorMode: "solid" | "translucent";
  /** 按页码存的批注对象，键是 1 开始。 */
  objects?: Record<number, PageObject[]>;
  /** 每页在屏幕上被转成了多少度（0/90/180/270），键是原页码（0 开始）。 */
  rotations?: Rotation[];
  /** 复制出来的页（负数页键）借的是原件第几页；不传就当作没有复制页。 */
  aliases?: Record<number, number>;
  /** 复制出来的页各自的方向。 */
  vRot?: Record<number, number>;
  readImage?: (file: string) => Promise<{ bytes: Uint8Array; mime: string } | null>;
  onProgress?: (page: number, total: number) => void;
}

export interface PrintPdf {
  bytes: Uint8Array;
  pages: number;
}

/** 把选中的页排成一份矢量 PDF。和导出共用 pdf/export.ts，坐标换算一个字都没换。 */
export async function buildPrintPdf(job: PrintJob): Promise<PrintPdf> {
  const ink: Record<number, Stroke[]> = {};
  const objects: Record<number, PageObject[]> = {};
  for (const page of job.pages) {
    const key = job.order?.[page - 1] ?? page - 1;
    ink[key] = job.ink[page] ?? [];
    if (job.objects?.[page]) objects[key] = job.objects[page];
  }
  const result = await exportPdfWithInk({
    sourceBytes: job.sourceBytes,
    ink,
    style: job.style,
    onlyInked: false,
    colorMode: job.colorMode,
    pages: job.pages.map((p) => job.order?.[p - 1] ?? p - 1),
    rotations: job.rotations,
    aliases: job.aliases,
    vRot: job.vRot,
    objects,
    readImage: job.readImage,
    onProgress: job.onProgress,
  });
  return { bytes: result.bytes, pages: result.pages };
}

/** 把这份矢量 PDF 交给系统。桌面版按 print → printto → open 的顺序试。 */
export async function sendPrintPdf(bytes: Uint8Array, title: string): Promise<PrintResult> {
  return printPdfBytes(bytes, title);
}

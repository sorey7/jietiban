// 导出的三件事都从这里走：整份 PDF、当前页 PNG、批注清单（txt/csv）。
// 数字一律来自真实字节数（压缩前后各导出一次，不估）。
import { renderPagePng } from "../export/pagePng";
import { collectMinutes, minutesToCsv, minutesToText, tally } from "../export/minutes";
import { exportPdfWithInk } from "../pdf/export";
import type { ImageTally } from "../pdf/compress";
import { currentBytes } from "../pdf/session";
import { readImageFile } from "../store/annotationFiles";
import { useDoc } from "../store/doc";
import { inkStyleFromSettings, settingBool, settingText, useSettings } from "../store/settings";
import { openInSystem, pickSavePath, writeBinary, writeText } from "../platform/files";
import { MSG, useFeedback } from "./feedback";

function twoDigit(n: number): string {
  return String(n).padStart(2, "0");
}

/** 导出文件名：原名 + 日期 + （批注）。 */
export function exportName(title: string, withDate: boolean): string {
  const base = (title || "文档").replace(/\.pdf$/i, "");
  if (!withDate) return `${base}（批注）.pdf`;
  return `${base}（批注）${stamp()}.pdf`;
}

function stamp(): string {
  const d = new Date();
  return `${d.getFullYear()}${twoDigit(d.getMonth() + 1)}${twoDigit(d.getDate())}-${twoDigit(
    d.getHours(),
  )}${twoDigit(d.getMinutes())}`;
}

/** 一次导出的结果：几页、写的是原件第几页、多少字节（压缩时连压缩前的字节一起给）。 */
export interface ExportRun {
  path: string;
  pages: number;
  pageNumbers: number[];
  bytes: number;
  beforeBytes: number;
  images: ImageTally;
}

export interface ExportOptions {
  /** 只导出写过字的页。不传就按设置里的那一项。 */
  onlyInked?: boolean;
  /** 压缩内嵌图片（96 dpi JPEG）。 */
  compress?: boolean;
}

/**
 * 导出整份 PDF。
 * 勾了「压缩内嵌图片」时会跑两遍：先按原样导一份拿到真实字节数，再压着导一份，
 * 这样「2.4 MB → 810 KB」里的两个数字都是量出来的，不是估的。
 */
export async function exportNow(opt: ExportOptions = {}): Promise<ExportRun | null> {
  const feedback = useFeedback.getState();
  const doc = useDoc.getState();
  const bytes = currentBytes();
  if (!doc.id || !bytes) {
    feedback.toast(MSG.noDoc, "warn");
    return null;
  }
  const settings = useSettings.getState().values;
  const target = await pickSavePath(exportName(doc.title, settingBool(settings, "fileNameDate", true)));
  if (!target) return null;

  const onlyInked = opt.onlyInked ?? settingBool(settings, "exportOnlyInked", true);
  const base = {
    sourceBytes: bytes,
    ink: doc.ink,
    style: inkStyleFromSettings(settings),
    onlyInked,
    order: doc.pageOrder,
    rotations: doc.rotations,
    aliases: doc.aliases,
    vRot: doc.vRots,
    colorMode: (settingText(settings, "exportColor", "solid") === "translucent" ? "translucent" : "solid") as
      | "solid"
      | "translucent",
    objects: doc.objects,
    readImage: doc.id ? (file: string) => readImageFile(doc.id as string, file) : undefined,
  };
  feedback.setBusy("正在生成 PDF", MSG.exportProgress(1, doc.pageCount), 1);
  try {
    const plain = await exportPdfWithInk({
      ...base,
      onProgress: (page, total) =>
        feedback.setBusy("正在生成 PDF", MSG.exportProgress(page, total), Math.round((page / total) * 60)),
    });
    if (plain.cancelled) {
      feedback.clearBusy();
      return null;
    }
    let final = plain;
    if (opt.compress) {
      feedback.setBusy("正在压缩内嵌图片", "正在把图片重采样到 96 dpi…", 70);
      final = await exportPdfWithInk({ ...base, compress: true });
      if (final.cancelled) {
        feedback.clearBusy();
        return null;
      }
    }
    await writeBinary(target, final.bytes);
    feedback.clearBusy();
    feedback.toast(MSG.exported(target), "done");
    if (settingText(settings, "afterExport", "showPath") === "openFile") {
      try {
        await openInSystem(target);
      } catch {
        // 打不开就算了，位置已经告诉了老师。
      }
    }
    return {
      path: target,
      pages: final.pages,
      pageNumbers: final.pageNumbers,
      bytes: final.bytes.length,
      beforeBytes: plain.bytes.length,
      images: final.images,
    };
  } catch {
    feedback.clearBusy();
    feedback.toast("导出没有成功。检查一下磁盘空间，或者把 PDF 阅读器关掉再试。", "error");
    return null;
  }
}

/** 导出当前页的 PNG（2 倍，A4 宽 595 点 → 1190 像素），文件名叫「文档名 第 N 页.png」。 */
export async function exportPngNow(): Promise<{ path: string; width: number; height: number; bytes: number } | null> {
  const feedback = useFeedback.getState();
  const doc = useDoc.getState();
  if (!doc.id) {
    feedback.toast(MSG.noDoc, "warn");
    return null;
  }
  const page = doc.currentPage;
  const key = doc.pageKeyAt(page - 1);
  const settings = useSettings.getState().values;
  const stem = (doc.title || "文档").replace(/\.pdf$/i, "");
  const target = await pickSavePath(`${stem} 第 ${page} 页.png`, "png");
  if (!target) return null;
  feedback.setBusy("正在生成图片", "正在把这一页画成图片…", 40);
  try {
    const png = await renderPagePng({
      // 复制出来的页（负数键）在 PDF 里没有页，底图要按它借的那一页画。
      pageKey: doc.physOf(key),
      strokes: doc.ink[key] ?? [],
      objects: doc.objects[key] ?? [],
      style: inkStyleFromSettings(settings),
    });
    if (!png) {
      feedback.clearBusy();
      feedback.toast("这一页没能画出来，换个页再试。", "error");
      return null;
    }
    await writeBinary(target, png.bytes);
    feedback.clearBusy();
    feedback.toast(`图片存好了：${target}`, "done");
    return { path: target, width: png.width, height: png.height, bytes: png.bytes.length };
  } catch {
    feedback.clearBusy();
    feedback.toast("导出图片没有成功，换个位置试试。", "error");
    return null;
  }
}

/** 导出批注清单：txt 让人读，csv 进 Excel。 */
export async function exportMinutesNow(
  format: "txt" | "csv",
): Promise<{ path: string; rows: number; lines: number; counts: Record<string, number> } | null> {
  const feedback = useFeedback.getState();
  const doc = useDoc.getState();
  if (!doc.id) {
    feedback.toast(MSG.noDoc, "warn");
    return null;
  }
  const rows = collectMinutes(doc.ink, doc.objects, doc.pageOrder);
  const stem = (doc.title || "文档").replace(/\.pdf$/i, "");
  const target = await pickSavePath(`${stem} 批注清单.${format}`, format === "csv" ? "csv" : "text");
  if (!target) return null;
  const text = format === "csv" ? minutesToCsv(rows) : minutesToText(rows, doc.title, Date.now());
  try {
    await writeText(target, text);
    feedback.toast(`清单存好了：${target}（${rows.length} 条）`, "done");
    return { path: target, rows: rows.length, lines: text.split(/\r?\n/).filter((l) => l.length > 0).length, counts: tally(rows) };
  } catch {
    feedback.toast("清单没有写出去，换个位置试试。", "error");
    return null;
  }
}

/** 字节数说成人话。 */
export function bytesText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1048576).toFixed(2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} 字节`;
}

/** 一次导出以后，把「多少字节 → 多少字节、少了百分之几」算成一句话。 */
export function sizeSentence(before: number, after: number): string {
  if (before <= 0) return bytesText(after);
  const cut = Math.round((1 - after / before) * 100);
  return `${bytesText(before)} → ${bytesText(after)}，减少 ${cut}%`;
}

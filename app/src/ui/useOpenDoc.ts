// 打开文档：选文件或从资料库点一份，都要经过这里。
import { openPdf, looksLikePdf, PdfError, closePdf } from "../pdf/document";
import { readNotes } from "../pdf/notes";
import { currentBytes, setSession } from "../pdf/session";
import { resetImages } from "../objects/images";
import type { ObjBook } from "../objects/types";
import { loadObjects } from "../store/annotationFiles";
import { useLibrary, type LibraryEntry } from "../store/library";
import { settingText, useSettings } from "../store/settings";
import { useDoc, type ViewMode, type FitMode } from "../store/doc";
import { MSG, useFeedback } from "./feedback";
import { ensureThumbnail } from "./thumbnails";
import { registerCurrent, rememberCurrent, useTabs } from "../store/tabs";
import { acquireDoc } from "../store/windows";
import { pickPdfFiles, readBinary, joinPath, sweepTemp } from "../platform/files";
import { rememberStamp } from "../platform/fileStamp";
import type { PickedFile } from "../platform/files";

/** 「打开时缩放」这一项换算成界面里的适应方式。 */
export function applyOpenZoom(): void {
  const settings = useSettings.getState().values;
  const openZoom = settingText(settings, "openZoom", "fitWidth");
  const fit: FitMode = openZoom === "fitPage" ? "page" : openZoom === "actual" ? "free" : "width";
  useDoc.getState().setZoom(openZoom === "actual" ? 100 : useDoc.getState().zoom, fit);
}

function errorText(err: unknown): string {
  if (err instanceof PdfError) return err.message;
  return MSG.broken;
}

/** 把一批挑好的文件打开。损坏的和带密码的都给出中文说明，不是空白一片。 */
export async function openFiles(files: PickedFile[]): Promise<void> {
  const feedback = useFeedback.getState();
  for (const file of files) {
    if (!looksLikePdf(file.bytes)) {
      feedback.toast(MSG.notPdf, "error");
      continue;
    }
    const megabytes = Math.round(file.bytes.byteLength / (1024 * 1024));
    if (megabytes >= 100) feedback.toast(MSG.large(megabytes), "warn");
    feedback.setBusy(`正在打开 ${file.name}`, "正在读取文件…", 12);
    try {
      const opened = await openPdf(file.bytes);
      // 记下「打开时这份文件多大、什么时候改的」——保存前要对一眼，被别的程序改过就拒写。
      await rememberStamp(file.path);
      feedback.setBusy(`正在打开 ${file.name}`, "正在数页面…", 62);
      // 同一份文件再打开时 importFiles 会认出原来那一条，笔记才接得上。
      const [entry] = await useLibrary.getState().importFiles([file]);
      // 这一份已经在标签里开着了：切过去就行，别再开一个一模一样的标签
      // （两个标签改同一份文件，谁后存谁赢，等于互相覆盖）。
      const already = entry ? useTabs.getState().tabs.find((one) => one.id === entry.id) : null;
      if (already) {
        if (useTabs.getState().activeId !== already.id) useTabs.getState().switchTo(already.id);
        // 刚读的这份 PDF 没人要了，立刻放掉，不然每点一次就多占一份内存。
        void closePdf(opened.doc);
        feedback.clearBusy();
        feedback.toast(`《${already.title}》已经开着了，切过去了`, "done");
        continue;
      }
      // 笔记优先从 PDF 文件本身读（上次点「保存」写进去的那一份），
      // 老文档里没有就退回资料库里存的那份。
      // 同一份文档只许住一个窗口（S15）：别的窗口正开着它就别在这里开，说清楚原因。
      const claimId = entry?.id ?? file.name;
      if (!acquireDoc(claimId)) {
        void closePdf(opened.doc);
        feedback.clearBusy();
        feedback.toast(MSG.inOtherWindow(entry?.fileName ?? file.name), "warn");
        continue;
      }
      const embedded = readNotes(file.bytes);
      if (entry && embedded) {
        await useLibrary.getState().updateEntry(entry.id, {
          pageOrder: embedded.pageOrder,
          rotations: embedded.rotations,
          aliases: embedded.aliases as unknown as Record<number, number>,
          vRots: embedded.vRots as unknown as Record<number, number>,
        });
      }
      const ink = embedded
        ? embedded.ink
        : entry
          ? await useLibrary.getState().loadInk(entry.id)
          : null;
      const objects = embedded
        ? (embedded.objects as unknown as ObjBook)
        : entry
          ? await loadObjects(entry.id)
          : {};
      // 打开第二份之前，先把现在这份登记成标签（笔记、页码一起留住）。
      rememberCurrent();
      resetImages();
      setSession(opened, file.bytes);
      const settings = useSettings.getState().values;
      useDoc.getState().load({
        id: entry?.id ?? file.name,
        title: entry?.fileName ?? file.name,
        sizes: opened.sizes,
        rotations: opened.rotations,
        ink: (ink ?? {}) as Record<string, never>,
        objects,
        viewMode: settingText(settings, "defaultView", "scroll") as ViewMode,
        lastPage: 1,
        pageOrder: embedded?.pageOrder ?? entry?.pageOrder,
        // 复制出来的页（插2）：PDF 里没有它们，别名丢了那一页就没了。
        aliases: (embedded?.aliases as unknown as Record<number, number>) ?? entry?.aliases,
        vRots: (embedded?.vRots as unknown as Record<number, number>) ?? entry?.vRots,
      });
      applyOpenZoom();
      registerCurrent();
      // 页数、页序是记在库里的：上一轮如果有一次撤销没赶上自动保存，这里顺手改正。
      if (entry) {
        const now = useDoc.getState();
        if (entry.pageCount !== now.pageCount) {
          void useLibrary.getState().updateEntry(entry.id, {
            pageCount: now.pageCount,
            pageOrder: now.pageOrder,
            aliases: now.aliases,
            vRots: now.vRots,
          });
        }
      }
      feedback.clearBusy();
      feedback.toast(`已打开 ${entry?.fileName ?? file.name}，共 ${opened.doc.numPages} 页`, "done");
      if (entry) void ensureThumbnail(entry.id, opened);
    } catch (err) {
      feedback.clearBusy();
      feedback.toast(errorText(err), "error");
    }
  }
}

/** 从最近文档里再打开一次。 */
export async function openFromLibrary(entry: LibraryEntry): Promise<void> {
  const feedback = useFeedback.getState();
  const library = useLibrary.getState();
  // 这一份已经开着了：直接切过去，不用重新读一遍文件。
  const open = useTabs.getState().tabs.find((one) => one.id === entry.id);
  if (open && useTabs.getState().activeId !== entry.id) {
    useTabs.getState().switchTo(entry.id);
    return;
  }
  // 这一份正住在另一个窗口里（S15）：别在这里开第二份，两个窗口改同一份会互相盖笔迹。
  if (!acquireDoc(entry.id)) {
    feedback.toast(MSG.inOtherWindow(entry.fileName), "warn");
    return;
  }
  feedback.setBusy(`正在打开 ${entry.fileName}`, "正在读取文件…", 15);
  try {
    const folder = library.docFolder(entry.id);
    // 顺手清掉上次写盘没写完留下的 .<名字>.<数字>.tmp（只认这个形状，别的一律不碰）。
    void sweepTemp(folder);
    // 版本目录里也可能留半截（快照抄到一半被杀掉），一并清。
    void sweepTemp(joinPath(folder, "版本"));
    // 有原件路径就读原件——最近点「保存」写进去的笔记在那一份上；
    // 原件被移走了才退回资料库里的副本。
    let bytes: Uint8Array | null = null;
    if (entry.sourcePath) {
      try {
        bytes = await readBinary(entry.sourcePath);
        // 打开原件时记基准，保存前用它判断有没有被 Acrobat 这类程序改过。
        await rememberStamp(entry.sourcePath);
      } catch {
        bytes = null;
      }
    }
    if (!bytes) bytes = await readBinary(joinPath(folder, "原文.pdf"));
    const opened = await openPdf(bytes);
    const embedded = readNotes(bytes);
    if (embedded) {
      await library.updateEntry(entry.id, {
        pageOrder: embedded.pageOrder,
        rotations: embedded.rotations,
        aliases: embedded.aliases as unknown as Record<number, number>,
        vRots: embedded.vRots as unknown as Record<number, number>,
      });
    }
    const ink = embedded ? embedded.ink : await library.loadInk(entry.id);
    const objects = embedded ? (embedded.objects as unknown as ObjBook) : await loadObjects(entry.id);
    rememberCurrent();
    resetImages();
    setSession(opened, bytes);
    // 「打开文档时」这一项：默认接着上次的页，改成从第一页开始就固定在 1。
    const behavior = settingText(useSettings.getState().values, "openBehavior", "resume");
    const startPage = behavior === "first" ? 1 : entry.lastPage;
    useDoc.getState().load({
      id: entry.id,
      title: entry.fileName,
      sizes: opened.sizes,
      rotations: opened.rotations,
      ink: (ink ?? {}) as Record<string, never>,
      objects,
      viewMode: settingText(useSettings.getState().values, "defaultView", "scroll") as ViewMode,
      lastPage: startPage,
      pageOrder: embedded?.pageOrder ?? entry.pageOrder,
      aliases: (embedded?.aliases as unknown as Record<number, number>) ?? entry.aliases,
      vRots: (embedded?.vRots as unknown as Record<number, number>) ?? entry.vRots,
    });
    applyOpenZoom();
    registerCurrent();
    feedback.clearBusy();
    void ensureThumbnail(entry.id, opened);
  } catch (err) {
    feedback.clearBusy();
    feedback.toast(errorText(err), "error");
  }
}

/** 弹系统对话框挑 PDF，挑好了就走 openFiles。 */
export async function pickAndOpen(): Promise<void> {
  const feedback = useFeedback.getState();
  try {
    const files = await pickPdfFiles();
    if (files.length === 0) return;
    await openFiles(files);
  } catch {
    feedback.toast("没能打开文件。检查一下文件还在不在原位置。", "error");
  }
}

/** 导出要用原始字节，没打开文档时返回空。 */
export function sourceBytes(): Uint8Array | null {
  return currentBytes();
}

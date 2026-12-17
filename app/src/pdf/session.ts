// 当前打开的 PDF 和它的原始字节。这两个东西很大，放在普通变量里，
// 不进界面的状态，免得每次落笔都重新渲染一遍。
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { OpenedPdf } from "../pdf/document";
import type { Rotation } from "../ink/coords";
import type { PageBox } from "../ink/types";

let opened: OpenedPdf | null = null;
let bytes: Uint8Array | null = null;

export function setSession(next: OpenedPdf | null, source: Uint8Array | null): void {
  opened = next;
  bytes = source;
}

export function currentDoc(): PDFDocumentProxy | null {
  return opened?.doc ?? null;
}

/** 整个「打开着的这份」：切换到另一份文档时要连它一起存进标签。 */
export function currentOpened(): OpenedPdf | null {
  return opened;
}

export function currentBytes(): Uint8Array | null {
  return bytes;
}

export function pageSizes(): PageBox[] {
  return opened?.sizes ?? [];
}

export function pageRotations(): Rotation[] {
  return opened?.rotations ?? [];
}

export function pageCount(): number {
  return opened?.doc.numPages ?? 0;
}

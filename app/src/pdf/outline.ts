// 目录：先读 PDF 自带的大纲（书里叫 outline / bookmark），读不到就按每十页自动分段。
// 只用 pdfjs 已经加载好的文档，不发任何网络请求。
import type { PDFDocumentProxy } from "pdfjs-dist";

export interface OutlineEntry {
  id: string;
  title: string;
  /** 1 开始的页码。 */
  page: number;
  depth: number;
  /** 是自动分段出来的（PDF 里没有大纲）。 */
  auto: boolean;
}

/** 每十页一段，标题写成「第 1 到 10 页」。 */
export const AUTO_SEGMENT = 10;

export function autoOutline(pageCount: number, size = AUTO_SEGMENT): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  for (let start = 1; start <= pageCount; start += size) {
    const end = Math.min(start + size - 1, pageCount);
    out.push({
      id: `auto-${start}`,
      title: `第 ${start} 到 ${end} 页`,
      page: start,
      depth: 0,
      auto: true,
    });
  }
  return out;
}

/** 大纲里的一条常常只记「目标」：可能是名字，也可能是 [页引用, 模式, …]。 */
async function resolvePage(doc: PDFDocumentProxy, dest: unknown): Promise<number | null> {
  let target = dest;
  if (typeof target === "string") {
    try {
      target = await doc.getDestination(target);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(target) || target.length === 0) return null;
  const ref = target[0];
  try {
    if (typeof ref === "number") return ref + 1;
    if (ref && typeof ref === "object") return (await doc.getPageIndex(ref as never)) + 1;
  } catch {
    return null;
  }
  return null;
}

interface RawNode {
  title?: string;
  dest?: unknown;
  items?: RawNode[];
}

async function walk(
  doc: PDFDocumentProxy,
  nodes: RawNode[],
  depth: number,
  path: string,
  out: OutlineEntry[],
): Promise<void> {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const title = String(node.title ?? "").trim();
    const page = await resolvePage(doc, node.dest);
    if (title && page) {
      out.push({ id: `${path}-${i}`, title, page, depth, auto: false });
    }
    if (Array.isArray(node.items) && node.items.length > 0) {
      await walk(doc, node.items, depth + 1, `${path}-${i}`, out);
    }
  }
}

/**
 * 取目录。有自带大纲就用它，没有就按每十页分段。
 * 第二次参数决定「分段」用的页数，验收时要能改成别的值。
 */
export async function readOutline(
  doc: PDFDocumentProxy,
  pageCount: number,
  segment = AUTO_SEGMENT,
): Promise<OutlineEntry[]> {
  let raw: RawNode[] | null = null;
  try {
    raw = (await doc.getOutline()) as RawNode[] | null;
  } catch {
    raw = null;
  }
  if (!raw || raw.length === 0) return autoOutline(pageCount, segment);
  const out: OutlineEntry[] = [];
  await walk(doc, raw, 0, "o", out);
  if (out.length === 0) return autoOutline(pageCount, segment);
  return out;
}

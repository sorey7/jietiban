// 页面上的图片：原始字节留在文档目录里（`图片/<id>.png`），屏幕上按文件读一次就缓存。
// 读是异步的，读好之前先不画，读好以后叫一声让画布重画——不会因为一张图没读完就整页空白。
import { joinPath, readBinary } from "../platform/files";
import { useDoc } from "../store/doc";
import { useLibrary } from "../store/library";

export interface LoadedImage {
  img: HTMLImageElement;
  bytes: Uint8Array;
  mime: string;
}

const cache = new Map<string, LoadedImage>();
const failed = new Set<string>();
const loading = new Set<string>();
const waiters = new Set<() => void>();

/** 画布订阅这个：有新图读好了就重画一次。 */
export function onImageReady(cb: () => void): () => void {
  waiters.add(cb);
  return () => waiters.delete(cb);
}

function notify(): void {
  for (const cb of waiters) cb();
}

function docPath(file: string): string {
  const { docFolder } = useLibrary.getState();
  const id = useDoc.getState().id;
  return id ? joinPath(docFolder(id), file) : file;
}

function toDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

/** 已经读好的图片；没读好就顺手排一次读取，返回 null 让调用方先跳过。 */
export function imageFor(file: string): HTMLImageElement | null {
  const hit = cache.get(file);
  if (hit) return hit.img;
  if (failed.has(file) || loading.has(file) || !file) return null;
  void load(file);
  return null;
}

export function primeImage(file: string, bytes: Uint8Array, mime: string): void {
  const img = new Image();
  img.onload = () => {
    cache.set(file, { img, bytes, mime });
    notify();
  };
  img.src = toDataUrl(bytes, mime);
}

/** 把盘上的图片读进来（导出时也要原始字节）。 */
export async function loadImageBytes(file: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const hit = cache.get(file);
  if (hit) return { bytes: hit.bytes, mime: hit.mime };
  try {
    const bytes = await readBinary(docPath(file));
    const mime = /\.jpe?g$/i.test(file) ? "image/jpeg" : "image/png";
    return { bytes, mime };
  } catch {
    return null;
  }
}

async function load(file: string): Promise<void> {
  loading.add(file);
  const data = await loadImageBytes(file);
  loading.delete(file);
  if (!data) {
    failed.add(file);
    return;
  }
  primeImage(file, data.bytes, data.mime);
}

/** 换文档时清掉缓存，免得拿着上一份的图。 */
export function resetImages(): void {
  cache.clear();
  failed.clear();
  loading.clear();
}

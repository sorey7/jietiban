// 批注和图片的落盘：批注存在文档目录的 `标注.json`（跟 `笔迹.json` 并排），
// 插入的图片原样存在 `图片/` 下，不重新编码、不压分辨率。
import { bytesToBase64, ensureDir, exists, joinPath, readBinary, readText, writeBinary, writeText } from "../platform/files";
import { parseObjects, type ObjBook } from "../objects/types";
import { useLibrary } from "./library";

export const OBJECTS_FILE = "标注.json";

function folderOf(docId: string): string {
  return useLibrary.getState().docFolder(docId);
}

export async function saveObjects(docId: string, objects: ObjBook): Promise<void> {
  const folder = folderOf(docId);
  await writeText(joinPath(folder, OBJECTS_FILE), JSON.stringify({ version: 1, pages: objects }, null, 2));
}

export async function loadObjects(docId: string): Promise<ObjBook> {
  const raw = await readText(joinPath(folderOf(docId), OBJECTS_FILE));
  if (!raw) return {};
  try {
    const data = JSON.parse(raw) as { pages?: unknown };
    return parseObjects(data.pages ?? {});
  } catch {
    return {};
  }
}

function extOf(mime: string): string {
  if (/jpe?g/i.test(mime)) return "jpg";
  if (/webp/i.test(mime)) return "webp";
  return "png";
}

/** 把一张图存进文档目录，返回相对路径（对象里只存这个短路径）。 */
export async function saveImageFile(docId: string, bytes: Uint8Array, mime: string, id: string): Promise<string> {
  const dir = joinPath(folderOf(docId), "图片");
  await ensureDir(dir);
  const name = `${id}.${extOf(mime)}`;
  await writeBinary(joinPath(dir, name), bytes);
  return `图片/${name}`;
}

/** 读回图片原始字节，导出时按原分辨率嵌进 PDF。 */
export async function readImageFile(docId: string, file: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  try {
    const bytes = await readBinary(joinPath(folderOf(docId), file));
    return { bytes, mime: /\.jpe?g$/i.test(file) ? "image/jpeg" : /\.webp$/i.test(file) ? "image/webp" : "image/png" };
  } catch {
    return null;
  }
}

/** 缩略图：打开过的文档把第一页存成 `缩略图/第1页.png`，首页卡片直接读它。 */
export async function saveThumbnail(docId: string, png: Uint8Array): Promise<void> {
  const dir = joinPath(folderOf(docId), "缩略图");
  await ensureDir(dir);
  await writeBinary(joinPath(dir, "第1页.png"), png);
}

export async function thumbnailExists(docId: string): Promise<boolean> {
  return exists(joinPath(folderOf(docId), "缩略图", "第1页.png"));
}

const thumbCache = new Map<string, string>();

/** 首页卡片的缩略图地址（data URL）。没有就返回 null，卡片显示灰块。 */
export async function thumbnailUrl(docId: string): Promise<string | null> {
  const hit = thumbCache.get(docId);
  if (hit) return hit;
  try {
    const bytes = await readBinary(joinPath(folderOf(docId), "缩略图", "第1页.png"));
    const url = `data:image/png;base64,${bytesToBase64(bytes)}`;
    thumbCache.set(docId, url);
    return url;
  } catch {
    return null;
  }
}

export function forgetThumbnail(docId: string): void {
  thumbCache.delete(docId);
}

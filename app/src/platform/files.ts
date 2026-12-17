// 所有文件读写都从这里走：在桌面版里交给 Rust 命令，
// 在没有桌面外壳的预览环境里退回内存，界面代码不用改。
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";

type TauriWindow = Window & { __TAURI_INTERNALS__?: unknown };

/** 自动备份的文件名后缀：`原名.解题板备份.pdf`，跟原件放在同一个文件夹。 */
export const BACKUP_SUFFIX = ".解题板备份.pdf";

export const isDesktop = (): boolean =>
  typeof window !== "undefined" && Boolean((window as TauriWindow).__TAURI_INTERNALS__);

/** 预览环境里的临时文件表，只在没有桌面外壳时使用，不落盘。 */
const memoryFiles = new Map<string, Uint8Array>();

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export interface PickedFile {
  name: string;
  path: string;
  bytes: Uint8Array;
}

/** 让老师挑 PDF，可以多选。 */
export async function pickPdfFiles(): Promise<PickedFile[]> {
  if (isDesktop()) {
    const picked = await openDialog({
      multiple: true,
      directory: false,
      filters: [{ name: "PDF 文件", extensions: ["pdf"] }],
    });
    if (!picked) return [];
    const paths = Array.isArray(picked) ? picked : [picked];
    const out: PickedFile[] = [];
    for (const path of paths) {
      const b64 = await invoke<string>("read_binary", { path });
      out.push({ name: baseName(path), path, bytes: base64ToBytes(b64) });
    }
    return out;
  }
  return pickInBrowser("application/pdf,.pdf", true);
}

/** 插入图片：只让挑 PNG 和 JPG，读出原始字节，不重新编码。 */
export async function pickImageFiles(): Promise<PickedImage[]> {
  if (isDesktop()) {
    const picked = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg"] }],
    });
    if (!picked) return [];
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (!path) return [];
    const b64 = await invoke<string>("read_binary", { path });
    return [{ name: baseName(path), mime: mimeOf(path), bytes: base64ToBytes(b64) }];
  }
  const files = await pickInBrowser("image/png,image/jpeg", false);
  return files.map((f) => ({ name: f.name, mime: mimeOf(f.name), bytes: f.bytes }));
}

export interface PickedImage {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export function mimeOf(path: string): string {
  if (/\.jpe?g$/i.test(path)) return "image/jpeg";
  if (/\.webp$/i.test(path)) return "image/webp";
  return "image/png";
}

/** 选资料库文件夹。 */
export async function pickFolder(suggested: string): Promise<string | null> {
  if (isDesktop()) {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: suggested,
      title: "选择资料库文件夹",
    });
    return typeof picked === "string" ? picked : null;
  }
  return memoryFiles.get("__folder__") ? suggested : suggested;
}

/** 导出时问老师存到哪里。kind 决定文件类型筛选（PDF / PNG / 文本 / 表格）。 */
export async function pickSavePath(
  defaultName: string,
  kind: "pdf" | "png" | "text" | "csv" = "pdf",
): Promise<string | null> {
  const filters =
    kind === "png"
      ? [{ name: "PNG 图片", extensions: ["png"] }]
      : kind === "text"
        ? [{ name: "文本文件", extensions: ["txt"] }]
        : kind === "csv"
          ? [{ name: "表格文件", extensions: ["csv"] }]
          : [{ name: "PDF 文件", extensions: ["pdf"] }];
  if (isDesktop()) {
    const picked = await saveDialog({ defaultPath: defaultName, filters });
    return picked ?? null;
  }
  return defaultName;
}

export async function defaultLibraryDir(): Promise<string> {
  if (isDesktop()) return invoke<string>("default_library_dir");
  return "我的文档\\解题板";
}

export async function readBinary(path: string): Promise<Uint8Array> {
  if (isDesktop()) {
    const b64 = await invoke<string>("read_binary", { path });
    return base64ToBytes(b64);
  }
  const hit = memoryFiles.get(path);
  if (!hit) throw new Error("没有这个文件");
  return hit;
}

/**
 * 验收专用：把写盘人为拖慢（毫秒）。默认 0，产品路径一点没变。
 * 只给 `_验收` 的尺子用：写 25MB 教材本来就要几百毫秒到几秒，这段窗口里换文档会不会串页，
 * 不人为拖慢根本复现不出来。只有 dev/testBridge.ts 会调它。
 */
let ioDelayMs = 0;

export function setIoDelay(ms: number): void {
  ioDelayMs = Math.max(0, Math.min(8000, Math.round(Number(ms) || 0)));
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export async function writeBinary(path: string, bytes: Uint8Array): Promise<void> {
  if (ioDelayMs > 0) await wait(ioDelayMs);
  if (isDesktop()) {
    await invoke("write_binary_atomic", { path, contents: bytesToBase64(bytes) });
    return;
  }
  memoryFiles.set(path, bytes);
}

export async function readText(path: string): Promise<string | null> {
  if (isDesktop()) return invoke<string | null>("read_text", { path });
  const hit = memoryFiles.get(path);
  return hit ? new TextDecoder().decode(hit) : null;
}

export async function writeText(path: string, text: string): Promise<void> {
  if (isDesktop()) {
    await invoke("write_text_atomic", { path, contents: text });
    return;
  }
  memoryFiles.set(path, new TextEncoder().encode(text));
}

export async function ensureDir(path: string): Promise<void> {
  if (isDesktop()) await invoke("ensure_dir", { path });
}

export async function exists(path: string): Promise<boolean> {
  if (isDesktop()) return invoke<boolean>("path_exists", { path });
  return memoryFiles.has(path);
}

/** 文件的大小和修改时间（毫秒）。不在就返回 null。 */
export interface FileMeta {
  size: number;
  mtimeMs: number;
}

export async function fileMeta(path: string): Promise<FileMeta | null> {
  if (isDesktop()) {
    const hit = await invoke<[number, number] | null>("file_meta", { path });
    return hit ? { size: hit[0], mtimeMs: hit[1] } : null;
  }
  const hit = memoryFiles.get(path);
  return hit ? { size: hit.byteLength, mtimeMs: 0 } : null;
}

/** 复制一份文件（自动备份用）。桌面版在 Rust 那边走「临时文件 + 改名」。 */
export async function copyFile(from: string, to: string): Promise<void> {
  if (isDesktop()) {
    await invoke("copy_file", { from, to });
    return;
  }
  const hit = memoryFiles.get(from);
  if (!hit) throw new Error("没有这个文件");
  memoryFiles.set(to, hit);
}

/** 删掉一个文件；本来就不在也算成功。 */
export async function removeFileQuiet(path: string): Promise<void> {
  if (isDesktop()) {
    await invoke("remove_file_quiet", { path });
    return;
  }
  memoryFiles.delete(path);
}

/** 文件夹里所有的「*.解题板备份.pdf」。 */
export interface BackupFile extends FileMeta {
  name: string;
}

export async function listBackups(dir: string): Promise<BackupFile[]> {
  if (isDesktop()) {
    const rows = await invoke<[string, number, number][]>("list_backups", { dir });
    return rows.map(([name, size, mtimeMs]) => ({ name, size, mtimeMs }));
  }
  const prefix = dir.replace(/[\\/]+$/, "") + "\\";
  const out: BackupFile[] = [];
  for (const [path, bytes] of memoryFiles) {
    if (!path.startsWith(prefix) || !path.endsWith(BACKUP_SUFFIX)) continue;
    out.push({ name: baseName(path), size: bytes.byteLength, mtimeMs: 0 });
  }
  return out;
}

/**
 * 清掉这个文件夹里写盘没写完留下的临时文件（只认 `.<名字>.<纯数字>.tmp`），
 * 返回删掉的文件名。删不掉的就跳过，不抛错——打开文档不该被这件事卡住。
 */
export async function sweepTemp(dir: string): Promise<string[]> {
  if (!isDesktop()) return [];
  try {
    return await invoke<string[]>("sweep_temp", { dir });
  } catch {
    return [];
  }
}

/**
 * 记住资料库在哪儿。这份小记录存在程序自己的配置目录里，
 * 因为资料库本身还没找到之前，没法把路径存进资料库。
 */
export async function readAppState(): Promise<Record<string, string>> {
  if (isDesktop()) {
    const raw = await invoke<string | null>("read_app_state");
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  }
  const raw = typeof localStorage !== "undefined" ? localStorage.getItem("jietiban.appstate") : null;
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function writeAppState(state: Record<string, string>): Promise<void> {
  const raw = JSON.stringify(state);
  if (isDesktop()) {
    await invoke("write_app_state", { contents: raw });
    return;
  }
  if (typeof localStorage !== "undefined") localStorage.setItem("jietiban.appstate", raw);
}

/** 用系统默认程序打开一个已经导出的文件或文件夹。 */
export async function openInSystem(path: string): Promise<void> {
  if (isDesktop()) await invoke("open_in_system", { path });
}

export function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function dirName(path: string): string {
  const idx = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return idx <= 0 ? path : path.slice(0, idx);
}

export function joinPath(...parts: string[]): string {
  return parts
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") : p.replace(/^[\\/]+|[\\/]+$/g, "")))
    .join("\\");
}

/** 没有桌面外壳时用浏览器自带的选文件框。 */
function pickInBrowser(accept: string, multiple: boolean): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", async () => {
      const files = Array.from(input.files ?? []);
      const out: PickedFile[] = [];
      for (const file of files) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const path = `memory://${file.name}`;
        memoryFiles.set(path, buf);
        out.push({ name: file.name, path, bytes: buf });
      }
      input.remove();
      resolve(out);
    });
    input.addEventListener("cancel", () => {
      input.remove();
      resolve([]);
    });
    input.click();
  });
}

/** 桌面版拖进来的是路径，直接读文件内容。 */
export async function filesFromPaths(paths: string[]): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const path of paths) {
    if (!/\.pdf$/i.test(path)) continue;
    out.push({ name: baseName(path), path, bytes: await readBinary(path) });
  }
  return out;
}

/** 把文件拖进窗口。桌面版拿到路径，预览版直接拿到内容。 */
export async function filesFromDrop(dataTransfer: DataTransfer): Promise<PickedFile[]> {
  const out: PickedFile[] = [];
  for (const file of Array.from(dataTransfer.files)) {
    if (!/\.pdf$/i.test(file.name)) continue;
    const bytes = new Uint8Array(await file.arrayBuffer());
    out.push({ name: file.name, path: `memory://${file.name}`, bytes });
  }
  return out;
}

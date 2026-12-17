// 历史版本：每点一次「保存」（把笔记写回原件）之后，把原件那一刻的样子抄一份进
// 文档/<id>/版本/。改错了、整片擦掉了，第二天才发现也能整份退回去。
//
// 三条定死的规矩（见 _验收/方案_历史版本.md 2026-12-09 定稿）：
// ① 抄写用现成的 copyFile（Rust 那边是「临时文件 + 改名」），写到一半被杀只留 .tmp，绝不留半截 PDF；
// ② 抄不动不许让保存失败 —— 保存本身才是老师要的那件事，历史是保险；
// ③ 只动 版本/ 里我们自己命名的文件，老师放在别处的任何东西一律不碰。
import {
  copyFile,
  ensureDir,
  exists,
  fileMeta,
  joinPath,
  readText,
  removeFileQuiet,
  sweepTemp,
  writeText,
} from "../platform/files";
import { useLibrary } from "../store/library";
import { settingNumber, useSettings } from "../store/settings";

export const VERSIONS_FOLDER = "版本";
/** 单文档版本目录总量的上限。超了从最老的删，永远至少留 1 版。 */
export const VERSIONS_MAX_BYTES = 300 * 1024 * 1024;

/** 我们自己的文件名形状。别的名字（老师手动放进去的东西）一概不删、不当版本。 */
const NAME_RE = /^\d{8}-\d{6}(-\d+)?\.pdf$/i;

const INDEX_NAME = "索引.json";

export interface VersionItem {
  name: string;
  path: string;
  size: number;
  /** 写这一版的时间（毫秒）。显示与排序都认它，不认文件 mtime（复制会让 mtime 变）。 */
  at: number;
  /** 页数：只在索引里有；没有就 null，界面上显示「—」。 */
  pages: number | null;
}

interface IndexItem {
  name: string;
  at: number;
  pages: number | null;
}

interface IndexFile {
  version: 1;
  items: IndexItem[];
}

/** 这一份文档的版本目录。 */
export function versionDirOf(docFolder: string): string {
  return joinPath(docFolder, VERSIONS_FOLDER);
}

function two(n: number): string {
  return String(n).padStart(2, "0");
}

/** 版本文件名：yyyyMMdd-HHmmss（方案给定的形状）。 */
function stampName(now = new Date()): string {
  return (
    `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}` +
    `-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
  );
}

/** 同一秒里存第二版时加 -2、-3……先到的那一版名字保持最干净。 */
async function freeName(dir: string, base: string): Promise<string> {
  let name = `${base}.pdf`;
  for (let n = 2; n < 60; n += 1) {
    if (!(await exists(joinPath(dir, name)))) return name;
    name = `${base}-${n}.pdf`;
  }
  return `${base}-${Date.now()}.pdf`;
}

async function readIndex(dir: string): Promise<IndexFile> {
  try {
    const raw = await readText(joinPath(dir, INDEX_NAME));
    if (!raw) return { version: 1, items: [] };
    const data = JSON.parse(raw) as IndexFile;
    if (!data || !Array.isArray(data.items)) return { version: 1, items: [] };
    const items = data.items
      .filter((one) => one && typeof one.name === "string" && NAME_RE.test(one.name))
      .map((one) => ({
        name: one.name,
        at: Number(one.at) || 0,
        pages: Number.isFinite(Number(one.pages)) ? Number(one.pages) : null,
      }));
    return { version: 1, items };
  } catch {
    // 索引坏了当作空的：盘上的 .pdf 不删（它可能是唯一的历史），只是列不出来。
    return { version: 1, items: [] };
  }
}

async function writeIndex(dir: string, index: IndexFile): Promise<void> {
  await writeText(joinPath(dir, INDEX_NAME), JSON.stringify(index, null, 2));
}

/** 上次快照自身花了多少毫秒（V5 判据要这个数，只给验收用）。 */
let lastSnapshotMs = 0;
const snapshotLog: number[] = [];

export function snapshotTiming(): { last: number; all: number[] } {
  return { last: lastSnapshotMs, all: [...snapshotLog] };
}

/**
 * 每份文档留几版：设置里「保留历史版本」，默认 5 份。
 * 上限 30 是滑杆的边界，这里再夹一次，免得设置文件里被人写进 9999。
 */
export function keepCount(): number {
  const n = settingNumber(useSettings.getState().values, "historyVersions", 5);
  return Math.max(1, Math.min(30, Math.round(Number(n) || 5)));
}

/** 把多余的和超体积的版本删掉。索引是唯一真源，所以删完只回写一次索引。 */
async function prune(dir: string, index: IndexFile): Promise<void> {
  const keep = keepCount();
  let items = index.items.slice();
  const gone: IndexItem[] = [];
  while (items.length > keep) {
    const oldest = items.shift();
    if (oldest) gone.push(oldest);
  }
  let total = 0;
  for (const one of items) {
    const meta = await fileMeta(joinPath(dir, one.name));
    total += meta ? meta.size : 0;
  }
  // 体积兜底：从最老的删，但至少留 1 版（正在用的那一版不许被自己删掉）。
  while (total > VERSIONS_MAX_BYTES && items.length > 1) {
    const oldest = items.shift();
    if (!oldest) break;
    const meta = await fileMeta(joinPath(dir, oldest.name));
    total -= meta ? meta.size : 0;
    gone.push(oldest);
  }
  for (const one of gone) {
    try {
      await removeFileQuiet(joinPath(dir, one.name));
    } catch {
      // 删不掉就留着，不影响这一次保存。
    }
  }
  if (gone.length > 0 || items.length !== index.items.length) {
    index.items = items;
    await writeIndex(dir, index);
  }
}

/**
 * 抄一版。
 * @param source 从哪份文件抄（正常是刚写完的原件；恢复前是「当前实际在用的那份」）
 * @param pages 这一版有多少页（只用来在对话框里显示，不给也对，显示「—」）
 */
export async function snapshotVersion(
  id: string,
  source: string,
  pages?: number,
): Promise<{ ok: boolean; name?: string; ms: number; error?: string }> {
  const started = performance.now();
  const finish = (out: { ok: boolean; name?: string; error?: string }) => {
    const ms = performance.now() - started;
    lastSnapshotMs = ms;
    snapshotLog.push(ms);
    if (snapshotLog.length > 40) snapshotLog.shift();
    return { ...out, ms };
  };
  if (!id) return finish({ ok: false, error: "没有文档" });
  const folder = useLibrary.getState().docFolder(id);
  if (!folder) return finish({ ok: false, error: "找不到文档目录" });
  const dir = versionDirOf(folder);
  try {
    await ensureDir(dir);
    // 上次写盘没写完留下的 .<名字>.<数字>.tmp，顺手清掉（只认这个形状）。
    void sweepTemp(dir);
    const name = await freeName(dir, stampName());
    const target = joinPath(dir, name);
    await copyFile(source, target);
    const index = await readIndex(dir);
    index.items.push({
      name,
      at: Date.now(),
      pages: Number.isFinite(pages) && pages ? Number(pages) : null,
    });
    // 先把新品种落进索引（索引是对话框的唯一真源；漏写就会出现「盘上有、列表里没有」）。
    await writeIndex(dir, index);
    await prune(dir, index);
    return finish({ ok: true, name });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return finish({ ok: false, error: message });
  }
}

/** 对话框要的清单：新的在上；盘上没了的条目顺手剔掉（索引自愈）。 */
export async function listVersions(id: string): Promise<VersionItem[]> {
  const folder = useLibrary.getState().docFolder(id);
  const dir = versionDirOf(folder);
  const index = await readIndex(dir);
  const out: VersionItem[] = [];
  let dropped = false;
  for (const one of index.items) {
    const path = joinPath(dir, one.name);
    const meta = await fileMeta(path);
    if (!meta) {
      dropped = true;
      continue;
    }
    out.push({ name: one.name, path, size: meta.size, at: one.at, pages: one.pages });
  }
  if (dropped) {
    index.items = index.items.filter((one) => out.some((live) => live.name === one.name));
    try {
      await writeIndex(dir, index);
    } catch {
      // 写不进去就下次再说，不影响列出来。
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * 恢复某一版：
 * ① 先把「现在实际在用的那份」存一版（恢复错了还能退回来）；
 * ② 把所选版本逐字节抄到 原文.pdf 和原件两处 —— **只抄副本等于没恢复**，
 *    因为打开文档时优先读原件（ui/useOpenDoc.ts:153-165）；
 * ③ 重记原件基准，否则下次保存会把自己的恢复认成「被别的程序改过」而拒写。
 * 重载由调用方做（关标签 + 重新打开），这个函数只碰磁盘。
 */
export async function restoreVersion(
  id: string,
  name: string,
  pages?: number,
  opts?: { alreadyBackedUp?: boolean },
): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!NAME_RE.test(name)) return { ok: false, count: 0, error: "不认识的版本文件名" };
  const library = useLibrary.getState();
  const folder = library.docFolder(id);
  const dir = versionDirOf(folder);
  const source = joinPath(dir, name);
  if (!(await exists(source))) return { ok: false, count: 0, error: "这一版已经不在了" };
  const entry = library.entries.find((one) => one.id === id);
  const original = joinPath(folder, "原文.pdf");
  const live = entry?.sourcePath;
  const liveExists = live ? await exists(live) : false;
  try {
    // ① 先存当前：有原件就用原件，没有就用资料库副本。
    // 调用方（对话框）若刚刚为了「把纸上未写进 PDF 的笔迹一起留住」先保存过一次，
    // 那一保存本身就已经抄了一版，这里不再抄第二版 —— 否则每点一次恢复白白吃掉两版。
    if (!opts?.alreadyBackedUp) {
      await snapshotVersion(id, liveExists && live ? live : original, pages);
    }
    // ② 抄到两处
    await copyFile(source, original);
    if (liveExists && live) {
      await copyFile(source, live);
      // ③ 基准换成刚刚恢复的这一份。
      const { rememberStamp } = await import("../platform/fileStamp");
      await rememberStamp(live);
    }
    const after = await readIndex(dir);
    return { ok: true, count: after.items.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, count: 0, error: message };
  }
}

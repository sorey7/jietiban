// 「这份文件刚才有没有被别的程序改过」：打开时记下大小 + 修改时间，写盘前再对一眼。
//
// 为什么非要记在内存里、不写进资料库：这个基准点只在「这一次打开期间」有意义。
// 记在盘上反而会跨天复用，第二天永远对不上、天天误报「被改过」。
import { fileMeta } from "./files";

export interface FileStamp {
  size: number;
  mtimeMs: number;
}

/** 路径当键，统一斜杠和大小写（Windows 上 C:\A.pdf 和 c:/a.pdf 是同一个文件）。 */
function keyOf(path: string): string {
  return path.replace(/\//g, "\\").toLowerCase();
}

const stamps = new Map<string, FileStamp>();

/** 记下「现在盘上这份长这样」。打开文档时调一次，每次保存成功后调一次。 */
export async function rememberStamp(path: string): Promise<FileStamp | null> {
  try {
    const meta = await fileMeta(path);
    if (!meta) {
      stamps.delete(keyOf(path));
      return null;
    }
    stamps.set(keyOf(path), meta);
    return meta;
  } catch {
    return null;
  }
}

/** 打开时记的那一份（没记过就是 null）。 */
export function stampOf(path: string): FileStamp | null {
  return stamps.get(keyOf(path)) ?? null;
}

export type StampVerdict = "same" | "changed" | "gone" | "unknown";

/**
 * 现在盘上的这份，还是打开时那一份吗？
 * - same    没动过，可以写
 * - changed 大小或修改时间变了 —— 别人（Acrobat、网盘同步）动过，不许覆盖
 * - gone    文件不在原位置了
 * - unknown 没记过基准（比如很早以前就开着的标签），没法比
 */
export async function stampVerdict(path: string): Promise<StampVerdict> {
  const known = stampOf(path);
  const now = await fileMeta(path).catch(() => null);
  if (!now) return "gone";
  if (!known) return "unknown";
  return now.size === known.size && now.mtimeMs === known.mtimeMs ? "same" : "changed";
}

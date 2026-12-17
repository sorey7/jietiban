// 保存前先留一份备份 —— 老师点「保存」改的是 PDF 原件，写坏了要能退回去。
//
// 规矩（见作业单 S19）：跟原件放同一个文件夹、叫「原名.解题板备份.pdf」、只留最近一份、
// 超过 48 小时的旧备份在下次保存时顺手清掉。备份不进资料库目录（会撑爆），
// 也不进「最近文档」（它不是老师要打开的东西）。
import {
  BACKUP_SUFFIX,
  baseName,
  copyFile,
  dirName,
  joinPath,
  listBackups,
  removeFileQuiet,
} from "../platform/files";

/** 旧备份留多久：两天。再久说明那份文档老师已经不在这儿改了。 */
export const BACKUP_MAX_AGE_MS = 48 * 60 * 60 * 1000;

/** 「C:\卷子\期中.pdf」→「C:\卷子\期中.解题板备份.pdf」。 */
export function backupPathFor(target: string): string {
  const stem = baseName(target).replace(/\.pdf$/i, "");
  return joinPath(dirName(target), `${stem}${BACKUP_SUFFIX}`);
}

/**
 * 写盘前抄一份备份。每次都用「现在盘上这份」覆盖上一次的备份，
 * 于是备份里永远是「上一次保存之后、这一次保存之前」的样子，且始终只有一份。
 */
export async function ensureBackup(
  target: string,
): Promise<{ ok: boolean; path: string; error?: string }> {
  const path = backupPathFor(target);
  try {
    await copyFile(target, path);
    return { ok: true, path };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, path, error: message };
  }
}

/**
 * 清掉同一文件夹里超过 48 小时的旧备份。当前这份（keep）永远留着。
 * 删不掉就跳过，不抛错——清理不该让保存失败。
 */
export async function purgeStaleBackups(
  dir: string,
  keep: string,
  now = Date.now(),
): Promise<string[]> {
  const gone: string[] = [];
  const keepName = baseName(keep).toLowerCase();
  let all: Awaited<ReturnType<typeof listBackups>> = [];
  try {
    all = await listBackups(dir);
  } catch {
    return gone;
  }
  for (const one of all) {
    if (one.name.toLowerCase() === keepName) continue;
    if (now - one.mtimeMs < BACKUP_MAX_AGE_MS) continue;
    try {
      await removeFileQuiet(joinPath(dir, one.name));
      gone.push(one.name);
    } catch {
      // 删不掉就留着，不影响这次保存。
    }
  }
  return gone;
}

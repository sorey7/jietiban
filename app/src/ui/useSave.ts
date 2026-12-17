// 「保存」= 把笔记写进你打开的那份 PDF 文件本身，按一下就好（追加几十 KB，不重写页面）。
// 「保存一份带笔迹的」= 另生成一份页面里真的画着笔迹的 PDF，专门用来发给别人、打印（慢，几十秒）。
//
// 两个分开的原因：47MB / 209 页的书，把笔迹画进页面要重写整份文件，
// 光引擎读一遍就 14 秒；日常写字不能每次都等这个。
import { exportPdfWithInk } from "../pdf/export";
import { writeNotes, type NotesPayload } from "../pdf/notes";
import { ensureBackup, purgeStaleBackups } from "../pdf/backup";
import { snapshotVersion } from "../pdf/versions";
import { currentBytes } from "../pdf/session";
import { readImageFile, saveObjects } from "../store/annotationFiles";
import { useDoc } from "../store/doc";
import { useLibrary } from "../store/library";
import { inkStyleFromSettings, settingText, useSettings } from "../store/settings";
import { baseName, dirName, joinPath, pickSavePath, readBinary, writeBinary } from "../platform/files";
import { rememberStamp, stampVerdict } from "../platform/fileStamp";
import { MSG, useFeedback } from "./feedback";

export type SaveOutcome =
  | { ok: true; path: string; bytes: number }
  | { ok: false; reason: "noDoc" | "noPath" | "failed" | "conflict" | "backupFailed" };

/** 现在屏幕上这一份的笔记，整理成能塞进 PDF 的形状。 */
export function notesFromDoc(): NotesPayload | null {
  const doc = useDoc.getState();
  if (!doc.id) return null;
  return {
    version: 1,
    savedAt: Date.now(),
    ink: doc.ink as unknown as Record<string, unknown>,
    objects: doc.objects as unknown as Record<string, unknown>,
    pageOrder: doc.pageOrder,
    rotations: [...doc.rotations],
    // 复制出来的页（插2）：不存这两项，重开时那一页就没了。
    aliases: doc.aliases as unknown as Record<string, number>,
    vRots: doc.vRots as unknown as Record<string, number>,
  };
}

/** 这份文档在盘上的原件路径。没有（预览环境拖进来的、或很早以前导入的条目）就是 null。 */
export function docFilePath(): string | null {
  const doc = useDoc.getState();
  if (!doc.id) return null;
  const entry = useLibrary.getState().entries.find((e) => e.id === doc.id);
  return entry?.sourcePath ?? null;
}

/**
 * 保存：把笔记写进原 PDF 文件。
 * 写入走「先写临时文件再改名」，写到一半断电也不会把书弄坏。
 *
 * 写之前还要过两道（S19）：
 * ① 对一眼大小和修改时间——被 Acrobat 或网盘动过就拒写，绝不闷头覆盖；
 * ② 把现在盘上的那份抄成「原名.解题板备份.pdf」——真写坏了还能退回去。
 */
export async function saveNow(): Promise<SaveOutcome> {
  const feedback = useFeedback.getState();
  const doc = useDoc.getState();
  if (!doc.id) {
    feedback.toast(MSG.noDoc, "warn");
    return { ok: false, reason: "noDoc" };
  }
  const payload = notesFromDoc();
  if (!payload) return { ok: false, reason: "noDoc" };
  const target = docFilePath();
  if (!target) return { ok: false, reason: "noPath" };

  const verdict = await stampVerdict(target);
  if (verdict === "gone") {
    feedback.toast(MSG.fileGone, "error");
    return { ok: false, reason: "failed" };
  }
  if (verdict === "changed") {
    feedback.toast(MSG.fileChanged, "error");
    return { ok: false, reason: "conflict" };
  }
  // 没记过基准（很早以前开着的标签）：拿现在这份当基准，先保住能存。
  if (verdict === "unknown") await rememberStamp(target);

  const backup = await ensureBackup(target);
  if (!backup.ok) {
    feedback.toast(
      `备份没写成（${backup.error ?? "原因不明"}），为了不把原件写坏，这次先不保存。检查一下磁盘空间或者换个文件夹试试。`,
      "error",
    );
    return { ok: false, reason: "backupFailed" };
  }

  try {
    const bytes = await readBinary(target);
    const next = writeNotes(bytes, payload);
    await writeBinary(target, next);
    // 刚写进去的这一份就是新基准，否则下次保存会把自己认成「被别的程序改过」。
    await rememberStamp(target);
    // 历史版本：把「刚写完的这份原件」抄一版进 文档/<id>/版本/。
    // 抄不动只是这一版没留下来，保存本身照样算成功 —— 保险不该反过来拦正事。
    const version = await snapshotVersion(doc.id, target, doc.pageCount);
    if (!version.ok) {
      feedback.toast(
        `历史版本这一版没存下来（${version.error ?? "原因不明"}）。文件本身已经保存好了。`,
        "warn",
      );
    }
    // 顺手清掉这个文件夹里超过 48 小时的旧备份，别攒着占地方。
    void purgeStaleBackups(dirName(target), backup.path);
    // 资料库那份副本也顺手对齐，别让两套数据打架。
    await useLibrary.getState().saveInk(doc.id, doc.ink);
    await saveObjects(doc.id, doc.objects);
    await useLibrary.getState().updateEntry(doc.id, {
      lastPage: doc.currentPage,
      pageCount: doc.pageCount,
      pageOrder: doc.pageOrder,
      aliases: doc.aliases,
      vRots: doc.vRots,
    });
    doc.markFileSaved();
    feedback.toast(`已保存进 ${baseName(target)}`, "done");
    return { ok: true, path: target, bytes: next.length };
  } catch {
    feedback.toast(
      "这个文件写不进去。可能是原文件被移走、或者在别的程序里开着（比如 Acrobat），关掉再试一次。",
      "error",
    );
    return { ok: false, reason: "failed" };
  }
}

/** 按一下保存（按钮、Ctrl+S、关窗口前的「保存」都走这里）。 */
export async function saveCurrent(): Promise<SaveOutcome> {
  const outcome = await saveNow();
  if (outcome.ok || outcome.reason !== "noPath") return outcome;
  // 这份是从资料库副本打开的、没有原件路径：退一步给它一份带笔迹的成品。
  useFeedback
    .getState()
    .toast("这份文档找不到原文件，先另存一份带笔迹的 PDF。以后用「打开文件」打开你那份 PDF，就能直接保存回去。", "warn");
  return saveWithInk();
}

/**
 * 「保存一份带笔迹的」：另存一份页面里真画着笔迹的 PDF。
 * fixedTarget 给了就直接写到那儿（自动验收、批量导出用），不给就弹对话框问位置。
 */
export async function saveWithInk(fixedTarget?: string): Promise<SaveOutcome> {
  const feedback = useFeedback.getState();
  const doc = useDoc.getState();
  const bytes = currentBytes();
  if (!doc.id || !bytes) {
    feedback.toast(MSG.noDoc, "warn");
    return { ok: false, reason: "noDoc" };
  }
  const settings = useSettings.getState().values;
  const stem = (doc.title || "文档").replace(/\.pdf$/i, "");
  const source = docFilePath();
  // 默认放在原件旁边，名字后面加「（含笔迹）」；老师想改名、换地方就在这一步改。
  const guess = source ? joinPath(dirName(source), `${stem}（含笔迹）.pdf`) : `${stem}（含笔迹）.pdf`;
  const target = fixedTarget ?? (await pickSavePath(guess));
  if (!target) return { ok: false, reason: "failed" };

  feedback.setBusy("正在把笔迹画进页面", MSG.exportProgress(1, doc.pageCount), 2);
  try {
    const result = await exportPdfWithInk({
      sourceBytes: bytes,
      ink: doc.ink,
      style: inkStyleFromSettings(settings),
      // 这份是拿去给别人看的，不能只导写过字的页。
      onlyInked: false,
      order: doc.pageOrder,
      rotations: doc.rotations,
      aliases: doc.aliases,
      vRot: doc.vRots,
      colorMode:
        settingText(settings, "exportColor", "solid") === "translucent" ? "translucent" : "solid",
      objects: doc.objects,
      readImage: (file) => readImageFile(doc.id as string, file),
      onProgress: (page, total) =>
        feedback.setBusy(
          "正在把笔迹画进页面",
          MSG.exportProgress(page, total),
          Math.round((page / total) * 95),
        ),
    });
    if (result.cancelled) {
      feedback.clearBusy();
      return { ok: false, reason: "failed" };
    }
    await writeBinary(target, result.bytes);
    feedback.clearBusy();
    feedback.toast(`已生成 ${baseName(target)}：页面里画着笔迹，别的软件和打印都看得见。`, "done");
    return { ok: true, path: target, bytes: result.bytes.length };
  } catch {
    feedback.clearBusy();
    feedback.toast("生成没有成功。检查一下磁盘空间，或者把 PDF 阅读器关掉再试。", "error");
    return { ok: false, reason: "failed" };
  }
}

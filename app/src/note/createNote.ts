// 新建一份空白笔记：生成真 PDF → 走导入那条路存进资料库 → 立刻打开。
// 保存、书签、打印、导出都不用另写，跟普通 PDF 完全一样。
import { useLibrary } from "../store/library";
import { useSettings } from "../store/settings";
import { useFeedback } from "../ui/feedback";
import { openFromLibrary } from "../ui/useOpenDoc";
import { buildNotePdf } from "./notePdf";
import { describeSpec, readSpec, type NoteSpec } from "./spec";

function pad(n: number, len = 2): string {
  return String(n).padStart(len, "0");
}

/** 「新建笔记 2026-11-11 20-40」。 */
export function noteName(now = new Date()): string {
  return `新建笔记 ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`;
}

/** 同名就加序号：第二次叫「新建笔记 … 2」。资料库里存的 fileName 带 .pdf，比的时候去掉。 */
export function uniqueNoteName(base: string): string {
  const taken = new Set(useLibrary.getState().entries.map((one) => one.fileName.replace(/\.pdf$/i, "")));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const next = `${base} ${n}`;
    if (!taken.has(next)) return next;
  }
  return `${base} ${Date.now()}`;
}

/** 上一次用的参数，设置里存着。 */
export function lastSpec(): NoteSpec {
  return readSpec(useSettings.getState().values.noteTemplates);
}

/** 把这次用的参数记下来，下次打开对话框还是它。 */
function rememberSpec(spec: NoteSpec): void {
  useSettings.getState().setValue("noteTemplates", spec);
}

/** 置顶 / 取消置顶。 */
export function togglePinned(id: string): void {
  const raw = useSettings.getState().values.notePinned;
  const list = Array.isArray(raw) ? raw.map(String) : [];
  const next = list.includes(id) ? list.filter((one) => one !== id) : [...list, id];
  useSettings.getState().setValue("notePinned", next);
}

/** 生成、入库、打开。整条路上任何一步出问题都给出中文说明。 */
export async function createNote(spec: NoteSpec): Promise<boolean> {
  const feedback = useFeedback.getState();
  rememberSpec(spec);
  feedback.setBusy("正在建一张新纸", "正在画格线…", 30);
  try {
    const bytes = await buildNotePdf(spec);
    const name = uniqueNoteName(noteName());
    feedback.setBusy("正在建一张新纸", "正在存进资料库…", 70);
    const [entry] = await useLibrary.getState().importFiles([
      { name: `${name}.pdf`, path: `memory://${name}.pdf`, bytes },
    ]);
    if (!entry) {
      feedback.clearBusy();
      feedback.toast("没能建出来：资料库还没准备好。", "error");
      return false;
    }
    feedback.setBusy("正在建一张新纸", "正在打开…", 88);
    await openFromLibrary(entry);
    feedback.clearBusy();
    feedback.toast(`建好了：${entry.fileName}（${describeSpec(spec)}）`, "done");
    return true;
  } catch {
    feedback.clearBusy();
    feedback.toast("没能建出来，再试一次。", "error");
    return false;
  }
}

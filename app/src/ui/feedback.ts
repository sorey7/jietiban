// 界面上的小提示和「正在忙」遮罩，都是临时状态，不进资料库。
import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  tone: "info" | "warn" | "error" | "done";
}

interface FeedbackState {
  toasts: Toast[];
  busy: string;
  busyDetail: string;
  busyPercent: number;
  toast: (text: string, tone?: Toast["tone"]) => void;
  dismiss: (id: number) => void;
  setBusy: (title: string, detail?: string, percent?: number) => void;
  clearBusy: () => void;
}

let seq = 1;

export const useFeedback = create<FeedbackState>((set, get) => ({
  toasts: [],
  busy: "",
  busyDetail: "",
  busyPercent: -1,
  toast: (text, tone = "info") => {
    const id = seq++;
    set((s) => ({ toasts: [...s.toasts, { id, text, tone }].slice(-4) }));
    window.setTimeout(() => get().dismiss(id), tone === "error" ? 6000 : 3600);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setBusy: (title, detail = "", percent = -1) =>
    set({ busy: title, busyDetail: detail, busyPercent: percent }),
  clearBusy: () => set({ busy: "", busyDetail: "", busyPercent: -1 }),
}));

/** 各处都用这几个句子，保证全应用说法一致。 */
export const MSG = {
  empty: "还没有打开文档。把 PDF 拖进窗口，或者点上面的「打开文件」。",
  broken: "这个 PDF 打不开，文件可能已经损坏。换一份试试。",
  password: "这个 PDF 有打开密码，解题板暂时打不开加密文档。可以先用别的软件去掉密码再导入。",
  large: (mb: number) => `文件有 ${mb}MB，打开会比较慢，请稍等。`,
  noUndo: "没有可以撤销的操作了。",
  noRedo: "没有可以重做的操作了。",
  exported: (path: string) => `已存到本机 ${path}`,
  exportProgress: (page: number, total: number) => `正在生成第 ${page} 页，共 ${total} 页。`,
  noDoc: "还没有打开文档。先打开一份 PDF 再导出。",
  notPdf: "只能打开 PDF 文件。",
  saved: "已存到本机",
  savedAt: (hhmm: string) => `已存到本机 ${hhmm}`,
  /** 保存前发现原件被别的程序动过 —— 拒写，别闷头覆盖。 */
  fileChanged: "这份文件在别的程序里改过了，先关掉它再保存。",
  fileGone: "原文件不在原来那个位置了，可能被移走或改名了。用「打开文件」再打开它一次。",
  /** 同一份文档只许住一个窗口（S15 方案 C）：两个窗口改同一份，谁后存谁把对方的笔迹盖掉。 */
  inOtherWindow: (title: string) =>
    `《${title}》在另一个窗口里开着。先把那边关掉，这边再打开——两个窗口改同一份会把笔迹盖掉。`,
};

// 多窗口（S15）：一份文档同时只许住在一个窗口里。
//
// 为什么要这张表：每个窗口是一套独立的前端（自己的 store、自己的 useDoc），
// 两个窗口盯同一份文档时，谁后落盘谁赢——实测 A 画的 3 笔会被 B 的自动保存整页盖成 1 笔，
// 两边都不提示，重启后那 2 笔不可恢复（`_验收/方案_S15_多窗口.md` 场景 3）。
// 所以先做方案 C：同一份文档的第二个窗口不开，给一句中文说明。
// 方案 B（两窗口同开一份、按笔合并）留在他点头之后，本文件不碰写盘链路。
//
// 表存在 localStorage 里：同一个进程的几个 webview 同源，读写的本来就是同一份存储，
// 比在 Rust 侧新开一个注册表省事，也不用新增命令。每个窗口 4 秒刷一次时间戳，
// 超过 15 秒没刷的条目当「那个窗口已经没了」，防止被强制结束后永久占着这份文档。
import { WebviewWindow, getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { isDesktop } from "../platform/files";
import { MSG, useFeedback } from "../ui/feedback";

const KEY = "jtb.windowClaims.v1";
/** 多久不刷新就当那个窗口没了。开关窗 + 自动保存的节奏下 15 秒够宽。 */
const STALE_MS = 15000;
/** 自己的心跳间隔。要比 STALE_MS 小得多，否则活着的窗口会被自己判死。 */
const BEAT_MS = 4000;

interface Claim {
  /** 占着这份文档的窗口标签（主窗口是 `main`，新窗口是 `doc-<文档 id>`）。 */
  w: string;
  /** 最后一次刷新的时刻，用来判断那个窗口还在不在。 */
  t: number;
}

type Book = Record<string, Claim>;

/** 本窗口的标签。非桌面环境（浏览器里预览）没有窗口这一说，给个固定名。 */
function ownLabel(): string {
  if (!isDesktop()) return "web";
  try {
    return getCurrentWebviewWindow().label;
  } catch {
    return "main";
  }
}

/** 本窗口占着的文档 id（心跳只刷这些）。 */
const mine = new Set<string>();

function read(): Book {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as Book;
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function write(book: Book): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    // 存不下就退化成「不拦」：功能照常，只是少了这道保护，别为此让打开文档失败。
  }
}

/** 清掉超时的条目：窗口崩掉、被任务管理器杀掉时没人来释放占位。 */
function alive(book: Book, now: number): Book {
  const out: Book = {};
  for (const [id, claim] of Object.entries(book)) {
    if (!claim || typeof claim.w !== "string") continue;
    if (now - Number(claim.t ?? 0) > STALE_MS) continue;
    out[id] = claim;
  }
  return out;
}

/** 这份文档被「别的窗口」占着时返回那个窗口的标签，否则 null。 */
export function holderOf(docId: string): string | null {
  if (!isDesktop()) return null;
  const claim = alive(read(), Date.now())[docId];
  if (!claim) return null;
  return claim.w === ownLabel() ? null : claim.w;
}

/**
 * 占住这份文档。已经被别的窗口占着就返回 false，调用方负责给提示、别打开。
 * label 可以指定成「将来那个新窗口的名字」——开新窗口时先在原地占好，
 * 免得两个窗口同时点开同一份、各自都以为自己是第一个。
 */
export function acquireDoc(docId: string, label = ownLabel()): boolean {
  if (!isDesktop()) return true;
  const now = Date.now();
  const book = alive(read(), now);
  const claim = book[docId];
  // 别人占着才拦。自己占着的（包括「这一份正要挪去新窗口」那种转交）放行。
  if (claim && claim.w !== label && claim.w !== ownLabel()) return false;
  book[docId] = { w: label, t: now };
  write(book);
  if (label === ownLabel()) mine.add(docId);
  else mine.delete(docId);
  return true;
}

/** 放开占位。只放自己的：别人接手的（比如这一份刚被挪去新窗口）一律不动。 */
export function releaseDoc(docId: string): void {
  mine.delete(docId);
  if (!isDesktop()) return;
  const book = alive(read(), Date.now());
  if (book[docId]?.w !== ownLabel()) return;
  delete book[docId];
  write(book);
}

/** 心跳：活着就把自己的占位续上；发现被别人接手了就撒手，别跟人家抢。 */
function startBeat(): void {
  if (!isDesktop()) return;
  window.setInterval(() => {
    if (mine.size === 0) return;
    const now = Date.now();
    const book = alive(read(), now);
    let touched = false;
    for (const id of [...mine]) {
      const claim = book[id];
      if (!claim) {
        // 被清掉了（我们有一段时间没刷）：重新占回来，自己的文档不能被别人抢走。
        book[id] = { w: ownLabel(), t: now };
        touched = true;
        continue;
      }
      if (claim.w !== ownLabel()) {
        mine.delete(id);
        continue;
      }
      book[id] = { w: claim.w, t: now };
      touched = true;
    }
    if (touched) write(book);
  }, BEAT_MS);
}

/** 新窗口的标签：一份文档一个，重复点「在新窗口打开」就是把那个窗口叫到前面。 */
export function windowLabelFor(docId: string): string {
  return `doc-${docId}`;
}

/**
 * 把一份文档开到一个新窗口里。返回 ok 表示窗口已经建出来；
 * busy 表示这份已经在别的窗口里开着（或者刚开过），调用方什么都不用做。
 */
export async function openDocInNewWindow(docId: string, title: string): Promise<"ok" | "busy"> {
  if (!isDesktop()) return "busy";
  const label = windowLabelFor(docId);
  const feedback = useFeedback.getState();
  // 已经有一个窗口开着它：把那个窗口叫到前面，不再开第二个。
  try {
    const exist = await WebviewWindow.getByLabel(label);
    if (exist) {
      await exist.unminimize();
      await exist.setFocus();
      feedback.toast(`《${title}》已经在新窗口里开着了，切过去了`, "done");
      return "busy";
    }
  } catch {
    // 查不到就当没开过，往下走正常开窗。
  }
  if (!acquireDoc(docId, label)) {
    feedback.toast(MSG.inOtherWindow(title), "warn");
    return "busy";
  }
  try {
    const win = new WebviewWindow(label, {
      url: `index.html?doc=${encodeURIComponent(docId)}`,
      title: `解题板 — ${title}`,
      width: 1360,
      height: 880,
      minWidth: 1024,
      minHeight: 700,
      center: true,
      // 插22：主窗口已经换成自绘标题栏，新窗口也得跟上，否则会多出一条原生栏、
      // 而且两个窗口的顶边高度不一样，切来切去会跳。
      decorations: false,
    });
    // 建窗失败（权限没配、label 不合法……）必须把占位退掉，否则这份文档从此打不开。
    win.once("tauri://error", () => {
      releaseDoc(docId);
      useFeedback.getState().toast("新窗口没开出来。先关掉再试一次。", "error");
    });
    return "ok";
  } catch {
    releaseDoc(docId);
    feedback.toast("新窗口没开出来。先关掉再试一次。", "error");
    return "busy";
  }
}

startBeat();

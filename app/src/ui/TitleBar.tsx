// 自绘标题栏（插22）：把 Windows 原生那一条换成程序自己画的。
//
// 为什么必须自绘：原生标题栏做不了「滑出」动效，只能整条突然出现/消失，
// 而且 `setDecorations` 一开一关会让整个界面重排、闪一下。他拍板的是方案 A——
// 默认整条收起，只在窗口左上角留一个 24×24 的小箭头，点一下整条从上面滑下来。
//
// 三条必须守住的：
// 1. 两层都是 `position: fixed`，**不占布局**：开合时纸面尺寸、scrollTop 一律不动。
// 2. 关闭按钮必须走 `getCurrentWindow().close()`，让它撞上 `useCloseGuard` 的
//    「还没写进 PDF，保存吗」；**禁止** destroy()（绕过拦截）与 quit_app（会退掉所有窗口）。
// 3. 拖动 / 双击最大化自己做（原生 caption 已经没了，Windows 不会替我们处理）：
//    空白处按下 → startDragging；350ms 内的第二下 → 最大化/还原。
//    不用 `data-tauri-drag-region`：那个属性在 WebView2 下会连按钮的点击一起吞掉，
//    而这套组合里 setPointerCapture 又不生效，点击一旦被吞就再也补不回来。
import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDesktop } from "../platform/files";
import { useFeedback } from "./feedback";

/** 标题文字跟 `document.title`（App.tsx 里按「解题板 vX — 文档名」写好了），
 *  这里只负责被动跟随，不再造第二份拼接逻辑。 */
function useWindowTitle(): string {
  const [text, setText] = useState(() => document.title || "解题板");
  useEffect(() => {
    const read = () => setText(document.title || "解题板");
    read();
    // document.title = ... 会改建 <title> 的文本，所以监听 head 的子树就够了。
    const mo = new MutationObserver(read);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, []);
  return text;
}

export function TitleBar() {
  const title = useWindowTitle();
  /** 整条是否滑出。每个窗口各自一份，互不影响。 */
  const [open, setOpen] = useState(false);
  const [maxed, setMaxed] = useState(false);
  const toast = useFeedback((s) => s.toast);
  /** 上一次按下的时刻：用来把「连点两下」认成最大化，而不是拖窗口。 */
  const lastDown = useRef(0);

  useEffect(() => {
    if (!isDesktop()) return;
    const win = getCurrentWindow();
    let stop: (() => void) | null = null;
    let dead = false;
    const sync = () => {
      void win
        .isMaximized()
        .then((v) => {
          if (!dead) setMaxed(v);
        })
        .catch(() => {});
    };
    sync();
    void win
      .onResized(sync)
      .then((fn) => {
        if (dead) fn();
        else stop = fn;
      })
      .catch(() => {});
    return () => {
      dead = true;
      stop?.();
    };
  }, []);

  /** 所有窗口动作统一兜底：ACL 少一条就会静默失败（0.20.x 那次「关不掉窗口」就是这么来的），
   *  所以绝不 catch 了当没事发生。 */
  const run = useCallback(
    (what: string, fn: () => Promise<unknown>) => {
      void fn().catch(() => {
        toast(`${what}没成功，窗口按钮权限可能被挡了`, "error");
      });
    },
    [toast],
  );

  const toggleMax = useCallback(() => {
    if (!isDesktop()) return;
    run("最大化", () => getCurrentWindow().toggleMaximize());
  }, [run]);

  const onBarDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".jtb-btn")) return;
    const now = Date.now();
    if (now - lastDown.current < 350) {
      lastDown.current = 0;
      toggleMax();
      return;
    }
    lastDown.current = now;
    if (!isDesktop()) return;
    run("拖动窗口", () => getCurrentWindow().startDragging());
  };

  return (
    <>
      {/* 收起态唯一露出来的东西：左上角那个小箭头。定位 fixed，不推开任何东西。 */}
      <button
        id="jtb-arrow"
        type="button"
        className="jtb-arrow"
        data-open={open ? "true" : "false"}
        title={open ? "收起窗口按钮" : "显示窗口按钮"}
        aria-label={open ? "收起窗口按钮" : "显示窗口按钮"}
        aria-expanded={open}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      <div
        id="jtb-titlebar"
        className="jtb-bar"
        data-open={open ? "true" : "false"}
        onPointerDown={onBarDown}
      >
        <span className="jtb-title" title={title}>
          {title}
        </span>
        <div className="jtb-btns">
          <button
            type="button"
            className="jtb-btn"
            data-act="min"
            title="最小化"
            aria-label="最小化"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => isDesktop() && run("最小化", () => getCurrentWindow().minimize())}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1">
              <path d="M0 5h10" />
            </svg>
          </button>
          <button
            type="button"
            className="jtb-btn"
            data-act="max"
            title={maxed ? "还原" : "最大化"}
            aria-label={maxed ? "还原" : "最大化"}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={toggleMax}
          >
            {maxed ? (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <rect x="0.5" y="2.5" width="7" height="7" />
                <path d="M2.5 2.5V0.5h7v7h-2" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <rect x="0.5" y="0.5" width="9" height="9" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="jtb-btn jtb-close"
            data-act="close"
            title="关闭"
            aria-label="关闭"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => isDesktop() && run("关闭", () => getCurrentWindow().close())}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1">
              <path d="M0 0l10 10M10 0L0 10" />
            </svg>
          </button>
        </div>
      </div>
    </>
  );
}

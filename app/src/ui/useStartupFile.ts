// 命令行直开：`jietiban.exe 某份.pdf` 或者把 PDF 拖到程序图标上，
// 启动后直接打开它——不用再点「打开文件」走一遍对话框。
// 这也让自动验收少一步：不用模拟 Ctrl+O 和系统对话框。
//
// 程序已经开着时又双击一份 PDF：第二个进程不会起窗口（Rust 侧单实例插件），
// 它把路径发成 `open-paths` 事件过来，这里接住、当第二次「打开文件」处理——
// 于是变成同一个窗口里多一个标签（S34 判据 3）。
import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { filesFromPaths, isDesktop } from "../platform/files";
import { openFiles } from "./useOpenDoc";

/** StrictMode 下 effect 会跑两遍，这里挡住，免得同一份文件被打开两次、监听器挂两个。 */
let started = false;

async function openPaths(paths: string[] | undefined): Promise<void> {
  if (!paths || paths.length === 0) return;
  try {
    const files = await filesFromPaths(paths);
    if (files.length > 0) await openFiles(files);
  } catch {
    // 路径读不了就当没带，别打扰用户。
  }
}

export function useStartupFile(): void {
  useEffect(() => {
    if (started || !isDesktop()) return;
    // 只让主窗口认命令行/双击传进来的文件（S15）：新开的窗口是「挪某一份过来」用的，
    // 它要是也去读一遍进程的启动参数，就会把主窗口那份又开一遍，还抢不上占位。
    try {
      if (getCurrentWebviewWindow().label !== "main") {
        started = true;
        return;
      }
    } catch {
      // 读不到标签就当主窗口。
    }
    started = true;
    void (async () => {
      // 先挂监听再读启动参数：反过来的话，两个实例几乎同时起来时事件会漏。
      // 监听器活到程序退出为止，不做卸载——这是根组件，一次就够。
      await listen<string[]>("open-paths", (event) => {
        void openPaths(event.payload);
      });
      try {
        const paths = await invoke<string[]>("startup_files");
        await openPaths(paths);
      } catch {
        // 命令行带进来的路径读不了就当没带，正常停在空白页，别打扰用户。
      }
    })();
  }, []);
}

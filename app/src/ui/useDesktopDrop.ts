// 桌面版的拖放：WebView2 里浏览器拿不到真实路径，所以听 Tauri 自己的拖放事件。
import { useEffect } from "react";
import { filesFromPaths, isDesktop } from "../platform/files";
import { openFiles } from "./useOpenDoc";

export function useDesktopDrop(): void {
  useEffect(() => {
    if (!isDesktop()) return;
    let stop: (() => void) | undefined;
    let gone = false;
    void (async () => {
      try {
        const { getCurrentWebview } = await import("@tauri-apps/api/webview");
        const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload as { type: string; paths?: string[] };
          if (payload.type !== "drop" || !payload.paths?.length) return;
          void filesFromPaths(payload.paths).then((files) => {
            if (files.length > 0) void openFiles(files);
          });
        });
        if (gone) unlisten();
        else stop = unlisten;
      } catch {
        // 没有桌面外壳时靠浏览器的拖放事件，这里什么也不做。
      }
    })();
    return () => {
      gone = true;
      stop?.();
    };
  }, []);
}

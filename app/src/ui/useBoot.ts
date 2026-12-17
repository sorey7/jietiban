// 启动时做的事：找到资料库、读回设置、把设置里跟界面有关的几项生效。
import { useEffect } from "react";
import { useLibrary } from "../store/library";
import { migrateOpsBar, settingText, useSettings } from "../store/settings";
import { useDoc, type ViewMode } from "../store/doc";
import { ensureItemTips } from "../store/pens";

export function useBoot(): void {
  const init = useLibrary((s) => s.init);
  const status = useLibrary((s) => s.status);
  const root = useLibrary((s) => s.root);
  const loadSettings = useLibrary((s) => s.loadSettings);
  const saveSettings = useLibrary((s) => s.saveSettings);
  const replaceAll = useSettings((s) => s.replaceAll);
  const values = useSettings((s) => s.values);
  const loaded = useSettings((s) => s.loaded);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (status !== "ready" || !root) return;
    let alive = true;
    void (async () => {
      const loadedValues = await loadSettings();
      if (!alive) return;
      // 迁移放在两条分支都要走的那一步：老存档里显式 true 会盖回默认值，必须一次性改成 false。
      if (loadedValues) replaceAll({ ...migrateOpsBar(loadedValues), libraryRoot: root });
      else replaceAll({ ...migrateOpsBar(useSettings.getState().values), libraryRoot: root });
      useSettings.getState().markLoaded();
      const current = useSettings.getState().values;
      useDoc.getState().setViewMode(settingText(current, "defaultView", "scroll") as ViewMode);
      // 老铅笔盒里的钢笔条目补一次笔尖名，补完写回，之后不再动。
      ensureItemTips();
    })();
    return () => {
      alive = false;
    };
  }, [status, root, loadSettings, replaceAll]);

  // 设置一改就存回 settings.json，等手停下来再写，免得频繁读盘。
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      void saveSettings(useSettings.getState().values);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [values, loaded, saveSettings]);

  // 配色跟着设置走。
  useEffect(() => {
    const theme = settingText(values, "theme", "dark");
    const root = document.documentElement;
    if (theme === "light") root.dataset.theme = "light";
    else if (theme === "dark") root.dataset.theme = "dark";
    else root.removeAttribute("data-theme");
    const scale = settingText(values, "uiScale", "100");
    root.style.setProperty("--ui-scale", String(Number(scale) / 100 || 1));
    // 「工具栏按钮大小」：紧凑、标准、大，真的改按钮的尺寸，不只是记个数。
    root.dataset.toolbarSize = settingText(values, "toolbarSize", "normal");
  }, [values]);
}

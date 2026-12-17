// 设置面板的值：默认值来自 settingsSchema，改动立刻生效，并存进资料库里的 settings.json。
import { create } from "zustand";
import { defaultSettings, SETTING_GROUPS } from "./settingsSchema";
import { DEFAULT_SHORTCUTS, type ShortcutMap } from "./shortcuts";
import type { InkStyle } from "../ink/stroke";

export type SettingValues = Record<string, unknown>;

interface SettingsState {
  values: SettingValues;
  loaded: boolean;
  setValue: (key: string, value: unknown) => void;
  replaceAll: (values: SettingValues) => void;
  reset: () => void;
  markLoaded: () => void;
}

function baseValues(): SettingValues {
  const v = defaultSettings();
  v.shortcuts = { ...DEFAULT_SHORTCUTS };
  return v;
}

export const useSettings = create<SettingsState>((set) => ({
  values: baseValues(),
  loaded: false,
  setValue: (key, value) =>
    set((s) => ({ values: { ...s.values, [key]: value } })),
  replaceAll: (values) => set({ values: { ...baseValues(), ...values } }),
  reset: () => set({ values: baseValues(), loaded: true }),
  markLoaded: () => set({ loaded: true }),
}));

export function settingNumber(values: SettingValues, key: string, fallback: number): number {
  const v = values[key];
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function settingBool(values: SettingValues, key: string, fallback: boolean): boolean {
  const v = values[key];
  return typeof v === "boolean" ? v : fallback;
}

export function settingText(values: SettingValues, key: string, fallback: string): string {
  const v = values[key];
  return typeof v === "string" ? v : fallback;
}

export function shortcutMap(values: SettingValues): ShortcutMap {
  const v = values.shortcuts;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    // 老设置文件里存的是当年那一份快捷键表：新加的条目（比如第十六轮的「反色 Ctrl+I」）
    // 不在里面。所以按「默认打底、存档覆盖」来合并，老用户升级后新快捷键也能用。
    const merged = { ...DEFAULT_SHORTCUTS, ...(v as ShortcutMap) };
    // 0.20 起 Ctrl+S 是「保存」（写进 PDF），导出挪到 Ctrl+Shift+S。
    // 老设置里 Ctrl+S 还绑在导出上，这里顺手搬一次，不然按 Ctrl+S 会跳出导出对话框。
    if (!(v as ShortcutMap).save && merged.exportPdf === "Ctrl+S") {
      merged.save = "Ctrl+S";
      merged.exportPdf = "Ctrl+Shift+S";
    }
    if (!merged.save) merged.save = "Ctrl+S";
    // S16：撤销/重做以前靠 useShortcuts 里写死的键保底，现在去掉那份写死，
    // 改成「只在存档里这一项是空的时候补默认」——用户主动改走的键不会被复活，
    // 设置文件被写坏（值成了空字符串/别的类型）时也不会出现「撤销按不出来」。
    if (!merged.undo) merged.undo = "Ctrl+Z";
    if (!merged.redo) merged.redo = "Ctrl+Shift+Z";
    return merged;
  }
  return { ...DEFAULT_SHORTCUTS };
}

const PRESSURE_WEIGHT: Record<string, number> = { light: 0.55, normal: 1, heavy: 1.8 };

/**
 * 插20：操作栏「书写时自动收起」默认值由 开 改 关（他 12-10 报落笔抬笔反复闪）。
 * 老存档里显式写了 `opsBarAutoHide: true`，`replaceAll` 会把存档值盖回来，所以光改 def 不生效
 * ⇒ 这里做一次性迁移：只迁「没迁过、且还是 true」的那种，迁完打标记。
 * 打标记的意义：他以后自己想开回来时，不会再被反复改回 false。
 */
export function migrateOpsBar(values: SettingValues): SettingValues {
  if (values.opsBarAutoHideMigrated === true) return values;
  // 首次启动就把标记落下（不管这次有没有真的改值）——
  // 不然「从来没有 true 的老存档」永远没有标记，他哪天自己把开关打开，下次启动又会被迁回 false，
  // 变成「这个开关怎么都开不住」。标记只是内部字段，不进设置面板。
  if (values.opsBarAutoHide === true) {
    return { ...values, opsBarAutoHide: false, opsBarAutoHideMigrated: true };
  }
  return { ...values, opsBarAutoHideMigrated: true };
}

/** 把设置换算成墨迹引擎认识的一组参数。 */
export function inkStyleFromSettings(values: SettingValues): InkStyle {
  const weight = settingText(values, "pressureWeight", "normal");
  return {
    pressure: settingBool(values, "pressure", true),
    pressureWeight: PRESSURE_WEIGHT[weight] ?? 1,
    smoothing: settingNumber(values, "smoothing", 60),
    highlighterOpacity: settingNumber(values, "highlighterOpacity", 35) / 100,
    highlighterFlat: settingText(values, "highlighterBlend", "seeThrough") === "seeThrough",
  };
}

/** 找到某一项的定义，设置面板和快捷键用。 */
export function findSetting(key: string) {
  for (const group of SETTING_GROUPS) {
    const hit = group.items.find((i) => i.key === key);
    if (hit) return hit;
  }
  return null;
}

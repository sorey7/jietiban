// 默认快捷键。每一项都可以在设置里改，改完立刻生效。

export interface ShortcutDef {
  action: string;
  label: string;
  keys: string;
}

export type ShortcutMap = Record<string, string>;

export const SHORTCUT_LIST: ShortcutDef[] = [
  { action: "openFile", label: "打开文件", keys: "Ctrl+O" },
  { action: "save", label: "保存（写进 PDF）", keys: "Ctrl+S" },
  { action: "exportPdf", label: "导出 PDF", keys: "Ctrl+Shift+S" },
  { action: "undo", label: "撤销", keys: "Ctrl+Z" },
  { action: "redo", label: "重做", keys: "Ctrl+Shift+Z" },
  { action: "toolPen", label: "切钢笔", keys: "1" },
  { action: "toolHighlighter", label: "切荧光笔", keys: "2" },
  { action: "toolEraser", label: "切橡皮", keys: "3" },
  { action: "widthDown", label: "笔粗变细", keys: "[" },
  { action: "widthUp", label: "笔粗变粗", keys: "]" },
  { action: "pageUp", label: "上一页", keys: "PageUp" },
  { action: "pageDown", label: "下一页", keys: "PageDown" },
  { action: "zoomIn", label: "放大", keys: "Ctrl+=" },
  { action: "zoomOut", label: "缩小", keys: "Ctrl+-" },
  { action: "fitWidth", label: "适应宽度", keys: "Ctrl+0" },
  { action: "actualSize", label: "实际大小", keys: "Ctrl+1" },
  { action: "addBookmark", label: "加书签", keys: "Ctrl+D" },
  { action: "find", label: "搜索文字", keys: "Ctrl+F" },
  { action: "print", label: "打印", keys: "Ctrl+P" },
  { action: "insertBlank", label: "插入空白页", keys: "Ctrl+Shift+N" },
  { action: "toggleInvert", label: "反色", keys: "Ctrl+I" },
  { action: "cancel", label: "取消当前操作", keys: "Esc" },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_LIST.reduce<ShortcutMap>((acc, s) => {
  acc[s.action] = s.keys;
  return acc;
}, {});

/** 把键盘事件整理成「Ctrl+Shift+Z」这种写法，方便比对。 */
export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const raw = e.key;
  let key = raw;
  if (raw === " ") key = "Space";
  else if (raw === "+") key = "=";
  else if (raw.length === 1) key = raw.toUpperCase();
  if (["Control", "Shift", "Alt", "Meta"].includes(raw)) return parts.join("+");
  parts.push(key);
  return parts.join("+");
}

/**
 * 设置表里看不见、但按下去也认的键（S16）。
 * 以前这几条写死在 useShortcuts 里，结果「改了撤销键，老 Ctrl+Z 还在撤销」——
 * 面板上写改了、实际没改。现在集中在这一张表里，只有两件事能用它：
 * ① 显式绑定查不到时的兜底；② 冲突提示能认出「这个键已经被内置占着」。
 */
export const SHORTCUT_ALIASES: { action: string; keys: string }[] = [
  { action: "redo", keys: "Ctrl+Y" },
  { action: "redo", keys: "Ctrl+Shift+Z" },
  { action: "pageUp", keys: "ArrowLeft" },
  { action: "pageDown", keys: "ArrowRight" },
];

export function labelOf(action: string): string {
  const def = SHORTCUT_LIST.find((s) => s.action === action);
  return def ? def.label : action;
}

/** 这一下按键对应哪个操作；没配到就返回空。 */
export function actionForCombo(map: ShortcutMap, combo: string): string | null {
  for (const [action, keys] of Object.entries(map)) {
    if (keys && keys.toLowerCase() === combo.toLowerCase()) return action;
  }
  return null;
}

/** 隐式别名。显式绑定优先：这一下已经被设置表绑给某个操作了，就不算别名。 */
export function aliasForCombo(map: ShortcutMap, combo: string): string | null {
  const lower = combo.toLowerCase();
  for (const keys of Object.values(map)) {
    if (keys && keys.toLowerCase() === lower) return null;
  }
  const hit = SHORTCUT_ALIASES.find((a) => a.keys.toLowerCase() === lower);
  return hit ? hit.action : null;
}

/** 这个键已经被别的操作占用了吗。 */
export function conflictFor(map: ShortcutMap, combo: string, action: string): string | null {
  for (const [other, keys] of Object.entries(map)) {
    if (other !== action && keys && keys.toLowerCase() === combo.toLowerCase()) {
      const def = SHORTCUT_LIST.find((s) => s.action === other);
      return def ? def.label : other;
    }
  }
  // 隐式键也要拦：把「下一页」设成 Ctrl+Y 不提示的话，按下去会被「重做」抢走，等于设了不生效。
  const alias = aliasForCombo(map, combo);
  if (alias && alias !== action) return `${labelOf(alias)}（内置按键）`;
  return null;
}

/** 这一项现在是不是默认键（设置面板用来决定要不要露那颗「恢复默认」）。 */
export function isDefaultBinding(map: ShortcutMap, action: string): boolean {
  return (map[action] ?? "") === DEFAULT_SHORTCUTS[action];
}

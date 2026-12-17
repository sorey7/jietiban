// 设置里的每一项：标题、灰字说明、右边是控件。
import { useEffect, useRef, useState } from "react";
import type { SettingItem } from "../store/settingsSchema";
import { comboFromEvent, conflictFor, DEFAULT_SHORTCUTS, isDefaultBinding, labelOf, SHORTCUT_LIST } from "../store/shortcuts";
import { shortcutMap, useSettings } from "../store/settings";
import { useLibrary } from "../store/library";
import { useDoc, type ViewMode } from "../store/doc";
import { applyViewMode } from "./viewMode";
import { useFeedback } from "./feedback";
import { Swatches, ToolOrder as ToolOrderControl, TrayItems } from "./SettingExtra";
import { noteSettingText } from "../note/spec";

const ANGLE_CHOICES = [0, 15, 30, 45, 60, 75, 90];

interface Props {
  item: SettingItem;
}

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`toggle ${on ? "is-on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="toggle-knob" />
    </button>
  );
}

function Choice({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="choice-row">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`choice ${value === option.value ? "is-active" : ""}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="slider-row">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="slider-value">
        {value}
        {unit ?? ""}
      </span>
    </div>
  );
}

function displayCombo(combo: string): string {
  // 键名照键盘上印的写就好，但修饰键用中文，免得屏幕上冒出拉丁词。
  return combo
    .replace(/Ctrl/g, "控制键")
    .replace(/Meta/g, "徽标键")
    .replace(/Alt/g, "换档键")
    .replace(/Shift/g, "上档键")
    .replace(/PageUp/g, "上一页键")
    .replace(/PageDown/g, "下一页键")
    .replace(/^Esc$|^Escape$/, "退出键");
}

function Shortcuts({ value }: { value: Record<string, string> }) {
  const setValue = useSettings((s) => s.setValue);
  // 面板上要显示的是「真正生效的那张表」，不是存档原文：
  // 老设置文件里没有后来新加的条目（比如反色 Ctrl+I），拿原文画会显示「未设置」，
  // 冲突提示也会按旧表报错名字（说 Ctrl+S 是「导出 PDF」）。合并规则和键盘那边同一个函数。
  const map = shortcutMap({ shortcuts: value });
  const feedback = useFeedback((s) => s.toast);
  const [listening, setListening] = useState<string | null>(null);
  // 一次只该有一个「等按键」的监听：以前连点两条键条会叠两个，按一下同时改两条、提示重复两遍。
  const stopRef = useRef<(() => void) | null>(null);

  useEffect(() => () => stopRef.current?.(), []);

  // 只写 shortcuts 这一项：抽屉底部那颗「恢复默认设置」会把铅笔盒条目、笔宽一起清掉，
  // 用户只是想退回一个键，不该连课上的笔都重配一遍。
  const write = (next: Record<string, string>) => setValue("shortcuts", next);

  const grab = (action: string) => {
    stopRef.current?.();
    setListening(action);
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const combo = comboFromEvent(e);
      if (combo.length === 0 || combo === "Escape") {
        stopRef.current?.();
        stopRef.current = null;
        setListening(null);
        return;
      }
      const conflict = conflictFor(map, combo, action);
      if (conflict) {
        feedback(`这个键已经是「${conflict}」了，换一个试试。`, "warn");
        return;
      }
      write({ ...map, [action]: combo });
      feedback(`「${labelOf(action)}」改成 ${displayCombo(combo)} 了。`, "done");
      stopRef.current?.();
      stopRef.current = null;
      setListening(null);
    };
    const stop = () => window.removeEventListener("keydown", onKey, true);
    stopRef.current = stop;
    window.addEventListener("keydown", onKey, true);
  };

  const resetOne = (action: string) => {
    write({ ...map, [action]: DEFAULT_SHORTCUTS[action] });
    feedback(`「${labelOf(action)}」回到默认键 ${displayCombo(DEFAULT_SHORTCUTS[action])}。`, "done");
  };

  const resetAll = () => {
    write({ ...DEFAULT_SHORTCUTS });
    feedback("快捷键都回默认了。铅笔盒和其它设置没动。", "done");
  };

  return (
    <div className="shortcut-list">
      {SHORTCUT_LIST.map((def) => {
        const changed = !isDefaultBinding(map, def.action);
        return (
          <div className="shortcut-item" key={def.action} data-shortcut-action={def.action}>
            <span>{def.label}</span>
            <span className="shortcut-btns">
              <button
                type="button"
                className={`key-chip ${listening === def.action ? "is-listening" : ""}`}
                data-shortcut-keys={map[def.action] ?? ""}
                onClick={() => grab(def.action)}
              >
                {listening === def.action ? "按下新的键…" : map[def.action] ? displayCombo(map[def.action]) : "未设置"}
              </button>
              {changed && (
                <button
                  type="button"
                  className="key-reset"
                  data-shortcut-reset={def.action}
                  title={`恢复默认（${displayCombo(DEFAULT_SHORTCUTS[def.action])}）`}
                  aria-label={`${def.label}恢复默认`}
                  onClick={() => resetOne(def.action)}
                >
                  ↺
                </button>
              )}
            </span>
          </div>
        );
      })}
      <button type="button" className="key-reset-all" data-shortcut-reset-all onClick={resetAll}>
        快捷键全部恢复默认
      </button>
    </div>
  );
}

export function SettingRow({ item }: Props) {
  const value = useSettings((s) => s.values[item.key]);
  const setValue = useSettings((s) => s.setValue);
  const reset = useSettings((s) => s.reset);
  const chooseRoot = useLibrary((s) => s.chooseRoot);
  const toast = useFeedback((s) => s.toast);
  // 「默认视图」这一项（S28）现在就是屏幕上的这份文档在用的视图：
  // 开着文档时读 doc.viewMode（这样铅笔栏菜单里改了，这里立刻跟着变），
  // 首页没有文档时才退回设置里存的那个值。
  const docView = useDoc((s) => s.viewMode);
  const hasDoc = useDoc((s) => s.id !== null);
  const viewSetting = item.key === "defaultView";
  const shownChoice = viewSetting && hasDoc ? docView : String(value ?? "");
  const commitChoice = (v: string) => {
    if (viewSetting) applyViewMode(v as ViewMode);
    else setValue(item.key, v);
  };

  const control = (() => {
    switch (item.kind) {
      case "switch":
        return <Toggle on={Boolean(value)} onChange={(v) => setValue(item.key, v)} />;
      case "choice":
        return (
          <Choice
            value={shownChoice}
            options={item.options ?? []}
            onChange={commitChoice}
          />
        );
      case "slider":
        return (
          <Slider
            value={Number(value ?? item.min ?? 0)}
            min={item.min ?? 0}
            max={item.max ?? 100}
            step={item.step ?? 1}
            unit={item.unit}
            onChange={(v) => setValue(item.key, v)}
          />
        );
      case "angles": {
        const list = Array.isArray(value) ? (value as number[]) : [];
        return (
          <div className="angle-row">
            {ANGLE_CHOICES.map((angle) => (
              <button
                key={angle}
                type="button"
                className={`choice ${list.includes(angle) ? "is-active" : ""}`}
                onClick={() =>
                  setValue(
                    item.key,
                    list.includes(angle) ? list.filter((a) => a !== angle) : [...list, angle].sort((a, b) => a - b),
                  )
                }
              >
                {angle}°
              </button>
            ))}
          </div>
        );
      }
      case "path":
        return (
          <div className="path-row">
            <span className="path-text" title={String(value ?? "")}>
              {String(value ?? "") || "还没有设置"}
            </span>
            <button type="button" className="choice" onClick={() => void chooseRoot()}>
              更改
            </button>
          </div>
        );
      case "toolOrder":
        return <ToolOrderControl value={Array.isArray(value) ? (value as string[]) : []} itemKey={item.key} tools={item.key === "penTrayTools" ? ["pen", "highlighter", "eraser"] : undefined} />;
      case "swatches":
        return <Swatches value={Array.isArray(value) ? (value as string[]) : []} itemKey={item.key} />;
      case "tray":
        return <TrayItems />;
      case "noteSpec":
        return <span className="readonly">{noteSettingText(item.key, value)}</span>;
      case "shortcuts":
        return <Shortcuts value={(value ?? {}) as Record<string, string>} />;
      case "button":
        return (
          <button
            type="button"
            className={`choice ${item.danger ? "is-danger" : ""}`}
            onClick={() => {
              if (item.action === "resetSettings") {
                reset();
                toast("已恢复默认设置。", "done");
              } else if (item.action === "clearData") {
                toast("清除数据要连点两次才会生效，这一步没有执行。", "warn");
              } else {
                toast("这一项在第三轮做完后再开放。", "warn");
              }
            }}
          >
            {item.label}
          </button>
        );
      default:
        return <span className="readonly">{String(value ?? "")}</span>;
    }
  })();

  return (
    <div className="setting-row" data-setting={item.key}>
      <div className="setting-text">
        <div className="setting-label">{item.label}</div>
        <div className="setting-note">{item.note}</div>
      </div>
      <div className="setting-control">{control}</div>
    </div>
  );
}

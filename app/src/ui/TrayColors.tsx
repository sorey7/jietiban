// 铅笔栏那排常用颜色：点一下换笔色；右键（触屏上长按）打开「改这个颜色」的小面板，
// 可以换成别的颜色、删掉这一格、或者在后面加一格。
// 数据就是设置第 46 项 penTrayColors，和设置面板里的「常用颜色」是同一份。
// 规矩：至少 4 个、最多 8 个。
import { useEffect, useRef, useState } from "react";
import { colorName } from "../store/pens";
import { useDoc } from "../store/doc";
import { useObjTool } from "../store/objTool";
import { useSettings } from "../store/settings";

export const MIN_COLORS = 4;
export const MAX_COLORS = 8;
export const DEFAULT_COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a"];
// 「加一个」时按这个顺序找「还没有的颜色」，找完都没有才退回当前颜色
const APPEND_PALETTE = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777"];

/** 读出常用颜色，坏的、重复的丢掉，不到 4 个就补默认色。 */
export function readColors(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw.filter((h): h is string => typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h)) : [];
  const unique = Array.from(new Set(list.map((h) => h.toLowerCase())));
  for (const hex of DEFAULT_COLORS) {
    if (unique.length >= MIN_COLORS) break;
    if (!unique.includes(hex)) unique.push(hex);
  }
  return unique.slice(0, MAX_COLORS);
}

export function TrayColors() {
  const values = useSettings((s) => s.values);
  const setValue = useSettings((s) => s.setValue);
  const color = useDoc((s) => s.color);
  const tool = useDoc((s) => s.tool);
  const colors = readColors(values.penTrayColors);
  const [editing, setEditing] = useState<number | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
  }, []);

  const save = (next: string[]) => setValue("penTrayColors", next);

  const pick = (hex: string) => {
    useDoc.getState().setColor(hex);
    const obj = useObjTool.getState();
    if (tool === "shape" || tool === "text" || tool === "note" || tool === "callout") obj.setColor(hex);
  };

  const replaceAt = (index: number, hex: string) => {
    const next = [...colors];
    next[index] = hex;
    save(next);
  };

  const removeAt = (index: number) => {
    if (colors.length <= MIN_COLORS) return;
    save(colors.filter((_one, i) => i !== index));
    setEditing(null);
  };

  const append = () => {
    if (colors.length >= MAX_COLORS) return;
    // 「加一个」要真的多出一格：编辑中的颜色如果已经在列表里，就换一个列表里还没有的颜色。
    const fresh =
      [editingHex, ...APPEND_PALETTE].find((hex) => hex && !colors.includes(hex.toLowerCase())) ?? editingHex ?? DEFAULT_COLORS[0];
    save([...colors, fresh]);
    setEditing(null);
  };

  const pressStart = (index: number) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setEditing(index);
      pick(colors[index]);
    }, 480);
  };
  const pressEnd = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const editingHex = editing === null ? null : colors[editing] ?? null;

  return (
    <div className="tray-colors" data-count={colors.length}>
      {colors.map((hex, index) => (
        <button
          key={`${hex}-${index}`}
          type="button"
          className={`tray-color ${color.toLowerCase() === hex.toLowerCase() ? "is-active" : ""}`}
          style={{ background: hex }}
          title={`${colorName(hex)}：点一下换成这个颜色；右键（长按）改这个色块`}
          aria-label={`常用颜色 ${colorName(hex)}`}
          onPointerDown={() => pressStart(index)}
          onPointerUp={pressEnd}
          onPointerLeave={pressEnd}
          onClick={() => {
            pressEnd();
            pick(hex);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            pressEnd();
            setEditing(editing === index ? null : index);
          }}
        >
          {editing === index && <span className="tray-color-dot" />}
        </button>
      ))}
      {editing !== null && editingHex && (
        <div className="tray-color-menu" role="dialog" aria-label="改常用颜色">
          <div className="menu-sub-note">第 {editing + 1} 个常用颜色</div>
          <label className="tray-color-pick" title="自己挑一个颜色">
            <input type="color" value={editingHex} onChange={(e) => replaceAt(editing, e.target.value)} />
            <span style={{ background: editingHex }} />
            <em>换颜色</em>
          </label>
          <div className="menu-sub-row">
            <button
              type="button"
              className="chip"
              disabled={colors.length >= MAX_COLORS}
              title={colors.length >= MAX_COLORS ? `最多 ${MAX_COLORS} 个` : "在后面加一个"}
              onClick={() => append()}
            >
              ＋ 加一个
            </button>
            <button
              type="button"
              className="chip"
              disabled={colors.length <= MIN_COLORS}
              title={colors.length <= MIN_COLORS ? `至少要留 ${MIN_COLORS} 个` : "删掉这一格"}
              onClick={() => removeAt(editing)}
            >
              删掉这个
            </button>
          </div>
          <div className="menu-sub-note">
            现在 {colors.length} 个（{MIN_COLORS}～{MAX_COLORS} 个）
          </div>
          <button type="button" className="chip" onClick={() => setEditing(null)}>
            收起
          </button>
        </div>
      )}
    </div>
  );
}

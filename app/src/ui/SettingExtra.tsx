// 设置面板里那几个「不是普通开关」的控件：工具排序、常用颜色、铅笔盒条目。
// 拆到这个文件，是为了让 SettingRow.tsx 守住三百行的上限。
import { useDoc } from "../store/doc";
import { defaultItems, saveItems, TOOL_NAMES, usePenItems } from "../store/pens";
import { stampLabel } from "../objects/stamp";
import { useSettings } from "../store/settings";
import { useFeedback } from "./feedback";
import { Icon } from "./icons";

const TOOL_LABELS: Record<string, string> = {
  pen: "钢笔",
  highlighter: "荧光笔",
  eraser: "橡皮",
  undo: "撤销",
  redo: "重做",
};

/** 显示哪些笔 / 工具栏显示哪些工具：勾选 + 上下挪。写进 key 指定的那一项。 */
export function ToolOrder({ value, itemKey, tools }: { value: string[]; itemKey: string; tools?: string[] }) {
  const setValue = useSettings((s) => s.setValue);
  // 第 45 项（显示哪些笔）在「铅笔盒已经自己排过」以后就不再管排序了（S39a 定的：栏里的顺序才是真的）。
  // 面板上必须把这件事写出来，不然勾了半天栏里没动，看着像坏了（S39c）。
  const savedTray = useSettings((s) => (itemKey === "penTrayTools" ? s.values.penTrayItems : null));
  const trayCustom = Array.isArray(savedTray) && savedTray.length > 0;
  const list = tools ?? ["pen", "highlighter", "eraser", "undo", "redo"];
  const order = (value.length > 0 ? value : list).filter((t) => list.includes(t));
  const chosen = new Set(order);

  const move = (index: number, delta: number) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setValue(itemKey, next);
  };

  const toggle = (tool: string) => {
    const next = chosen.has(tool) ? order.filter((t) => t !== tool) : [...order, tool];
    setValue(itemKey, next);
  };

  return (
    <div className="order-list">
      <div className="order-picks">
        {list.map((tool) => (
          <button
            key={tool}
            type="button"
            className={`choice ${chosen.has(tool) ? "is-active" : ""}`}
            onClick={() => toggle(tool)}
          >
            {TOOL_LABELS[tool] ?? tool}
          </button>
        ))}
      </div>
      {order.map((tool, index) => (
        <div className="order-item" key={tool}>
          <span>{TOOL_LABELS[tool] ?? tool}</span>
          <div>
            <button type="button" className="btn-icon btn-tiny" onClick={() => move(index, -1)} disabled={index === 0}>
              <Icon name="chevronUp" size={14} />
            </button>
            <button
              type="button"
              className="btn-icon btn-tiny"
              onClick={() => move(index, 1)}
              disabled={index === order.length - 1}
            >
              <Icon name="chevron" size={14} />
            </button>
          </div>
        </div>
      ))}
      {tools && (
        <div className="readonly" data-tray-governing={trayCustom ? "0" : "1"}>
          {trayCustom
            ? "铅笔盒已经在栏里自己排过了，这三项现在只管「回到默认」时的初始顺序。"
            : "现在按这个顺序摆铅笔盒。"}
        </div>
      )}
    </div>
  );
}

/** 常用颜色：铅笔盒中间那排色块，点开取色器就能改。 */
export function Swatches({ value, itemKey }: { value: string[]; itemKey: string }) {
  const setValue = useSettings((s) => s.setValue);
  const docColor = useDoc((s) => s.color);
  const list = value.length > 0 ? value : ["#111827", "#dc2626", "#2563eb", "#16a34a"];
  const change = (index: number, hex: string) => {
    const next = [...list];
    next[index] = hex;
    setValue(itemKey, next);
  };
  return (
    <div className="swatch-row">
      {list.map((hex, index) => (
        <label key={`${hex}-${index}`} className="swatch" style={{ background: hex }} title={hex}>
          <input type="color" value={hex} onChange={(e) => change(index, e.target.value)} />
        </label>
      ))}
      {list.length < 8 && (
        <button type="button" className="swatch is-add" title="把当前笔色存进常用颜色" onClick={() => setValue(itemKey, [...list, docColor])}>
          ＋
        </button>
      )}
    </div>
  );
}

/** 铅笔盒条目：这里报真实条数 + 前几条的名字，并能一键回默认。具体增删排序在底部铅笔栏的「+」里做。
 *  S39c：以前写死「回到默认的十一条」，而默认铅笔盒其实 19 条（文案和事实对不上）；这里一律按 defaultItems() 算。 */
export function TrayItems() {
  const items = usePenItems();
  const raw = useSettings((s) => s.values.penTrayItems);
  const toast = useFeedback((s) => s.toast);
  const custom = Array.isArray(raw) && raw.length > 0;
  const defCount = defaultItems().length;
  const names = items.slice(0, 5).map(shortName);
  return (
    <div className="tray-setting">
      <span className="readonly" data-tray-count={items.length} data-tray-custom={custom ? "1" : "0"}>
        现在 {items.length} 条{custom ? "（自己排的）" : `（默认 ${defCount} 条）`}
        {names.length > 0 ? `：${names.join("、")}` : ""}
        {items.length > names.length ? `…还有 ${items.length - names.length} 条` : ""}
      </span>
      <button
        type="button"
        className="choice"
        onClick={() => {
          // 存空数组 = 回到默认铅笔盒（usePenItems 在没存过条目时按默认摆）。
          saveItems([]);
          toast(`铅笔盒已回到默认的 ${defCount} 条。`, "done");
        }}
      >
        回到默认
      </button>
    </div>
  );
}

/** 设置行里只放得下短名字：钢笔、矩形、日期…（完整参数在铅笔栏的悬停提示里）。 */
function shortName(one: ReturnType<typeof usePenItems>[number]): string {
  if (one.tool === "shape") return SHAPE_NAMES[one.shape ?? "rect"] ?? "形状";
  if (one.tool === "stamp") return stampLabel(one.stamp ?? "check");
  return TOOL_NAMES[one.tool] ?? one.tool;
}

const SHAPE_NAMES: Record<string, string> = {
  rect: "矩形",
  ellipse: "椭圆",
  line: "线段",
  arrow: "箭头",
  polyline: "折线",
  polygon: "多边形",
  cloud: "云线",
};

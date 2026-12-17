// 铅笔栏：屏幕底部横贯整宽的一条，**只放书写用的东西**（S39b）——
// 左端 16×44 的把手可以把它收成一个 24×24 的小圆点（状态记进设置第 48 项）；
// 中间是铅笔盒条目（点一下就整套参数都换，不弹窗）、常用颜色；右端只留撤销 / 重做。
// 缩放、翻页、页码、保存、「⋯」都搬到屏幕边上的操作栏了（见 ui/OpsBar.tsx，位置在设置第 49 项）。
import { useEffect, useRef, useState } from "react";
import { SHAPE_LABELS } from "../objects/geometry";
import { STAMP_DEFS } from "../objects/stamp";
import { useDoc, type Tool } from "../store/doc";
import { useUi } from "../store/ui";
import { applyItem, isActive, itemLabel, MAX_ITEMS, newItem, saveItems, usePenItems, type PenItem } from "../store/pens";
import { settingBool, settingText, useSettings } from "../store/settings";
import { Icon, type IconName } from "./icons";
import { ItemGlyph } from "./PenGlyph";
import { toggleRuler } from "./ruler";
import { PenEditor } from "./PenEditor";
import { ABOUT_LINE, APP_VERSION } from "../version";
import { TrayColors } from "./TrayColors";
import { ThumbPanel } from "./ThumbPanel";
import { TrayHistory } from "./TrayOps";
import { useFeedback } from "./feedback";
import { PopVeil } from "./PopVeil";

const SIZES: Record<string, string> = { compact: "44", normal: "50", large: "56" };

export function PenTray() {
  const values = useSettings((s) => s.values);
  const setValue = useSettings((s) => s.setValue);
  const items = usePenItems();  const tool = useDoc((s) => s.tool);
  const color = useDoc((s) => s.color);
  const width = useDoc((s) => s.width);
  const opacity = useDoc((s) => s.opacity);
  const hiColor = useDoc((s) => s.highlighterColor);
  const hiWidth = useDoc((s) => s.highlighterWidth);
  // 插31：直尺开没开（它不是 Tool，是 useUi.ruler 这层辅助线的开关）。
  const rulerOn = useUi((s) => s.ruler.on);

  const visible = settingBool(values, "penTrayVisible", true);
  const collapsed = settingBool(values, "penTrayCollapsed", false);
  const side = settingText(values, "penTraySide", "bottom");
  const sizeName = settingText(values, "toolbarSize", "normal");
  // 插23：隔板去留（设置第 51 项）。值只挂在根节点的 data-divider 上，四条覆盖规则在 pentray.css，
  // 原有规则一行没改 ⇒ keep 档逐像素等于改前。
  const divider = settingText(values, "trayDivider", "tools");

  const [editing, setEditing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [paramsId, setParamsId] = useState<string | null>(null);
  /** 参数面板钉在哪一条上（S33）：被点那一条在栏内的中点 x、以及栏宽。 */
  const [paramsAnchor, setParamsAnchor] = useState<{ x: number; trayW: number } | null>(null);
  const dragFrom = useRef<number | null>(null);

  // 条目区「按住拖拽横移」：滚动条藏起来了，但没有它，条目多了就只能靠滚轮/双指。
  // 做法：按下记起点，横向挪过 6px 才认成拖拽（少于 6px 仍算点一下换笔），
  // 拖拽期间改 scrollLeft；松手后把紧跟着的那次 click 吃掉，避免顺手换了笔。
  const itemsRef = useRef<HTMLDivElement | null>(null);
  const scrollDrag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);

  // 插35：常态手势状态机（不进编辑态）——
  //   短按 <480ms 松手 = 换工具（照旧）；
  //   <480ms 横移 ≥6px = 滚动条目区（照旧）；
  //   按住 480ms 且位移 <6px = 拎起（is-lift）→ 拖动实时重排预览（dragOrder，不动 store）
  //   → 松手顺序变了才 saveItems 一次、吞掉 click；原地松手 = 开该条参数面板（旧长按功能不丢）；
  //   Esc / pointercancel / 失焦 = 丢弃预览、原序不变。
  const [liftId, setLiftId] = useState<string | null>(null);
  const [dragOrder, setDragOrder] = useState<PenItem[] | null>(null);
  const dragOrderRef = useRef<PenItem[] | null>(null);
  const itemsLatest = useRef(items);
  itemsLatest.current = items;
  const pressRef = useRef<{
    id: string;
    x: number;
    y: number;
    moved: boolean;
    lifted: boolean;
    el: HTMLElement;
    timer: number | null;
  } | null>(null);

  const clearPressTimer = () => {
    const p = pressRef.current;
    if (p?.timer) {
      window.clearTimeout(p.timer);
      p.timer = null;
    }
  };
  const cancelPress = () => {
    clearPressTimer();
    pressRef.current = null;
  };

  const onItemsDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editing) return; // 编辑态里按住条目是排序，不抢
    if (e.button !== 0) return;
    const el = itemsRef.current;
    if (!el) return;
    // 上一趟没收干净的残留先丢掉
    cancelPress();
    dragOrderRef.current = null;
    setDragOrder(null);
    setLiftId(null);
    scrollDrag.current = { x: e.clientX, left: el.scrollLeft, moved: false };
    // 只有按在条目本体（.tray-item）上才算长按候选；按在 caret、直尺固定格上不算
    const target = e.target instanceof Element ? e.target : null;
    const btn = target?.closest(".tray-item") as HTMLElement | null;
    const wrap = btn?.closest(".tray-item-wrap") as HTMLElement | null;
    const id = wrap?.dataset.itemId ?? null;
    if (!btn || !id) return;
    const p = {
      id,
      x: e.clientX,
      y: e.clientY,
      moved: false,
      lifted: false,
      el: btn,
      timer: null as number | null,
    };
    p.timer = window.setTimeout(() => {
      if (pressRef.current !== p || p.moved) return;
      p.timer = null;
      p.lifted = true;
      dragOrderRef.current = [...itemsLatest.current];
      setDragOrder(dragOrderRef.current);
      setLiftId(id);
    }, 480);
    pressRef.current = p;
  };

  /** 拎起后按指针位置算落点：优先 elementFromPoint 命中的条目（data-index），拿不到按各 wrap 中点最近者。 */
  const dropIndexAt = (x: number, y: number, from: number): number => {
    const el = itemsRef.current;
    if (!el) return from;
    const hit = (document.elementFromPoint(x, y) as Element | null)?.closest(".tray-item-wrap") as HTMLElement | null;
    if (hit && hit.dataset.itemId && hit.dataset.index !== undefined) {
      const n = Number(hit.dataset.index);
      if (Number.isFinite(n)) return n;
    }
    const wraps = [...el.querySelectorAll(".tray-item-wrap[data-item-id]")] as HTMLElement[];
    const vertical = !!el.closest(".pen-tray.side-left, .pen-tray.side-right");
    let best = from;
    let bestD = Infinity;
    for (const w of wraps) {
      if (w.dataset.index === undefined) continue;
      const r = w.getBoundingClientRect();
      const c = vertical ? r.top + r.height / 2 : r.left + r.width / 2;
      const d = Math.abs((vertical ? y : x) - c);
      if (d < bestD) {
        bestD = d;
        best = Number(w.dataset.index);
      }
    }
    return Number.isFinite(best) ? best : from;
  };

  const onItemsMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = scrollDrag.current;
    const el = itemsRef.current;
    if (!st || !el) return;
    const p = pressRef.current;
    if (p && p.lifted) {
      const order = dragOrderRef.current;
      if (!order) return;
      const from = order.findIndex((one) => one.id === p.id);
      if (from < 0) return;
      const to = dropIndexAt(e.clientX, e.clientY, from);
      if (to >= 0 && to < order.length && to !== from) {
        const next = [...order];
        const [one] = next.splice(from, 1);
        next.splice(to, 0, one);
        dragOrderRef.current = next;
        setDragOrder(next);
      }
      return;
    }
    const dx = e.clientX - st.x;
    if (p && !p.moved && Math.abs(dx) >= 6) {
      // 还没到 480ms 就挪开了：不再算长按，走滚动
      p.moved = true;
      clearPressTimer();
    }
    if (!st.moved && Math.abs(dx) < 6) return;
    st.moved = true;
    el.scrollLeft = st.left - dx;
  };

  const onItemsClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.stopPropagation();
    e.preventDefault();
  };

  // 插34：笔参数面板开着时 —— Esc 关；点铅笔盒（.pen-tray）和面板（.pen-params）以外的任何地方也关
  // （点纸面由 PopVeil 吃掉这一下，只关面板、不落笔）。换笔 / 点 caret / 点 × 的现有逻辑都不变。
  useEffect(() => {
    if (paramsId === null) return;
    const dismiss = () => {
      setParamsId(null);
      setParamsAnchor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(".pen-tray") || el?.closest(".pen-params")) return;
      dismiss();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [paramsId]);

  /** 被点那一条在栏内的位置（面板要贴着它展开）。 */
  const anchorOf = (el: HTMLElement | null): { x: number; trayW: number } | null => {
    const wrap = el?.closest(".tray-item-wrap") as HTMLElement | null;
    const tray = el?.closest(".pen-tray") as HTMLElement | null;
    if (!wrap || !tray) return null;
    const w = wrap.getBoundingClientRect();
    const t = tray.getBoundingClientRect();
    return { x: w.left - t.left + w.width / 2, trayW: t.width };
  };

  const openParams = (id: string | null, el: HTMLElement | null) => {
    setParamsId(id);
    setParamsAnchor(id ? anchorOf(el) : null);
  };

  // 插35：pointerup / pointercancel 挂 window 捕获段（不用 setPointerCapture，WebView2 里不生效），
  // Esc / 失焦取消；拎起后原地松手仍开该条参数面板，挪过则一次 saveItems 落盘。
  const openParamsRef = useRef(openParams);
  openParamsRef.current = openParams;
  useEffect(() => {
    const finish = () => {
      const p = pressRef.current;
      const st = scrollDrag.current;
      pressRef.current = null;
      scrollDrag.current = null;
      if (!p) {
        if (st?.moved) swallowClick.current = true;
        return;
      }
      if (p.timer) {
        window.clearTimeout(p.timer);
        p.timer = null;
      }
      if (p.lifted) {
        // 长按过：不管挪没挪，随后的 click 都吞掉（不换工具、不弹「点一下就关」的旧路径）
        swallowClick.current = true;
        const order = dragOrderRef.current;
        const orig = itemsLatest.current;
        dragOrderRef.current = null;
        setDragOrder(null);
        setLiftId(null);
        const changed = !!order && (order.length !== orig.length || order.some((one, i) => one.id !== orig[i]?.id));
        if (changed && order) {
          saveItems(order);
        } else {
          const item = orig.find((one) => one.id === p.id);
          if (item) openParamsRef.current(item.id, p.el);
        }
        return;
      }
      if (st?.moved || p.moved) swallowClick.current = true;
    };
    const cancel = () => {
      const p = pressRef.current;
      if (!p) {
        const st = scrollDrag.current;
        scrollDrag.current = null;
        if (st?.moved) swallowClick.current = true;
        return;
      }
      if (p.timer) {
        window.clearTimeout(p.timer);
        p.timer = null;
      }
      const wasLifted = p.lifted;
      pressRef.current = null;
      scrollDrag.current = null;
      dragOrderRef.current = null;
      setDragOrder(null);
      setLiftId(null);
      if (wasLifted) swallowClick.current = true;
      else if (p.moved) swallowClick.current = true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", cancel);
    };
  }, []);

  if (!visible) return null;

  const toggleCollapse = () => {
    // 顺手：收起铅笔栏时把参数面板一并收掉，展开后不会凭空又冒出来（paramsId 不清的旧毛病）。
    setParamsId(null);
    setParamsAnchor(null);
    setValue("penTrayCollapsed", !collapsed);
  };
  const params = paramsId ? items.find((i) => i.id === paramsId) ?? null : null;

  if (collapsed) {
    return (
      <button
        type="button"
        className={`tray-dot side-${side}`}
        style={{ ["--tray-h" as string]: `${SIZES[sizeName] ?? 50}px` }}
        onClick={toggleCollapse}
        title="展开铅笔栏"
        aria-label="展开铅笔栏"
      >
        <Icon name="pen" size={16} />
      </button>
    );
  }

  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = [...items];
    const [one] = next.splice(from, 1);
    next.splice(to, 0, one);
    saveItems(next);
  };

  const remove = (id: string) => {
    saveItems(items.filter((one) => one.id !== id));
    if (paramsId === id) openParams(null, null);
  };

  const add = (toolId: Tool, shape?: PenItem["shape"], stamp?: PenItem["stamp"]) => {
    if (items.length >= MAX_ITEMS) {
      // 静默不做事最气人：加不进去得说一句。
      useFeedback.getState().toast(`铅笔盒最多 ${MAX_ITEMS} 条，先删一条再加。`, "warn");
      return;
    }
    saveItems([...items, newItem(toolId, shape, stamp)]);
    setAddOpen(false);
  };

  return (
    <div
      className={`pen-tray side-${side} size-${sizeName} ${editing ? "is-editing" : ""} ${params ? "has-float" : ""} ${liftId ? "is-sorting" : ""}`}
      style={{ ["--tray-h" as string]: `${SIZES[sizeName] ?? 50}px`, gap: 4, paddingLeft: 8, paddingRight: 8 }}
      data-items={items.length}
      data-divider={divider}
      data-lift={liftId ?? undefined}
      data-sorting={liftId ? "1" : undefined}
    >
      {/* 挤的时候先压别处、不压条目区：条目间只留 2px，各块左右外边距归零（只作用在栏内）。 */}
      <style>{`.pen-tray { gap: 2px !important; padding-left: 6px !important; padding-right: 6px !important; } .pen-tray > * { margin-left: 0 !important; margin-right: 0 !important; }`}</style>
      <button type="button" className="tray-handle" onClick={toggleCollapse} title="收起铅笔栏（收成一个小圆点）">
        <span />
      </button>

      <div
        className="tray-items"
        ref={itemsRef}
        onPointerDown={onItemsDown}
        onPointerMove={onItemsMove}
        onClickCapture={onItemsClickCapture}
        // 条目多了就横向滚：不换行、不顶高栏高（栏高由 --tray-h 定死）。
        // maxWidth 必须覆盖：样式表里 .tray-items 有 max-width: 46vw，1441 宽时只给 663px，
        // 20 条放不下；去掉上限后条目区独占左边全部宽度。
        style={{ flex: "1 1 auto", minWidth: 0, maxWidth: "none", display: "flex", flexWrap: "nowrap", overflowX: "auto", overflowY: "hidden" }}
      >
        {(dragOrder ?? items).map((item, index) => (
          <div
            key={item.id}
            className={`tray-item-wrap ${
              isActive(item, tool, tool === "highlighter" ? hiColor : color, tool === "highlighter" ? hiWidth : width, opacity)
                ? "is-tool"
                : ""
            } ${liftId === item.id ? "is-lift" : ""}`}
            draggable={editing}
            data-item-id={item.id}
            data-index={index}
            data-lift={liftId === item.id ? "1" : undefined}
            style={{ flex: "0 0 auto", width: 36 }}
            onDragStart={() => (dragFrom.current = index)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom.current !== null) move(dragFrom.current, index);
              dragFrom.current = null;
            }}
          >
            <button
              type="button"
              className="tray-item"
              style={{ width: 36, minWidth: 36, boxSizing: "border-box" }}
              title={itemLabel(item)}
              aria-label={itemLabel(item)}
              onClick={(e) => {
                cancelPress();
                if (editing) openParams(item.id, e.currentTarget);
                else {
                  applyItem(item);
                  // 点一条笔只是换笔（「一按就写」），绝不自动弹参数面板（S33 / F10）。
                  openParams(null, null);
                }
              }}
            >
              <ItemGlyph item={item} />
            </button>
            {editing ? (
              <button type="button" className="tray-del" title="删掉这一条" onClick={() => remove(item.id)}>
                <Icon name="close" size={10} />
              </button>
            ) : (
              <button
                type="button"
                className="tray-caret"
                title="调这一条的参数"
                aria-label="调这一条的参数"
                onClick={(e) => openParams(paramsId === item.id ? null : item.id, e.currentTarget)}
              />
            )}
          </div>
        ))}
        {/* 插31：直尺固定格 —— 跟笔条目同排同大小，点一下开、再点一下关。
            它不是 Tool 枚举成员、不动 doc.tool，只是一层辅助线开关（ui/ruler.ts）；
            不写进 penTrayItems（老存档零迁移），编辑态也没有删除按钮、不参与拖动排序。 */}
        <div
          className={`tray-item-wrap tray-ruler-wrap ${rulerOn ? "is-tool" : ""}`}
          data-tray-ruler="1"
          style={{ flex: "0 0 auto", width: 36 }}
        >
          <button
            type="button"
            className="tray-item"
            style={{ width: 36, minWidth: 36, boxSizing: "border-box" }}
            title="直尺：点一下开 / 再点一下关"
            aria-label="直尺"
            aria-pressed={rulerOn}
            onClick={() => {
              cancelPress();
              openParams(null, null);
              toggleRuler();
            }}
          >
            <Icon name="ruler" size={16} />
          </button>
        </div>
      </div>

      <button
        type="button"
        className={`tray-add ${editing ? "is-on" : ""}`}
        title={editing ? "加一条：笔或形状" : "改铅笔盒：新增、删除、拖动排序、改参数"}
        onClick={() => (editing ? setAddOpen((v) => !v) : setEditing(true))}
      >
        <Icon name={editing ? "plus" : "settings"} size={16} />
      </button>
      {editing && (
        <button type="button" className="tray-done" onClick={() => { setEditing(false); openParams(null, null); setAddOpen(false); }}>
          完成
        </button>
      )}

      <span className="tray-sep" />
      {/* 撤销 / 重做留在底部：书写时高频，用户没要求搬。缩放、翻页、页码、保存、「⋯」在操作栏。 */}
      <TrayHistory />
      <span className="tray-sep" />
      {/* 橡皮没有颜色可挑（S24）：选中橡皮时整排色块不画，免得看着像「橡皮也能改颜色」。 */}
      {tool === "eraser" ? null : (
        <>
          <TrayColors />
        </>
      )}
      {/* 状态区小字：版本号。窗口标题被系统截断时，这里是最快看到「装的是哪一版」的地方。
          值来自构建期注入，不在这里写死（见 src/version.ts）。 */}
      <span className="tray-ver" title={`解题板 ${ABOUT_LINE}`}>
        v{APP_VERSION}
      </span>
      {params && (
        <PopVeil
          onDismiss={() => {
            setParamsId(null);
            setParamsAnchor(null);
          }}
        />
      )}
      {params && (
        <PenEditor item={params} list={items} anchor={paramsAnchor} onClose={() => openParams(null, null)} />
      )}
      {settingBool(values, "showThumbnails", true) && <ThumbPanel />}
      {/* 设置里「显示缩略图」关掉时，面板整个不画（那个开关就管这里）。 */}
      {addOpen && (
        <div className="tray-add-menu" data-add-menu="1">
          {/* S39a：工具盒里「能常驻的东西」一次列全 —— 笔、形状、批注工具、图章、图片。
              这里的顺序就是用户能在栏里拖出来的顺序，加进去以后可以随便挪。 */}
          <div className="menu-sub-note">笔</div>
          <div className="menu-sub-row">
            {(
              [
                ["pen", "钢笔", "pen"],
                ["highlighter", "荧光笔", "highlighter"],
                ["eraser", "橡皮", "eraser"],
                // 套索（S37）：管**手写笔迹**（圈一片 → 整体移动 / 缩放 / 删除）。
                ["lasso", "套索", "lasso"],
                // 选择（插13-入口）：管**批注对象**（文字框 / 便签 / 形状 / 图章 / 图片）。
                // 用户 11-30 定「选择没必要提到一级工具栏，应该作为铅笔盒里的一个工具」，
                // 入口从「⋯ → 插入」搬到这里；Tool 枚举、OBJECT_TOOLS、批注工具「放完回选择」都不动，
                // 与套索也不合并（套索管笔迹、选择管对象，2026-11-22 21:46 定）。
                ["select", "选择", "select"],
              ] as [Tool, string, IconName][]
            ).map(([id, label, icon]) => (
              // 界面上不写工具名（只允许出现在悬停提示里），这里只画图标。
              <button
                key={id}
                type="button"
                className="chip chip-icon"
                title={`加一条：${label}`}
                aria-label={`加一条：${label}`}
                data-add-tool={id}
                onClick={() => add(id)}
              >
                <Icon name={icon} size={16} />
              </button>
            ))}
          </div>
          <div className="menu-sub-note">形状</div>
          <div className="menu-sub-row">
            {SHAPE_LABELS.map((one) => (
              <button key={one.id} type="button" className="chip" data-add-shape={one.id} onClick={() => add("shape", one.id)}>
                {one.label}
              </button>
            ))}
          </div>
          <div className="menu-sub-note">批注工具（放完一个就回选择，和「插入」里一样）</div>
          <div className="menu-sub-row">
            {(
              [
                ["text", "文字框", "text"],
                ["note", "便签", "note"],
                ["callout", "引线", "callout"],
                ["mark", "高亮", "highlight"],
              ] as [Tool, string, IconName][]
            ).map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                className="chip chip-icon"
                title={`加一条：${label}`}
                aria-label={`加一条：${label}`}
                data-add-tool={id}
                onClick={() => add(id)}
              >
                <Icon name={icon} size={16} />
              </button>
            ))}
          </div>
          <div className="menu-sub-note">图章（一条一枚，点哪条盖哪枚）</div>
          <div className="menu-sub-row">
            {STAMP_DEFS.map((one) => (
              <button
                key={one.id}
                type="button"
                className="chip"
                title={`加一条图章：${one.label}`}
                data-add-stamp={one.id}
                onClick={() => add("stamp", undefined, one.id)}
              >
                {one.label}
              </button>
            ))}
          </div>
          <div className="menu-sub-note">图片</div>
          <div className="menu-sub-row">
            <button
              type="button"
              className="chip"
              title="加一条：图片（点它就挑一张 PNG / JPG，摆到当前页中间）"
              data-add-image="1"
              onClick={() => add("image")}
            >
              <Icon name="image" size={14} /> 图片
            </button>
          </div>
          <div className="menu-sub-note">最多 {MAX_ITEMS} 条；加完可以直接在栏里拖动排序，不要了就点条目上的 ×。</div>
        </div>
      )}
    </div>
  );
}

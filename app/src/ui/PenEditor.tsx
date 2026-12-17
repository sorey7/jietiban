// 铅笔盒条目的参数浮层（竖排小面板，宽 190）。
// 笔类：顶部笔尖三选（固定/可变/书法）+ 颜色 + 两条滑条（粗细、透明度）；
// 荧光笔：同一套滑条 + 档位 + 数值框；
// 橡皮（S24）：只有一条「半径」，不画颜色、透明度、粗细；
// 形状：描边粗细、描边透明度、填充开关、填充色、填充透明度。
// 改完立刻写回设置里的 penTrayItems，不用点确定。粗细的单位永远是 pt，这里不做任何换算。
import { isTipMode, TIP_MODES, type TipMode } from "../ink/tip";
import type { CSSProperties } from "react";
import { isNibShape, NIB_SHAPES, type NibShape } from "../ink/nib";
import { LINE_STYLES, lineOf } from "../ink/linestyle";
import { ERASER_RADIUS_DEFAULT } from "../ink/eraser";
import { STAMP_DEFS, stampLabel } from "../objects/stamp";
import type { StampKind } from "../objects/types";
import { applyItem, colorName, saveItems, type PenItem } from "../store/pens";
import { settingNumber, useSettings } from "../store/settings";
import { Icon } from "./icons";
import { ParamSlider } from "./ParamSlider";
import { TipCards } from "./TipCards";
import { NibCards } from "./NibCards";
import "../styles/penparam.css";

interface Props {
  item: PenItem;
  list: PenItem[];
  onClose: () => void;
  /**
   * 面板钉在哪（S33）：被点的那一条在铅笔栏里的水平位置（px）。
   * 不给就退回旧行为（贴右端）。
   */
  anchor?: { x: number; trayW: number } | null;
}

/** 粗细滑条的范围与档位。上限 16 是为了装下荧光笔、橡皮的 14 点，14 不会被夹成 12 或 16。
 *  （插30：选中形状后的属性条也用这两个常量，口径不另起一套。） */
export const WIDTH_MIN = 0.5;
export const WIDTH_MAX = 16;
const WIDTH_PRESETS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 6, 8, 12];

/** 透明度用百分数，档位 25/50/75/100。 */
const ALPHA_PRESETS = [25, 50, 75, 100];

const SHAPE_NAMES: Record<string, string> = {
  rect: "矩形",
  ellipse: "椭圆",
  line: "线段",
  arrow: "箭头",
  polyline: "折线",
  polygon: "多边形",
  cloud: "云线",
};

/** 改完之后：写回设置，且这条正在用的话立刻套上去。 */
export function updateItem(list: PenItem[], id: string, patch: Partial<PenItem>): PenItem[] {
  return list.map((one) => (one.id === id ? { ...one, ...patch } : one));
}

export function PenEditor({ item, list, onClose, anchor }: Props) {
  const values = useSettings((s) => s.values);
  const setValue = useSettings((s) => s.setValue);
  const stored = Array.isArray(values.penTrayColors) ? (values.penTrayColors as string[]) : [];
  // 颜色行和铅笔栏那排色块是同一份数据（设置第 46 项）。
  const palette = stored.length > 0 ? stored : ["#111827", "#dc2626", "#2563eb", "#16a34a"];
  const tip: TipMode = isTipMode(item.tip) ? item.tip : isTipMode(values.penTip) ? values.penTip : "variable";
  const nib: NibShape = isNibShape(item.nib) ? item.nib : isNibShape(values.penNib) ? values.penNib : "round";

  const patch = (next: Partial<PenItem>) => {
    saveItems(updateItem(list, item.id, next));
    // 正在用的那条改完要立刻生效，别等下一次点。
    applyItem({ ...item, ...next });
  };

  const setTip = (mode: TipMode) => {
    // 三张卡片选的是「这支笔怎么变粗细」，同时把它设成当前笔尖，下一次落笔就用新的。
    setValue("penTip", mode);
    patch({ tip: mode });
  };

  const setNib = (shape: NibShape) => {
    // 笔尖形状也进 settings.json 的笔定义里，同时设成当前笔尖 —— 只影响之后画的笔迹。
    setValue("penNib", shape);
    patch({ nib: shape });
  };

  const isShape = item.tool === "shape";
  const isPen = item.tool === "pen";
  const isHighlighter = item.tool === "highlighter";
  // 橡皮没有颜色、没有透明度、也没有「粗细」——它只有一个半径（S24）。
  const isEraser = item.tool === "eraser";
  // S39a 新进铅笔盒的三类：批注工具（颜色就有意义）、图章（印色 + 盖哪一枚）、图片（没有参数）。
  const isStamp = item.tool === "stamp";
  const isImage = item.tool === "image";
  const isNote = item.tool === "note";
  const isAnno = item.tool === "text" || item.tool === "note" || item.tool === "callout" || item.tool === "mark";
  /** 批注工具和图章：粗细 / 透明度 / 线型对它们没有意义，面板只留颜色（图章再多一行种类）。 */
  const simple = isAnno || isStamp;
  const eraserRadius = settingNumber(values, "eraserRadius", ERASER_RADIUS_DEFAULT);
  const title = isShape
    ? `${SHAPE_NAMES[item.shape ?? "rect"] ?? "形状"}`
    : isHighlighter
      ? "荧光笔"
      : isPen
        ? "钢笔"
        : item.tool === "eraser"
          ? "橡皮"
          : isStamp
            ? `图章 · ${stampLabel(item.stamp ?? "check")}`
            : item.tool === "text"
              ? "文字框"
              : item.tool === "note"
                ? "便签"
                : item.tool === "callout"
                  ? "引线"
                  : item.tool === "mark"
                    ? "高亮"
                    : item.tool === "image"
                      ? "图片"
                      : "这一条";

  /** 面板宽度（与 penpanel.css 里 .pen-params 的 width 一致），用来算居中位置。 */
  const PANEL_W = 190;
  // 贴着被点的那一条展开（S33）：以前一律贴铅笔栏右端，点最左边的黑笔、面板跑到最右边，
  // 用户得横跨半个屏幕去够（F2）。现在夹在栏内，尽量对准那一条的中点。
  const place: CSSProperties | undefined = anchor
    ? {
        left: Math.max(8, Math.min(Math.max(8, anchor.trayW - PANEL_W - 8), anchor.x - PANEL_W / 2)),
        right: "auto",
      }
    : undefined;

  const swatches = (active: string, onPick: (hex: string) => void) => (
    <div className="params-swatches">
      {palette.map((hex) => (
        <button
          key={hex}
          type="button"
          className={`params-swatch ${active.toLowerCase() === hex.toLowerCase() ? "is-active" : ""}`}
          style={{ background: hex }}
          title={colorName(hex)}
          onClick={() => onPick(hex)}
        />
      ))}
      <label className="params-swatch is-picker" title="取色器：自己挑一个颜色">
        <input type="color" value={active} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  );

  return (
    <div className="pen-params" role="dialog" aria-label="这条的笔参数" style={place} data-anchored={anchor ? "1" : "0"}>
      <div className="params-head">
        <span>{title}</span>
        <button type="button" className="btn-icon btn-tiny" onClick={onClose} title="收起参数">
          <Icon name="close" size={14} />
        </button>
      </div>

      {isPen && (
        <>
          <TipCards value={tip} onChange={setTip} />
          <div className="params-hint">{TIP_MODES.find((m) => m.id === tip)?.note ?? ""}</div>
          <div className="params-label">笔尖形状</div>
          <NibCards value={nib} onPick={setNib} />
          <div className="params-hint">{NIB_SHAPES.find((m) => m.id === nib)?.note ?? ""}</div>
        </>
      )}

      {isImage ? (
        <div className="params-hint" data-params="image">
          点这一条会弹出「挑图片」的窗口，挑完把图摆到当前页中间；取消或没挑都什么都不改，工具仍是原来那一支。
        </div>
      ) : isEraser ? (
        // 橡皮只留「半径」这一条：颜色、透明度、笔宽对它毫无意义，画出来只会让人以为能调。
        // 改的是设置里的橡皮半径（和设置面板同一个值），侧键橡皮当场跟着变。
        <ParamSlider
          label="半径"
          value={eraserRadius}
          min={4}
          max={40}
          step={1}
          unit="点"
          presets={[6, 10, 20, 30]}
          onChange={(next) => setValue("eraserRadius", next)}
          hint="单位是点，1 点约 0.35 毫米。调大一把擦一片，调小只蹭掉笔尖底下那一小块。"
        />
      ) : (
        <>
          <div className="params-label">{isShape ? "描边色" : isStamp ? "印色" : isNote ? "纸色" : "颜色"}</div>
          {swatches(item.color, (hex) => patch({ color: hex }))}

          {/* 图章条目带「盖哪一枚」（S39a）：盒里七枚并排，想换一枚不用删了重加。 */}
          {isStamp && (
            <>
              <div className="params-label">这一条盖哪一枚</div>
              <div className="params-presets" data-row="stamp">
                {STAMP_DEFS.map((one) => (
                  <button
                    key={one.id}
                    type="button"
                    className={`preset ${(item.stamp ?? "check") === one.id ? "is-on" : ""}`}
                    data-stamp={one.id}
                    aria-pressed={(item.stamp ?? "check") === one.id}
                    onClick={() => patch({ stamp: one.id as StampKind })}
                  >
                    {one.label}
                  </button>
                ))}
              </div>
              {/* 大小用比例而不是点数（插24）：七枚章原始尺寸差很多（√ 56 方章、日期 132×40 横条），
                  一个百分比通吃；100% 就是各枚章现在的样子，逐点一致。 */}
              <ParamSlider
                label="大小"
                value={Math.round((item.scale ?? 1) * 100)}
                min={40}
                max={300}
                step={5}
                unit="%"
                presets={[70, 100, 150, 200]}
                onChange={(next) => patch({ scale: next === 100 ? undefined : next / 100 })}
                hint="100% 就是默认大小。盖的时候想临时更大，直接在纸上拖一个框就行（框多大章多大）。"
              />
            </>
          )}

          {/* 线型是**这一支笔**的属性（S33）：并排放「蓝·实线」和「蓝·虚线」，点哪支画哪样，
              不用再去「⋯」里切全局。 */}
          {isPen && (
            <>
              <div className="params-label">线型</div>
              <div className="params-presets" data-row="line">
                {LINE_STYLES.map((one) => (
                  <button
                    key={one.id}
                    type="button"
                    className={`preset ${lineOf(item.line) === one.id ? "is-on" : ""}`}
                    data-line={one.id}
                    aria-pressed={lineOf(item.line) === one.id}
                    onClick={() => patch({ line: one.id === "solid" ? undefined : one.id })}
                  >
                    {one.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* 批注工具与图章没有「粗细 / 透明度」：给了也只是摆着好看，画出来一点变化都没有。 */}
          {!simple && (
            <>
              <ParamSlider
                label={isShape ? "描边粗细" : "粗细"}
                value={item.width}
                min={WIDTH_MIN}
                max={WIDTH_MAX}
                step={0.1}
                unit="pt"
                presets={WIDTH_PRESETS}
                onChange={(next) => patch({ width: next })}
              />

              {!isShape && (
                <ParamSlider
                  label="透明度"
                  value={Math.round(item.opacity * 100)}
                  min={0}
                  max={100}
                  step={5}
                  unit="%"
                  presets={ALPHA_PRESETS}
                  onChange={(next) => patch({ opacity: next / 100 })}
                />
              )}
            </>
          )}
        </>
      )}

      {isShape && (
        <>
          {/* 圆角（S38）：默认方角 —— 拿白块遮盖 PDF 内容时，圆角会在四角各漏一个缺口。 */}
          {item.shape === "rect" && (
            <>
              <div className="params-label">角</div>
              <div className="params-presets" data-row="radius">
                {[
                  { r: 0, label: "方角" },
                  { r: 3, label: "3 点" },
                  { r: 8, label: "8 点" },
                  { r: 16, label: "16 点" },
                ].map((one) => (
                  <button
                    key={one.r}
                    type="button"
                    className={`preset ${(item.radius ?? 0) === one.r ? "is-on" : ""}`}
                    data-radius={one.r}
                    aria-pressed={(item.radius ?? 0) === one.r}
                    onClick={() => patch({ radius: one.r > 0 ? one.r : undefined })}
                  >
                    {one.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <ParamSlider
            label="描边透明度"
            value={Math.round(item.opacity * 100)}
            min={0}
            max={100}
            step={5}
            unit="%"
            presets={ALPHA_PRESETS}
            onChange={(next) => patch({ opacity: next / 100 })}
          />
          <div className="params-label">
            填充
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(item.fill)}
              className={`toggle ${item.fill ? "is-on" : ""}`}
              onClick={() => patch({ fill: item.fill ? null : "#eab308" })}
            >
              <span className="toggle-knob" />
            </button>
          </div>
          {item.fill && (
            <>
              <div className="params-label">填充色</div>
              {swatches(item.fill, (hex) => patch({ fill: hex }))}
              <ParamSlider
                label="填充透明度"
                value={Math.round((item.fillOpacity ?? 0.6) * 100)}
                min={0}
                max={100}
                step={5}
                unit="%"
                presets={ALPHA_PRESETS}
                onChange={(next) => patch({ fillOpacity: next / 100 })}
              />
            </>
          )}
        </>
      )}
      {/* 锁定开关（S33）：管「用完这一条以后还在不在它上面」。
          默认锁定 —— 上课绝大多数时间是连续板书，不该每写一笔就回铅笔盒点一次。
          只管笔和形状：批注工具放完一个对象本来就会回「选择」，图章本来就是连着盖。 */}
      {!simple && !isImage && (
        <>
          <div className="params-label">
            用完继续用这支
            <button
              type="button"
              role="switch"
              aria-checked={item.lock !== false}
              data-lock={item.lock === false ? "off" : "on"}
              className={`toggle ${item.lock !== false ? "is-on" : ""}`}
              onClick={() => patch({ lock: item.lock === false ? true : false })}
            >
              <span className="toggle-knob" />
            </button>
          </div>
          <div className="params-hint">
            {item.lock === false ? "画完一次就回到默认钢笔。" : "画完还是这一条，连着用不用回铅笔盒。"}
          </div>
        </>
      )}
      {simple && (
        <div className="params-hint" data-params="simple">
          {isStamp ? "点哪一条盖哪一枚，可以连着盖；颜色就是印出来的颜色。" : "点这一条，然后在页上按住拖出来；放完一个就回「选择」。"}
        </div>
      )}
      {!isEraser && !simple && !isImage && <div className="params-hint">粗细单位是 pt，写多少就是多少，屏幕和纸上一模一样。</div>}
    </div>
  );
}

// 批注的属性条：选中一个对象以后，在这里改字号、字体、颜色、透明度、填充、线宽、旋转，
// 或者把它删掉。放在单独一个文件里，是为了让 InsertBar 和这一份都不超过 300 行。
import { useRef } from "react";
import { FONT_FAMILIES, alphaOf, fontLabel } from "../objects/geometry";
import { fitTextHeight } from "../objects/text";
import {
  NOTE_COLORS,
  OBJ_COLORS,
  OPACITY_STEPS,
  TEXT_SIZES,
  calloutBox,
  type PageObject,
} from "../objects/types";
import { useDoc } from "../store/doc";
import { useObjTool } from "../store/objTool";
import {
  bakeObject,
  commitObjects,
  objectsOf,
  previewObjects,
  removeObject,
  selectObject,
  selectedObject,
  updateObject,
} from "../store/objects";
import { STAMP_DEFS } from "../objects/stamp";
import { Icon } from "./icons";
import { TextStyleRows } from "./ObjectTextStyle";
import { ParamSlider } from "./ParamSlider";
import { WIDTH_MAX, WIDTH_MIN } from "./PenEditor";
import { useFeedback } from "./feedback";

/** 形状线宽的快捷档位（保留原来的 1/2/4，另补 1.5/3/6；连续值靠滑条/数字框）。 */
const SHAPE_WIDTH_PRESETS = [1, 1.5, 2, 3, 4, 6];

/** 透明度五档，四类对象共用一条。 */
export function OpacityRow({ value, onPick }: { value: number; onPick: (v: number) => void }) {
  const now = Math.round(alphaOf({ opacity: value }) * 100);
  return (
    <div className="insert-row">
      <span className="obj-tools-label">透明度</span>
      {OPACITY_STEPS.map((step) => (
        <button
          key={step}
          type="button"
          className={`chip ${now === Math.round(step * 100) ? "is-active" : ""}`}
          onClick={() => onPick(step)}
        >
          {step >= 1 ? "不透明" : `${Math.round(step * 100)}%`}
        </button>
      ))}
    </div>
  );
}

/** 形状工具的弹出条下半截：描边色、填充、线宽、透明度。 */
export function ShapeOptions() {
  const tool = useObjTool();
  return (
    <>
      <div className="insert-row">
        {OBJ_COLORS.map((value) => (
          <button
            key={value}
            type="button"
            className={`swatch ${tool.color === value ? "is-active" : ""}`}
            style={{ background: value }}
            aria-label={`描边 ${value}`}
            onClick={() => tool.setColor(value)}
          />
        ))}
      </div>
      <div className="insert-row">
        <span className="obj-tools-label">填充</span>
        <button type="button" className={`chip ${tool.fill ? "" : "is-active"}`} onClick={() => tool.setFill(null)}>
          无
        </button>
        {OBJ_COLORS.map((value) => (
          <button
            key={value}
            type="button"
            className={`swatch ${tool.fill === value ? "is-active" : ""}`}
            style={{ background: value }}
            aria-label={`填充 ${value}`}
            onClick={() => tool.setFill(tool.fill === value ? null : value)}
          />
        ))}
      </div>
      <ParamSlider
        label="线宽"
        value={tool.width}
        min={WIDTH_MIN}
        max={WIDTH_MAX}
        step={0.1}
        unit="pt"
        presets={SHAPE_WIDTH_PRESETS}
        onChange={(next) => tool.setWidth(next)}
      />
      <OpacityRow value={tool.opacity} onPick={tool.setOpacity} />
    </>
  );
}

/**
 * 选中形状后的「线宽」行（插30）：0.1 pt 步长的滑条，范围 / 单位与钢笔条目的描边粗细同一套。
 * - 拖动中：onLive 只 previewObjects（画面实时变，撤销栈不动）；
 * - 松手：onCommit 用 commitObjects 把「改前 → 现在」记成一条命令；
 * - 档位按钮 / 数字框：onChange 直接 updateObject 一步。
 * 自己用 useDoc 精确订阅当前形状的 width —— 父级 ObjectTools 只订阅了 selected，
 * 拖动预览时 selected 引用不变，父级不一定会重渲染。
 */
function ShapeWidthRow({ page, id }: { page: number; id: string }) {
  const width = useDoc((s) => {
    const one = (s.objects[page] ?? []).find((o) => o.id === id);
    return one && one.kind === "shape" ? one.width : undefined;
  });
  const beforeRef = useRef<PageObject[] | null>(null);
  if (width === undefined) return null;
  return (
    <div className="shape-width-row" data-shape-width="1">
      <ParamSlider
        label="线宽"
        value={width}
        min={WIDTH_MIN}
        max={WIDTH_MAX}
        step={0.1}
        unit="pt"
        presets={SHAPE_WIDTH_PRESETS}
        onLive={(next) => {
          if (!beforeRef.current) beforeRef.current = objectsOf(page);
          const before = beforeRef.current;
          previewObjects(
            page,
            before.map((o) => (o.id === id ? ({ ...o, width: next } as PageObject) : o)),
          );
        }}
        onCommit={() => {
          const before = beforeRef.current;
          beforeRef.current = null;
          if (before) commitObjects(page, before, "改线宽", id);
        }}
        onChange={(next) => {
          beforeRef.current = null;
          updateObject(page, id, { width: next } as Partial<PageObject>, "改线宽");
        }}
      />
    </div>
  );
}

/** 选中一个批注以后，在这里改它的属性，或者删掉它。 */
export function ObjectTools() {
  const selected = useDoc((s) => s.selected);
  const hit = selectedObject();
  if (!selected || !hit) return null;
  const obj: PageObject = hit.obj;
  const page = hit.page;
  const patch = (value: Partial<PageObject>, label: string) => updateObject(page, obj.id, value, label);

  return (
    <div className="obj-tools" data-kind={obj.kind}>
      {/*
        右上角「收起」（插24）：以前这个属性条没有关闭按钮，只能点纸面空白才关得掉，
        批改时点一枚图章就弹出来、还得去别处点一下才收掉，很别扭。
        点 × 只关面板 —— 对象还在、撤销栈不动；「点空白关闭」那条老路也照旧能用。
      */}
      <div className="obj-tools-head">
        <button
          type="button"
          className="obj-tools-close"
          title="收起属性条（不删除这个对象）"
          aria-label="收起属性条"
          onClick={() => selectObject(page, null)}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      {obj.kind === "text" && (
        <div className="insert-row">
          <span className="obj-tools-label">字体</span>
          {FONT_FAMILIES.map((family) => (
            <button
              key={family.id}
              type="button"
              className={`chip ${fontLabel(obj.font) === family.label ? "is-active" : ""}`}
              style={{ fontFamily: family.id === "song" ? "SimSun, serif" : family.id === "kai" ? "KaiTi, serif" : "SimHei, sans-serif" }}
              onClick={() => {
                useObjTool.getState().setFont(family.id);
                patch({ font: family.id }, "改字体");
              }}
            >
              {family.label}
            </button>
          ))}
        </div>
      )}
      {obj.kind === "text" && <TextStyleRows obj={obj} patch={patch} />}
      {(obj.kind === "text" || obj.kind === "callout") && (
        <div className="insert-row">
          <span className="obj-tools-label">字号</span>
          {TEXT_SIZES.map((value) => (
            <button
              key={value}
              type="button"
              className={`chip ${Math.round(obj.size) === value ? "is-active" : ""}`}
              onClick={() => {
                useObjTool.getState().setSize(value);
                if (obj.kind === "text") patch({ size: value, h: fitTextHeight(obj.text, obj.w, value, 26) }, "改字号");
                else patch({ size: value }, "改字号");
              }}
            >
              {value}
            </button>
          ))}
        </div>
      )}
      {(obj.kind === "text" || obj.kind === "callout" || obj.kind === "shape") && (
        <div className="insert-row">
          <span className="obj-tools-label">颜色</span>
          {OBJ_COLORS.map((value) => (
            <button
              key={value}
              type="button"
              className={`swatch ${obj.kind === "shape" ? (obj.stroke === value ? "is-active" : "") : obj.color === value ? "is-active" : ""}`}
              style={{ background: value }}
              aria-label={value}
              onClick={() => {
                useObjTool.getState().setColor(value);
                patch(obj.kind === "shape" ? { stroke: value } : { color: value }, "改颜色");
              }}
            />
          ))}
        </div>
      )}
      {obj.kind === "note" && (
        <>
          <div className="insert-row">
            <span className="obj-tools-label">纸色</span>
            {NOTE_COLORS.map((value) => (
              <button
                key={value}
                type="button"
                className={`swatch ${obj.color === value ? "is-active" : ""}`}
                style={{ background: value }}
                aria-label={value}
                onClick={() => {
                  useObjTool.getState().setNoteColor(value);
                  patch({ color: value }, "换纸色");
                }}
              />
            ))}
          </div>
          <div className="insert-row">
            <button type="button" className="chip" onClick={() => patch({ collapsed: !obj.collapsed }, obj.collapsed ? "展开便签" : "折叠便签")}>
              {obj.collapsed ? "展开全文" : "折起来"}
            </button>
          </div>
        </>
      )}
      {obj.kind === "shape" && (
        <>
          <div className="insert-row">
            <span className="obj-tools-label">填充</span>
            <button type="button" className={`chip ${obj.fill ? "" : "is-active"}`} onClick={() => patch({ fill: null }, "去填充")}>
              无
            </button>
            {OBJ_COLORS.map((value) => (
              <button
                key={value}
                type="button"
                className={`swatch ${obj.fill === value ? "is-active" : ""}`}
                style={{ background: value }}
                aria-label={`填充 ${value}`}
                onClick={() => {
                  useObjTool.getState().setFill(value);
                  patch({ fill: value }, "改填充色");
                }}
              />
            ))}
          </div>
          <ShapeWidthRow key={`${page}:${obj.id}`} page={page} id={obj.id} />
          {/*
            压制（S36）：白块并进纸里 —— 盖住的题目/答案再也不会被误挪开。
            用户的动作就是「选择矩形 → 点击压制」，所以这一项放在选中后的属性条里。
            压下去之后再也选不中（也就打不开这一条了），提示里把「Ctrl+Z 还能撤」说清楚。
          */}
          <div className="insert-row">
            <button
              type="button"
              className="chip"
              data-bake="1"
              onClick={() => {
                if (bakeObject(page, obj.id)) {
                  useFeedback
                    .getState()
                    .toast("压好了：这一块并进纸里了，选不中也拖不动。按 Ctrl+Z 还能撤回来。", "done");
                }
              }}
            >
              压制进页面（固定住）
            </button>
          </div>
        </>
      )}
      {obj.kind === "image" && (
        <div className="insert-row">
          <span className="obj-tools-label">角度</span>
          {[0, 90, 180, 270].map((deg) => (
            <button
              key={deg}
              type="button"
              className={`chip ${Math.round((obj.rotation ?? 0) % 360) === deg ? "is-active" : ""}`}
              onClick={() => patch({ rotation: deg }, "转图片")}
            >
              {deg === 0 ? "正放" : `转 ${deg}`}
            </button>
          ))}
          <button type="button" className="chip" onClick={() => patch({ rotation: (((obj.rotation ?? 0) - 15) % 360 + 360) % 360 }, "左转 15 度")}>
            左旋 15
          </button>
          <button type="button" className="chip" onClick={() => patch({ rotation: ((obj.rotation ?? 0) + 15) % 360 }, "右转 15 度")}>
            右旋 15
          </button>
        </div>
      )}
      {obj.kind === "stamp" && (
        <>
          <div className="insert-row">
            <span className="obj-tools-label">图章</span>
            {STAMP_DEFS.map((one) => (
              <button
                key={one.id}
                type="button"
                className={`chip ${obj.stamp === one.id ? "is-active" : ""}`}
                data-stamp-kind={one.id}
                onClick={() => {
                  useObjTool.getState().setStamp(one.id);
                  patch({ stamp: one.id } as Partial<PageObject>, "换图章");
                }}
              >
                {one.label}
              </button>
            ))}
          </div>
          <div className="insert-row">
            <span className="obj-tools-label">颜色</span>
            {OBJ_COLORS.map((value) => (
              <button
                key={value}
                type="button"
                className={`swatch ${obj.color === value ? "is-active" : ""}`}
                style={{ background: value }}
                aria-label={value}
                onClick={() => {
                  useObjTool.getState().setStampColor(value);
                  patch({ color: value }, "改图章颜色");
                }}
              />
            ))}
          </div>
        </>
      )}
      {(obj.kind === "text" || obj.kind === "note" || obj.kind === "shape" || obj.kind === "image") && (
        <OpacityRow value={obj.opacity ?? 1} onPick={(value) => patch({ opacity: value }, "改透明度")} />
      )}
      {obj.kind === "stamp" && <OpacityRow value={obj.opacity ?? 1} onPick={(value) => patch({ opacity: value }, "改透明度")} />}
      <div className="insert-row">
        <button type="button" className="chip is-danger" onClick={() => removeObject(page, obj.id)}>
          删除这个批注
        </button>
      </div>
      <p className="insert-hint" data-obj-kind={obj.kind}>
        {obj.kind === "callout"
          ? `引线两端都能拖：文字块在这里，另一个端点在 ${Math.round(obj.a.x)}、${Math.round(obj.a.y)}。文字块高 ${Math.round(
              calloutBox(obj).h,
            )} 点。`
          : obj.kind === "note"
            ? `便签${obj.collapsed ? "现在是折起来的，点一下便签就会展开" : "点一下变窄条、再点一下展开" }；双击可以改字。`
            : obj.kind === "image"
              ? "拖动挪位置，四角的小方块改大小（保持原比例）；角度和透明度在上面调。"
              : obj.kind === "stamp"
                ? "拖动挪位置，四角的小方块改大小（保持方框比例）；图章种类、颜色在这里换，Delete 删掉。"
                : "拖动可以挪位置，四角的小方块可以改大小；双击文字框、便签可以改字。"}
      </p>
    </div>
  );
}

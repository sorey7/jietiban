// 文本框的三条样式：每行靠哪边、背景（无 / 白底 / 淡黄）、边框（无 / 细线）。
// 单独一个文件是为了 ObjectProps.tsx 不超过 300 行；画的时候屏幕、PNG、PDF 三处都认这几个字段。
import type { PageObject, TextAlign, TextObj } from "../objects/types";

const ALIGNS: { id: TextAlign; label: string }[] = [
  { id: "left", label: "靠左" },
  { id: "center", label: "居中" },
  { id: "right", label: "靠右" },
];

const BGS: { id: "none" | "white" | "cream"; label: string }[] = [
  { id: "none", label: "无底色" },
  { id: "white", label: "白底" },
  { id: "cream", label: "淡黄底" },
];

interface Props {
  obj: TextObj;
  patch: (value: Partial<PageObject>, label: string) => void;
}

export function TextStyleRows({ obj, patch }: Props) {
  const align = obj.align ?? "left";
  const bg = obj.bg ?? "none";
  const bordered = Boolean(obj.border);
  return (
    <>
      <div className="insert-row" data-text-style="align">
        <span className="obj-tools-label">对齐</span>
        {ALIGNS.map((one) => (
          <button
            key={one.id}
            type="button"
            className={`chip ${align === one.id ? "is-active" : ""}`}
            data-align={one.id}
            onClick={() => patch({ align: one.id }, "改文字对齐")}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="insert-row" data-text-style="bg">
        <span className="obj-tools-label">背景</span>
        {BGS.map((one) => (
          <button
            key={one.id}
            type="button"
            className={`chip ${bg === one.id ? "is-active" : ""}`}
            data-bg={one.id}
            onClick={() => patch({ bg: one.id === "none" ? null : one.id }, "改文字背景")}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="insert-row" data-text-style="border">
        <span className="obj-tools-label">边框</span>
        <button
          type="button"
          className={`chip ${bordered ? "" : "is-active"}`}
          data-border="none"
          onClick={() => patch({ border: null }, "去掉文字边框")}
        >
          无边框
        </button>
        <button
          type="button"
          className={`chip ${bordered ? "is-active" : ""}`}
          data-border="line"
          onClick={() => patch({ border: obj.color }, "加文字边框")}
        >
          细线
        </button>
      </div>
    </>
  );
}

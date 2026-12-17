// 「⋯ → 插入」那一小块：批注工具、图片、形状种类、图章。
// 每个按钮都真的做事——没实现的（公式）就写明还没做，不做假按钮。空白页在缩略图面板里，这里不放第二个入口。
import type { ShapeKind, StampKind } from "../objects/types";
import { useDoc, type Tool } from "../store/doc";
import { useObjTool } from "../store/objTool";
import { SHAPE_LABELS } from "../objects/geometry";
import { STAMP_DEFS } from "../objects/stamp";
import { Icon, type IconName } from "./icons";
import { insertImage } from "./insertImage";

// 「选择」搬到底部铅笔盒了（插13-入口，用户 11-30 原话「选择也没必要提到一级工具栏了，
// 这些东西都应该作为铅笔盒里的某一个工具」）。这里只留批注工具，别再往这里加回选择。
const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
  { id: "text", label: "文字框", icon: "text" },
  { id: "note", label: "便签", icon: "note" },
  { id: "callout", label: "引线", icon: "callout" },
  { id: "mark", label: "高亮", icon: "highlight" },
];

export function InsertMenu({ onDone }: { onDone: () => void }) {
  const setTool = useDoc((s) => s.setTool);
  const pageCount = useDoc((s) => s.pageCount);
  const shape = useObjTool((s) => s.shape);
  const setShape = useObjTool((s) => s.setShape);
  const stamp = useObjTool((s) => s.stamp);
  const setStamp = useObjTool((s) => s.setStamp);
  const tool = useDoc((s) => s.tool);

  const pick = (id: Tool) => {
    setTool(id);
    onDone();
  };

  return (
    <div className="menu-sub tray-sub">
      <div className="menu-sub-row">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="chip"
            disabled={pageCount === 0}
            onClick={() => pick(item.id)}
            title={item.label}
          >
            <Icon name={item.icon} size={14} /> {item.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="menu-item"
        disabled={pageCount === 0}
        onClick={() => {
          void insertImage();
          onDone();
        }}
      >
        <Icon name="image" size={14} /> 图片（PNG / JPG）
      </button>
      <div className="menu-sub-note">形状：点一种，然后在页上按住拖出来</div>
      <div className="menu-sub-row">
        {SHAPE_LABELS.map((one) => (
          <button
            key={one.id}
            type="button"
            className={`chip ${shape === one.id ? "is-active" : ""}`}
            onClick={() => {
              setShape(one.id as ShapeKind);
              setTool("shape");
              onDone();
            }}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="menu-sub-note">图章：点一种，然后在页上点一下（或拖一个框）就盖上去，可以连着盖</div>
      <div className="menu-sub-row" data-menu="stamp">
        {STAMP_DEFS.map((one) => (
          <button
            key={one.id}
            type="button"
            className={`chip ${tool === "stamp" && stamp === one.id ? "is-active" : ""}`}
            disabled={pageCount === 0}
            data-stamp={one.id}
            onClick={() => {
              setStamp(one.id as StampKind);
              setTool("stamp");
              onDone();
            }}
          >
            {one.label}
          </button>
        ))}
      </div>
      <div className="menu-sub-note">
        公式还没做。空白页到上面缩略图面板（▦）底下那个「插入空白页」按钮里插 —— 只留那一个入口。
      </div>
    </div>
  );
}

// 铅笔盒条目上那个小图形：笔是一条带色的线，形状就画个小形状，工具用现成的图标。
// 图标只用描边和条目自己的颜色，屏幕上不出现任何文字。
import type { ShapeKind } from "../objects/types";
import { stampLabel } from "../objects/stamp";
import { lineOf } from "../ink/linestyle";
import type { StrokeLineStyle } from "../ink/types";
import type { PenItem } from "../store/pens";
import { useSettings } from "../store/settings";
import { Icon, iconPaths, type IconName } from "./icons";

/** 插23：预览描边的衬底两色（深笔配浅边、浅笔配深边）。 */
const OUTLINE_DARK = "#0b0f17";
const OUTLINE_LIGHT = "#e5e7eb";

/** 笔色亮度（0–1，Rec.709 权重）；认不出颜色时按「深」处理，给浅边。 */
function luminance(hex: string): number {
  const h = String(hex || "").trim().replace(/^#/, "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = full.length >= 6 ? parseInt(full.slice(0, 6), 16) : NaN;
  if (!Number.isFinite(n)) return 0;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 衬底色：亮度 > 0.6 用深色，否则用浅色。 */
function backingOf(color: string): string {
  return luminance(color) > 0.6 ? OUTLINE_DARK : OUTLINE_LIGHT;
}

// 笔 / 荧光笔那根预览曲线（四个档位共用同一条路径，只叠不同粗细的衬底）。
const PEN_PATH = "M4 20 C 10 19, 13 9, 24 8";

// 插28：钢笔条目底部那条「线型小样」（方案 A）。固定在曲线下方的空区 y=24.5、
// x=5→23，颜色跟条目、透明度跟曲线、衬底跟第 52 项描边走。
type MarkShape =
  | { tag: "line"; x1: number; y1: number; x2: number; y2: number; sw: number; dash?: string; cap?: "round" | "butt" }
  | { tag: "path"; d: string; sw: number; cap?: "round" | "butt" };

function markShapes(line: StrokeLineStyle): MarkShape[] {
  if (line === "wavy") {
    return [{ tag: "path", d: "M6 24.5 q2 -2.2 4 0 t4 0 t4 0 t4 0", sw: 2.0 }];
  }
  if (line === "strike") {
    return [
      { tag: "line", x1: 5, y1: 24.5, x2: 23, y2: 24.5, sw: 1.1 },
      { tag: "line", x1: 11.5, y1: 21, x2: 16.5, y2: 27, sw: 1.6 },
    ];
  }
  return [
    {
      tag: "line",
      x1: 5,
      y1: 24.5,
      x2: 23,
      y2: 24.5,
      sw: 2.1,
      // 虚线用平头端：粗 2.1 的圆端头会往 2.4 的空白里各伸 1.05，断口只剩 0.3 单位（≈0.3px）看不出虚。
      ...(line === "dashed" ? { dash: "4 2.4", cap: "butt" as const } : {}),
    },
  ];
}

type Paint = { stroke: string; sw: number; fill?: string | null };

function ShapeGlyph({ item, paint }: { item: PenItem; paint?: Paint }) {
  const shape = (item.shape ?? "rect") as ShapeKind;
  const stroke = paint ? paint.stroke : item.color;
  const fill = paint ? (paint.fill ?? "none") : (item.fill ?? "none");
  const sw = paint ? paint.sw : Math.min(2.4, Math.max(1, item.width));
  const fillOpacity = fill === "none" ? 1 : item.fillOpacity ?? 0.6;
  const common = { stroke, strokeWidth: sw, fill, strokeLinejoin: "round" as const };
  switch (shape) {
    case "ellipse":
      return <ellipse cx="14" cy="14" rx="10" ry="7" {...common} fillOpacity={fillOpacity} />;
    case "line":
      return <line x1="4" y1="21" x2="24" y2="7" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />;
    case "arrow":
      return (
        <>
          <line x1="4" y1="21" x2="21" y2="8" stroke={stroke} strokeWidth={sw} strokeLinecap="round" />
          <path d="M21 8l-1 6M21 8l-6 1" stroke={stroke} strokeWidth={sw} fill="none" strokeLinecap="round" />
        </>
      );
    case "polyline":
      return <polyline points="4,20 10,8 16,18 24,6" {...common} fill="none" />;
    case "polygon":
      return <polygon points="6,21 14,5 24,14 13,23" {...common} fillOpacity={fillOpacity} />;
    case "cloud":
      return <path d="M6 17a3 3 0 0 1 1-5 4 4 0 0 1 7-2 4 4 0 0 1 6 3 3 3 0 0 1-1 4z" {...common} fillOpacity={fillOpacity} />;
    default:
      return <rect x="5" y="8" width="18" height="13" rx="2" {...common} fillOpacity={fillOpacity} />;
  }
}

/** 笔 / 荧光笔的预览：按设置第 52 项叠 1–3 层（衬底 → 本色）。 */
function PenGlyph({ item, mode }: { item: PenItem; mode: string }) {
  const thick = item.tool === "highlighter" ? Math.min(11, Math.max(6, item.width)) : Math.min(5, Math.max(1.1, item.width * 0.8));
  const opacity = item.tool === "highlighter" ? 0.45 : item.opacity < 1 ? Math.max(0.25, item.opacity) : 1;
  const back = backingOf(item.color);
  // 衬底一律用整条路径同宽的描边，只是比本色粗一圈 ⇒ 露出来的那一圈就是边。
  const edge = (width: number, stroke: string, filter?: string) => (
    <path
      d={PEN_PATH}
      stroke={stroke}
      strokeWidth={width}
      strokeLinecap="round"
      fill="none"
      filter={filter}
    />
  );
  const main = (
    <path d={PEN_PATH} stroke={item.color} strokeWidth={thick} strokeLinecap="round" fill="none" opacity={opacity} />
  );
  // 插28：只给钢笔条目画线型小样；荧光笔没有 line 字段，一个节点都不多加。
  const line = item.tool === "pen" ? lineOf(item.line) : null;
  const shapes = line ? markShapes(line) : [];
  const markEls = (stroke: string, extra: number, asMark: boolean, filter?: string) =>
    shapes.map((m, i) => {
      const common = {
        key: `lm-${i}`,
        stroke,
        strokeWidth: m.sw + extra,
        strokeLinecap: m.cap ?? ("round" as const),
        fill: "none",
        ...(m.tag === "line" && m.dash ? { strokeDasharray: m.dash } : {}),
        ...(filter ? { filter } : {}),
        ...(asMark
          ? { opacity, "data-linemark": "1", "data-line": line ?? "solid" }
          : {}),
      };
      return m.tag === "line" ? (
        <line x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} {...common} />
      ) : (
        <path d={m.d} {...common} />
      );
    });
  if (mode === "auto") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        {edge(thick + 2.4, back)}
        {main}
        {markEls(back, 2.4, false)}
        {markEls(item.color, 0, true)}
      </svg>
    );
  }
  if (mode === "glow") {
    // 同一个条目每次都渲染，filter 的 id 必须跟着条目走，不然多条会互相引用到同一个滤镜。
    const fid = `jtb-glow-${item.id}`;
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <defs>
          <filter id={fid} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
          {/* 标记是横线，bbox 高为 0；objectBoundingBox 滤镜区域会是 0×0 ⇒ 外发光画不出来，得按用户坐标定框。 */}
          <filter id={`${fid}-m`} filterUnits="userSpaceOnUse" x="0" y="16" width="28" height="12">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>
        {edge(thick + 2.8, back, `url(#${fid})`)}
        {main}
        {markEls(back, 2.8, false, `url(#${fid}-m)`)}
        {markEls(item.color, 0, true)}
      </svg>
    );
  }
  if (mode === "pill") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="7" fill="#f1f5f9" />
        {main}
        {markEls(item.color, 0, true)}
      </svg>
    );
  }
  if (mode === "sandwich") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        {edge(thick + 3.2, OUTLINE_DARK)}
        {edge(thick + 1.6, OUTLINE_LIGHT)}
        {main}
        {markEls(OUTLINE_DARK, 3.2, false)}
        {markEls(OUTLINE_LIGHT, 1.6, false)}
        {markEls(item.color, 0, true)}
      </svg>
    );
  }
  // none：与改前逐元素相同（一条本色 path）。
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      {main}
      {markEls(item.color, 0, true)}
    </svg>
  );
}

/** 插26：形状条目的描边档（第 52 项现在管全部条目）。none 档走原来那一份，逐像素回退。 */
function ShapeLayers({ item, mode }: { item: PenItem; mode: string }) {
  const sw = Math.min(2.4, Math.max(1, item.width));
  const main = <ShapeGlyph item={item} />;
  if (mode === "pill") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="7" fill="#f1f5f9" />
        {main}
      </svg>
    );
  }
  const back = backingOf(item.color);
  if (mode === "glow") {
    const fid = `jtb-glow-${item.id}`;
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <defs>
          <filter id={fid} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>
        <g filter={`url(#${fid})`}>
          <ShapeGlyph item={item} paint={{ stroke: back, sw: sw + 2.8, fill: "none" }} />
        </g>
        {main}
      </svg>
    );
  }
  if (mode === "sandwich") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <ShapeGlyph item={item} paint={{ stroke: OUTLINE_DARK, sw: sw + 3.2, fill: "none" }} />
        <ShapeGlyph item={item} paint={{ stroke: OUTLINE_LIGHT, sw: sw + 1.6, fill: "none" }} />
        {main}
      </svg>
    );
  }
  // auto（默认）：衬底只描边、不填色，不盖形状自己的填充。
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      <ShapeGlyph item={item} paint={{ stroke: back, sw: sw + 2.4, fill: "none" }} />
      {main}
    </svg>
  );
}

/** 插26：图章条目的描边档。 */
function StampLayers({ item, mode }: { item: PenItem; mode: string }) {
  const label = stampLabel(item.stamp ?? "check");
  const size = label.length >= 3 ? 8.5 : label.length === 2 ? 11 : 16;
  const long = label.length >= 3;
  const base = {
    x: 14,
    y: 14.5,
    textAnchor: "middle" as const,
    dominantBaseline: "middle" as const,
    fontSize: size,
    fontWeight: 700,
  };
  const main = (
    <text {...base} fill={item.color}>
      {label}
    </text>
  );
  if (mode === "pill") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="7" fill="#f1f5f9" />
        {main}
      </svg>
    );
  }
  const back = backingOf(item.color);
  const edge = (fill: string, strokeWidth: number, key?: string) => (
    <text {...base} key={key} fill={fill} stroke={fill} strokeWidth={strokeWidth} strokeLinejoin="round" style={{ paintOrder: "stroke" }}>
      {label}
    </text>
  );
  if (mode === "glow") {
    const fid = `jtb-glow-${item.id}`;
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <defs>
          <filter id={fid} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>
        <g filter={`url(#${fid})`}>{edge(back, long ? 2 : 2.6, "g")}</g>
        {main}
      </svg>
    );
  }
  if (mode === "sandwich") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        {edge(OUTLINE_DARK, long ? 2.4 : 3, "d")}
        {edge(OUTLINE_LIGHT, long ? 1.2 : 1.6, "l")}
        {main}
      </svg>
    );
  }
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      {edge(back, long ? 1.6 : 2.2, "b")}
      {main}
    </svg>
  );
}

/** 插26：图标类工具（橡皮/文字/便签/…）的描边档。none 档仍是原来那个 <Icon>，一个字节不改。 */
function IconLayers({ icon, item, mode }: { icon: IconName; item: PenItem; mode: string }) {
  const isLight = document.documentElement.getAttribute("data-theme") === "light";
  const ink = isLight ? "#182033" : "#e9edf7";
  const back = backingOf(ink);
  // 28 视框里把 24 视框的图标摆到原来的位置和大小（20px/24 的图标比 28 视框里的 26px 小一点）。
  const at = { transform: "translate(4 4) scale(0.83333)" };
  const layer = (stroke: string, strokeWidth: number, filter?: string) => (
    <g {...at} stroke={stroke} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" filter={filter}>
      {iconPaths(icon)}
    </g>
  );
  if (mode === "pill") {
    // 浅色胶囊底永远是 #f1f5f9：图标主层必须用暗墨，否则浅墨贴浅底看不见（图标色是界面 chrome，不是用户选的）。
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="7" fill="#f1f5f9" />
        {layer(OUTLINE_DARK, 1.7)}
      </svg>
    );
  }
  if (mode === "glow") {
    const fid = `jtb-glow-${item.id}`;
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        <defs>
          <filter id={fid} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.4" />
          </filter>
        </defs>
        {layer(back, 1.7 + 2.8, `url(#${fid})`)}
        {layer(ink, 1.7)}
      </svg>
    );
  }
  if (mode === "sandwich") {
    return (
      <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
        {layer(OUTLINE_DARK, 1.7 + 3.2)}
        {layer(OUTLINE_LIGHT, 1.7 + 1.6)}
        {layer(ink, 1.7)}
      </svg>
    );
  }
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      {layer(back, 1.7 + 2.4)}
      {layer(ink, 1.7)}
    </svg>
  );
}

export function ItemGlyph({ item }: { item: PenItem }) {
  // 插26：描边档位（设置第 52 项）现在管铅笔盒**全部条目**（笔/荧光笔/形状/图章/图标工具）。
  const outline = useSettings((s) => s.values.trayGlyphOutline);
  const mode = typeof outline === "string" ? outline : "auto";
  if (item.tool === "pen" || item.tool === "highlighter") {
    return <PenGlyph item={item} mode={mode} />;
  }
  if (item.tool === "shape") {
    if (mode === "none") {
      return (
        <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
          <ShapeGlyph item={item} />
        </svg>
      );
    }
    return <ShapeLayers item={item} mode={mode} />;
  }
  // 图章条目（S39a）：直接画那一枚的字（√ × ★ 优 良 日期 签名位），一眼认得出盖什么。
  if (item.tool === "stamp") {
    if (mode === "none") {
      const label = stampLabel(item.stamp ?? "check");
      const size = label.length >= 3 ? 8.5 : label.length === 2 ? 11 : 16;
      return (
        <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
          <text x="14" y="14.5" textAnchor="middle" dominantBaseline="middle" fontSize={size} fontWeight={700} fill={item.color}>
            {label}
          </text>
        </svg>
      );
    }
    return <StampLayers item={item} mode={mode} />;
  }
  const icon: IconName =
    item.tool === "eraser"
      ? "eraser"
      : item.tool === "text"
          ? "text"
          : item.tool === "note"
            ? "note"
            : item.tool === "callout"
              ? "callout"
              : item.tool === "mark"
                ? "highlight"
                : item.tool === "image"
                  ? "image"
                  : item.tool === "select"
                    ? "select"
                    : item.tool === "lasso"
                      ? "lasso"
                      : "pen";
  if (mode === "none") return <Icon name={icon} size={20} />;
  return <IconLayers icon={icon} item={item} mode={mode} />;
}

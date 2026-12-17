// 选中框、八个缩放手柄；输入框在同目录的 ObjectTextEditor.tsx。
// 这一层只在「选择」工具下接收鼠标，其它工具下它只是看得见、不挡事件。
import { useEffect, useRef, useState } from "react";
import { boundsOf, type PageObject, type Point, type Rect, type ShapeKind } from "../objects/types";
import { strokeAt } from "../ink/hit";
import { paintDraft } from "./draftPaint";
import { useDoc } from "../store/doc";
import { commitObjects, hitObject, objectsOf, previewObjects, selectObject, updateObject } from "../store/objects";
import { useObjTool } from "../store/objTool";
import { useUi } from "../store/ui";
import { ObjectTextEditor } from "./ObjectTextEditor";
import { movedObject as moved, type HandleName } from "./objectMove";

const CORNERS: { name: HandleName; fx: number; fy: number }[] = [
  { name: "nw", fx: 0, fy: 0 },
  { name: "ne", fx: 1, fy: 0 },
  { name: "sw", fx: 0, fy: 1 },
  { name: "se", fx: 1, fy: 1 },
];

interface Props {
  pageIndex: number;
  scale: number;
  /** 正在拖出来、还没定下来的框；画多边形时这里装的是光标位置（w、h 为 0）。 */
  draft: Rect | null;
  /** 正在画的曲线轨迹 / 多边形的顶点 / 线段的两个端点（页面坐标）。 */
  draftPath?: Point[] | null;
}

export function ObjectLayer({ pageIndex, scale, draft, draftPath }: Props) {
  const tool = useDoc((s) => s.tool);
  const selected = useDoc((s) => s.selected);
  const objects = useDoc((s) => s.objects[pageIndex]);
  const editingId = useUi((s) => s.editingId);
  const setEditing = useUi((s) => s.setEditing);
  const shape = useObjTool((s) => s.shape);
  const color = useObjTool((s) => s.color);
  const fill = useObjTool((s) => s.fill);
  const width = useObjTool((s) => s.width);
  const opacity = useObjTool((s) => s.opacity);
  const fillOpacity = useObjTool((s) => s.fillOpacity);
  const obj = (objects ?? []).find((o) => selected?.page === pageIndex && o.id === selected.id) ?? null;
  const interactive = tool === "select";
  const liveRef = useRef<HTMLCanvasElement | null>(null);
  /**
   * 「还没选中」时按下去的那一下要直接把拖动接下来。
   * 选中框是 React 提交后才出现的，等它出来时笔已经在屏上按着了，那一次移动就全丢了——
   * 表现就是「选中框出来了，但笔尖拖不动」（用户在 Surface 上就是这个体感）。
   */
  const grabRef = useRef<{
    id: string;
    before: PageObject[];
    origin: PageObject;
    start: Point;
    moved: boolean;
  } | null>(null);

  /** 屏幕坐标 → 页面坐标（和选中框、落笔用同一套换算）。 */
  const layerXY = (e: React.PointerEvent<HTMLDivElement>) => {
    const shell = (e.currentTarget as HTMLElement).closest(".page-shell") as HTMLElement | null;
    if (!shell) return null;
    const rect = shell.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  // 换工具时把输入框收掉（先失焦，让它把字存进撤销栈）。
  useEffect(() => {
    if (!editingId || tool === "select") return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active.classList.contains("obj-editor")) active.blur();
    setEditing(null);
  }, [tool, editingId, setEditing]);

  // 拖拽途中把「真形状」画在一张透明画布上：用的是和松手后同一套绘制函数，
  // 所以描边、填充、填充透明度在拖动这一帧就是最终的样子，不再是一个虚线框。
  useEffect(() => {
    const canvas = liveRef.current;
    if (!canvas) return;
    paintDraft({
      canvas,
      scale,
      tool,
      shape: shape as ShapeKind,
      draft,
      draftPath: draftPath ?? null,
      look: { color, fill, width, opacity, fillOpacity },
    });
  }, [tool, shape, draft, draftPath, scale, color, fill, width, opacity, fillOpacity]);

  return (
    <div
      className={`obj-layer ${interactive ? "is-interactive" : ""}`}
      onPointerDown={(e) => {
        if (!interactive || e.target !== e.currentTarget) return;
        // 只认左键（插4）：右键按住拖是平移页面。这里要是不拦，右键按在批注上就会
        // 建 grabRef、随后跟着鼠标把批注拖走 —— 右键本来不该移动任何东西。
        // 单击右键的「选中 + 冒小菜单」照旧，走下面的 onContextMenu，一行没动。
        if (e.button !== 0) return;
        const at = layerXY(e);
        if (!at) return;
        const hit = hitObject(pageIndex, at.x, at.y);
        selectObject(pageIndex, hit ? hit.id : null);
        if (hit) {
          // 选了批注就把笔迹的选中收掉：两块属性条不能同时压在左下角。
          useUi.getState().selectInk(null, null);
          // 选中框这一帧还没有：先把指针收到这一层，后面的移动照着「整体平移」算，
          // 松手时再一次性记成一条「移动批注」。不这么做就是「按下去拖，什么都不动」。
          try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          } catch {
            // 拿不到捕获也能拖，只是拖出这一层会断。
          }
          grabRef.current = {
            id: hit.id,
            before: objectsOf(pageIndex),
            origin: hit,
            start: at,
            moved: false,
          };
          return;
        }
        // 没点到批注：看看是不是点在某一笔上（S29 的入口——选中笔迹才能改线型/改颜色）。
        // 这一层只在「选择」工具下才接事件，所以这里不需要再判工具。
        const stroke = strokeAt(useDoc.getState().ink[pageIndex] ?? [], at.x, at.y);
        useUi.getState().selectInk(pageIndex, stroke ? stroke.id : null);
      }}
      onPointerMove={(e) => {
        const grab = grabRef.current;
        if (!grab) return;
        const at = layerXY(e);
        if (!at) return;
        if (Math.hypot(at.x - grab.start.x, at.y - grab.start.y) > 0.6) grab.moved = true;
        const next = moved(grab.origin, "move", at.x, at.y, grab.start);
        previewObjects(pageIndex, objectsOf(pageIndex).map((o) => (o.id === grab.id ? next : o)));
      }}
      onPointerUp={(e) => {
        const grab = grabRef.current;
        grabRef.current = null;
        if (!grab) return;
        try {
          const el = e.currentTarget as HTMLElement;
          if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
        } catch {
          // 忽略
        }
        // 按住没动就松手：只是选中，别记一条空命令。
        if (grab.moved) commitObjects(pageIndex, grab.before, "移动批注");
      }}
      onPointerCancel={() => {
        const grab = grabRef.current;
        grabRef.current = null;
        if (!grab) return;
        if (grab.moved) commitObjects(pageIndex, grab.before, "移动批注");
      }}
      onContextMenu={(e) => {
        // 右键：这一下点在谁身上就选谁，然后在鼠标那儿冒小菜单（存进收藏夹、复制、批量粘贴）。
        if (!interactive) return;
        const shell = (e.currentTarget as HTMLElement).closest(".page-shell") as HTMLElement | null;
        if (!shell) return;
        const rect = shell.getBoundingClientRect();
        const hit = hitObject(pageIndex, (e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale);
        if (!hit) return;
        e.preventDefault();
        e.stopPropagation();
        selectObject(pageIndex, hit.id);
        useUi.getState().openObjMenu({ x: e.clientX, y: e.clientY, target: { page: pageIndex, kind: "object", id: hit.id } });
      }}
    >
      {!interactive && (
        <canvas
          ref={liveRef}
          className="obj-live"
          aria-hidden="true"
          style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", pointerEvents: "none" }}
        />
      )}
      {obj && <Frame pageIndex={pageIndex} obj={obj} scale={scale} interactive={interactive} />}
      {obj && editingId === obj.id && (obj.kind === "text" || obj.kind === "note" || obj.kind === "callout") && (
        <ObjectTextEditor pageIndex={pageIndex} obj={obj} scale={scale} onDone={() => setEditing(null)} />
      )}
    </div>
  );
}

function Frame({
  pageIndex,
  obj,
  scale,
  interactive,
}: {
  pageIndex: number;
  obj: PageObject;
  scale: number;
  interactive: boolean;
}) {
  const box = boundsOf(obj);
  const [drag, setDrag] = useState<{
    handle: HandleName | "move";
    before: PageObject[];
    /** 按下那一刻的对象快照：整体移动必须按「按下时的位置 + 光标位移」算，不能拿光标的绝对坐标当左上角。 */
    origin: PageObject;
    /** 按下时光标在页面上的位置（点）。 */
    start: { x: number; y: number };
    /** 按住没动就松手 = 单击（便签用它折叠/展开）。 */
    moved: boolean;
  } | null>(null);

  const pageXY = (e: React.PointerEvent<HTMLDivElement>) => {
    const shell = (e.currentTarget as HTMLElement).closest(".page-shell") as HTMLElement | null;
    if (!shell) return null;
    const rect = shell.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
  };

  const startDrag = (handle: HandleName | "move") => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const at = pageXY(e);
    setDrag({ handle, before: objectsOf(pageIndex), origin: obj, start: at ?? { x: 0, y: 0 }, moved: false });
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const at = pageXY(e);
    if (!at) return;
    const shift = Math.hypot(at.x - drag.start.x, at.y - drag.start.y);
    // 只按「按下时的快照 + 位移」算，前后帧不会互相累加。
    const next = moved(drag.origin, drag.handle, at.x, at.y, drag.start);
    previewObjects(pageIndex, objectsOf(pageIndex).map((o) => (o.id === obj.id ? next : o)));
    if (shift > 0.6 && !drag.moved) setDrag({ ...drag, moved: true });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
    if (!drag.moved) {
      // 按住没动就松手：便签折起来／展开，其它对象只是保持选中。
      if (obj.kind === "note") {
        updateObject(pageIndex, obj.id, { collapsed: !obj.collapsed }, obj.collapsed ? "展开便签" : "折叠便签");
      }
      setDrag(null);
      return;
    }
    commitObjects(pageIndex, drag.before, drag.handle === "move" ? "移动批注" : "调整批注大小");
    setDrag(null);
  };

  return (
    <div
      className="obj-frame"
      data-kind={obj.kind}
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: Math.max(4, box.w * scale),
        height: Math.max(4, box.h * scale),
      }}
      onPointerDown={startDrag("move")}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onContextMenu={(e) => {
        // 右键：先选中这一条，再在鼠标那儿冒出小菜单（存进收藏夹、复制、批量粘贴）。
        e.preventDefault();
        e.stopPropagation();
        useDoc.setState({ selected: { page: pageIndex, id: obj.id } });
        useUi.getState().openObjMenu({ x: e.clientX, y: e.clientY, target: { page: pageIndex, kind: "object", id: obj.id } });
      }}
      onDoubleClick={() => {
        if (obj.kind === "text" || obj.kind === "note" || obj.kind === "callout") useUi.getState().setEditing(obj.id);
      }}
    >
      {obj.kind === "callout" && (
        <>
          <span
            className="obj-handle is-round"
            data-h="a"
            style={{ left: obj.a.x * scale - box.x * scale - 6, top: obj.a.y * scale - box.y * scale - 6 }}
            onPointerDown={startDrag("a")}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
          <span
            className="obj-handle is-round"
            data-h="b"
            style={{ left: obj.b.x * scale - box.x * scale - 6, top: obj.b.y * scale - box.y * scale - 6 }}
            onPointerDown={startDrag("b")}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        </>
      )}
      {obj.kind === "shape" && (obj.shape === "line" || obj.shape === "arrow") && (
        <>
          {(["nw", "se"] as HandleName[]).map((name) => {
            const fx = name === "nw" ? 0 : 1;
            const fy = name === "nw" ? 0 : 1;
            return (
              <span
                key={name}
                className="obj-handle is-round"
                data-h={name}
                title="拖这条线的两端：改角度和长度（按住 Shift 吸 15 度）"
                style={{ left: `calc(${fx * 100}% - 6px)`, top: `calc(${fy * 100}% - 6px)` }}
                onPointerDown={startDrag(name)}
                onPointerMove={onMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              />
            );
          })}
        </>
      )}
      {obj.kind === "shape" &&
        (obj.shape === "polyline" || obj.shape === "polygon") &&
        // 闭合折线的末尾存的是首点的副本（closed:true），这一个锚点不画，免得两个点叠在一起。
        (obj.shape === "polyline" && obj.closed && (obj.points ?? []).length > 2
          ? (obj.points ?? []).slice(0, -1)
          : (obj.points ?? [])
        ).map((p, i) => (
          <span
            key={`p${i}`}
            className="obj-handle is-round is-anchor"
            data-h={`p${i}`}
            title="拖这个锚点微调形状"
            style={{
              left: (obj.x + p.x * obj.w) * scale - box.x * scale - 5,
              top: (obj.y + p.y * obj.h) * scale - box.y * scale - 5,
            }}
            onPointerDown={startDrag(`p${i}`)}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        ))}
      {obj.kind !== "mark" &&
        obj.kind !== "callout" &&
        !(obj.kind === "shape" && (obj.shape === "line" || obj.shape === "arrow" || obj.shape === "polyline" || obj.shape === "polygon")) &&
        CORNERS.map((corner) => (
          <span
            key={corner.name}
            className="obj-handle"
            data-h={corner.name}
            style={{ left: `calc(${corner.fx * 100}% - 5px)`, top: `calc(${corner.fy * 100}% - 5px)` }}
            onPointerDown={startDrag(corner.name)}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        ))}
    </div>
  );
}


// 搜索命中的高亮：盖在笔迹层上面的一层方块，点不到，只是给眼睛看的。
// 位置用页面坐标乘当前倍率算，和画笔画布用的是同一个 scale，缩放以后不会跑偏。
//
// 存的框是「没转过」的方向（pdf/search.ts 取框时 rotation: 0），画的时候按当前角度转一次 ——
// 页面转了 90°/180°/270°，字跟着底图转，黄框也必须跟着转，否则框还停在转之前的位置（2026-11-30 夜1）。
import { rawSizeFromDisplayed, rotateDisplayRect } from "../ink/coords";
import { useDoc } from "../store/doc";
import { useSearch } from "../store/search";

interface Props {
  pageIndex: number;
  scale: number;
}

export function SearchMarks({ pageIndex, scale }: Props) {
  const hits = useSearch((s) => s.byPage[pageIndex + 1]);
  const active = useSearch((s) => s.active);
  const rotation = useDoc((s) => s.rotOfKey(pageIndex));
  const width = useDoc((s) => s.sizeOfKey(pageIndex)?.width ?? 0);
  const height = useDoc((s) => s.sizeOfKey(pageIndex)?.height ?? 0);
  if (!hits || hits.length === 0) return null;
  // 文档里存的是「转过以后的显示尺寸」，换算回未旋转的页面宽高，才能按 displayToPdf 那套公式转。
  const raw = rotation === 0 ? null : rawSizeFromDisplayed(width, height, rotation);
  const place = (rect: { x: number; y: number; w: number; h: number }) =>
    raw ? rotateDisplayRect(rect, 0, rotation, raw.width, raw.height) : rect;
  return (
    <div className="layer layer-marks" aria-hidden="true">
      {hits.map((hit) =>
        hit.rects.map((rect, i) => {
          const box = place(rect);
          return (
            <span
              key={`${hit.id}-${i}`}
              className={hit.id === active ? "mark is-active" : "mark"}
              style={{
                left: box.x * scale,
                top: box.y * scale,
                width: Math.max(2, box.w * scale),
                height: Math.max(2, box.h * scale),
              }}
            />
          );
        }),
      )}
    </div>
  );
}

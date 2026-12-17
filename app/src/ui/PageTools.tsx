// 缩略图格子上的小按钮：顺时针转 90°。
// 「复制这一页」S35 之后搬到了纸面右键菜单里（ui/PageMenu.tsx），这里不再重复一个入口。
// 单独一个文件是因为 ThumbPanel.tsx 已经顶到 300 行上限了。
import { useDoc } from "../store/doc";

interface Props {
  /** 屏幕上的第几张（0 开始）。 */
  display: number;
}

export function PageTools({ display }: Props) {
  return (
    <span className="thumb-tools">
      <button
        type="button"
        className="thumb-tool"
        data-tool="rotate"
        title={`把第 ${display + 1} 页顺时针转 90°`}
        aria-label={`把第 ${display + 1} 页顺时针转 90°`}
        onClick={(event) => {
          event.stopPropagation();
          useDoc.getState().rotatePageAt(display);
        }}
      >
        转 90°
      </button>
    </span>
  );
}

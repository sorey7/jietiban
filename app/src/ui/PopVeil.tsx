// 插34：浮层（右上角 ⋯ 菜单 / 笔参数面板）开着时垫在整屏上的透明遮罩。
// 作用只有一个：把「点外面」这一下吃掉 —— 只关浮层，不让它穿透到纸上落误笔、也不切工具。
// 层级 69（见 styles/doctools.css）：压住页面 / 目录面板（60），又压在操作栏 70、铅笔盒 70、
// 自绘标题栏 90、模态 200 之下 —— 所以操作栏的 `⋯`、菜单项、铅笔盒里的笔照常可点。
import { createPortal } from "react-dom";

export function PopVeil({ onDismiss }: { onDismiss: () => void }) {
  return createPortal(
    <div
      className="pop-veil"
      data-pop-veil="1"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }}
    />,
    document.body,
  );
}

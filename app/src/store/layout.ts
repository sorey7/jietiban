// 排布收口（S39c）：铅笔盒和操作栏都能在设置里各挑一条边，两项都写进 settings.json。
// 但两条竖边是会撞的 —— 铅笔盒靠左是 50px 宽、fixed、贴满整高；操作栏靠左是 36px 竖条。
// 两项都选「左边」时它们叠在一起，按钮互相压住，点哪个全靠运气。
//
// 这里只做一件事：**操作栏让开铅笔盒所在的竖边**（用户选的那一侧仍原样记在设置里，
// 界面只是往对面躲一格，设置不会被偷偷改写）。纯函数，不碰 store，验收能直接读。
export type OpsSide = "top" | "left" | "right";
export type TraySide = "bottom" | "top" | "left" | "right";

export const OPS_SIDES: OpsSide[] = ["top", "left", "right"];

export function isOpsSide(v: unknown): v is OpsSide {
  return v === "top" || v === "left" || v === "right";
}

export function isTraySide(v: unknown): v is TraySide {
  return v === "bottom" || v === "top" || v === "left" || v === "right";
}

/** 铅笔盒现在是不是占着一条竖边（只有左右会跟操作栏撞；上/下是横条，不进同一个位置）。 */
export function trayOccupiesSide(traySide: TraySide): "left" | "right" | null {
  return traySide === "left" || traySide === "right" ? traySide : null;
}

/**
 * 操作栏最终贴哪条边。
 * - 铅笔盒收起来了 / 没显示：完全听设置的；
 * - 铅笔盒在上下：完全听设置的；
 * - 两边都点同一条竖边：操作栏让到对面（左边的铅笔盒 → 操作栏去右边）。
 */
export function resolveOpsSide(traySide: unknown, trayVisible: boolean, wanted: unknown): OpsSide {
  const want: OpsSide = isOpsSide(wanted) ? wanted : "top";
  if (!trayVisible) return want;
  const tray = trayOccupiesSide(isTraySide(traySide) ? traySide : "bottom");
  if (!tray || want !== tray) return want;
  return tray === "left" ? "right" : "left";
}

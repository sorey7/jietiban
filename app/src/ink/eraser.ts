// 两档橡皮：整笔擦除、擦除局部。都只改数据，撤销由命令栈负责。
import { distance, makeId, pointToStroke } from "./geometry";
import type { InkPoint, Stroke } from "./types";

export interface EraseResult {
  changed: boolean;
  strokes: Stroke[];
}

/**
 * 橡皮半径的兜底值（点）。设置里没存过这一项时用它，和 settingsSchema 里「橡皮半径」的
 * def 是同一个数 —— 两处必须一起改（S24）。
 */
export const ERASER_RADIUS_DEFAULT = 10;

/** 整笔擦除：碰到就整条线消失。 */
export function eraseWhole(
  strokes: Stroke[],
  x: number,
  y: number,
  radius: number,
): EraseResult {
  const kept: Stroke[] = [];
  let changed = false;
  for (const s of strokes) {
    const hit = pointToStroke(x, y, s) <= radius + s.width / 2;
    if (hit) changed = true;
    else kept.push(s);
  }
  return { changed, strokes: kept };
}

/** 擦除局部：像用橡皮蹭掉一小块，被蹭到的点断开，剩下两半留在原处。 */
export function erasePartial(
  strokes: Stroke[],
  x: number,
  y: number,
  radius: number,
): EraseResult {
  const out: Stroke[] = [];
  let changed = false;
  for (const s of strokes) {
    const hitLimit = radius + s.width / 2;
    if (pointToStroke(x, y, s) > hitLimit) {
      out.push(s);
      continue;
    }
    changed = true;
    const runs: InkPoint[][] = [];
    let run: InkPoint[] = [];
    for (const p of s.points) {
      if (distance(p.x, p.y, x, y) <= hitLimit) {
        if (run.length >= 2) runs.push(run);
        run = [];
      } else {
        run.push(p);
      }
    }
    if (run.length >= 2) runs.push(run);
    runs.forEach((points, index) => {
      out.push({
        ...s,
        id: index === 0 ? s.id : makeId(),
        points: points.map((p) => ({ ...p })),
      });
    });
  }
  return { changed, strokes: out };
}

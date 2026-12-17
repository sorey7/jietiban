// 复制页 = 虚拟页（负数页键），题面借原件里的某一页来显示。
//
// 为什么要有这一层：复制一页在 PDF 层面必须把整份解析再整份序列化（25MB / 127 页实测 33 秒），
// pdf-lib 没有增量更新，没有便宜的走法。而复制页的题面本来就和原件那一页**一模一样**，
// 所以只用记住「它借的是哪一页」，笔迹与批注各记在负数页键上就够。
//
// 约定（与 store/doc.ts 一致）：
// · 页键 >= 0  = 原件里的物理页；
// · 页键 < 0   = 复制出来的页，`aliases[键]` 指向它借用的物理页。
// 这一层只做纯计算，不碰 React、不碰盘。
import type { Rotation } from "../ink/coords";

export type AliasMap = Record<number, number>;
export type RotMap = Record<number, Rotation>;

/** 这个页键是不是「复制出来的页」。 */
export function isVirtual(key: number): boolean {
  return Number.isInteger(key) && key < 0;
}

/**
 * 顺着别名找到真正要渲染的物理页。别名可能指向另一个别名（复制一页复制页），所以跟几层。
 * 找不到（数据坏了）就原样返回，调用方拿到负数只会画不出底图，不会画错页。
 */
export function resolvePhys(aliases: AliasMap | undefined, key: number): number {
  let at = key;
  let guard = 0;
  while (isVirtual(at) && guard++ < 8) {
    const next = aliases?.[at];
    if (!Number.isInteger(next)) return at;
    if (next === at) return at;
    at = next as number;
  }
  return at;
}

/** 下一个空闲的虚拟页键（-1、-2…），从现有别名里算，不用计数器，撤销后也不留空号。 */
export function nextVirtualKey(aliases: AliasMap | undefined): number {
  let low = 0;
  for (const raw of Object.keys(aliases ?? {})) {
    const n = Number(raw);
    if (isVirtual(n) && n < low) low = n;
  }
  return low - 1;
}

/** 这些虚拟页键借的是第 phys 页（删页、插页前要先问一句）。 */
export function virtualsOf(aliases: AliasMap | undefined, phys: number): number[] {
  const out: number[] = [];
  for (const [raw, target] of Object.entries(aliases ?? {})) {
    const key = Number(raw);
    if (isVirtual(key) && target === phys) out.push(key);
  }
  return out.sort((a, b) => a - b);
}

/** 插页以后：借的页在 at 及以后的，物理页号整体后移 count 位。 */
export function shiftAliases(aliases: AliasMap | undefined, at: number, count: number): AliasMap {
  const out: AliasMap = {};
  for (const [raw, target] of Object.entries(aliases ?? {})) {
    const key = Number(raw);
    if (!Number.isInteger(key)) continue;
    out[key] = target >= at ? target + count : target;
  }
  return out;
}

/** 删页以后：借的页在 key 之后的整体前移一位；借的正是被删那页的，从表里去掉（调用方已拦）。 */
export function dropAlias(aliases: AliasMap | undefined, key: number): AliasMap {
  const out: AliasMap = {};
  for (const [raw, target] of Object.entries(aliases ?? {})) {
    const at = Number(raw);
    if (!Number.isInteger(at) || at === key) continue;
    if (target === key) continue;
    out[at] = target > key ? target - 1 : target;
  }
  return out;
}

/** 只留下确实存在的别名（读盘时用：坏一条不影响整份文档）。 */
export function cleanAliases(raw: unknown, total: number): AliasMap {
  const out: AliasMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const at = Number(key);
    const target = Number(value);
    if (!isVirtual(at)) continue;
    if (!Number.isInteger(target) || target < 0 || target >= total) continue;
    out[at] = target;
  }
  return out;
}

/** 只留下角度合法的项。 */
export function cleanRots(raw: unknown): RotMap {
  const out: RotMap = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const at = Number(key);
    const deg = ((Number(value) % 360) + 360) % 360;
    if (!isVirtual(at)) continue;
    if (deg !== 90 && deg !== 180 && deg !== 270 && deg !== 0) continue;
    out[at] = deg as Rotation;
  }
  return out;
}

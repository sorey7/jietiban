// 直尺的几何与吸附（S27）。
//
// 一句话：尺子是一条**屏幕上的**直线，笔尖落进它旁边 12 点的带子里时，
// 把落点垂直投影到那条线上。落点在带子外、或者不在尺身长度范围里，一律原样放过。
//
// 为什么吸附放在这一层：useInkInput 里所有落笔点都要过 toPage()，
// 在它之前把「屏幕坐标」掰直，笔画、活笔层、导出就都自动一致了，
// 不用改 ink/stroke.ts、ink/render.ts 里的任何几何。
import { scaleFromZoom } from "../ink/coords";
import { useDoc } from "../store/doc";
import { useUi, type RulerState } from "../store/ui";

/** 吸附带宽（点）。笔尖离尺边这么近就算「贴着尺子画」。做常量，别散在代码里。 */
export const RULER_BAND = 12;
/** 尺身厚（点）。 */
export const RULER_THICK = 46;
/** 两端旋转把手（点）。 */
export const RULER_KNOB = 26;
/** 按住 Shift 旋转时的档位（度）。 */
export const RULER_STEP = 15;
/** 尺子默认占页宽的比例。 */
export const RULER_SPAN = 0.7;

export interface RulerHit {
  /** 尺边起点（client 像素）。 */
  x: number;
  y: number;
  /** 沿尺长的单位方向。 */
  ux: number;
  uy: number;
  /** 尺边的屏幕长度（像素）。 */
  lenPx: number;
  /** 当前「一点等于多少屏幕像素」。 */
  scale: number;
}

/**
 * 尺边在屏幕上的那条线。尺子没开、或者锚定的那一页没挂在屏幕上，就返回 null。
 * 用 client 坐标（不是页面坐标）：吸附发生在换算成页面坐标之前，
 * 一张纸一页的偏移、滚动位置、缩放全都不用在这儿再算一遍。
 */
export function rulerHit(state: RulerState = useUi.getState().ruler): RulerHit | null {
  if (!state.on || !(state.lenPt > 0)) return null;
  const shell = document.querySelector<HTMLElement>(`.page-shell[data-key="${state.pageKey}"]`);
  if (!shell) return null;
  const rect = shell.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  const scale = scaleFromZoom(useDoc.getState().zoom);
  const a = (state.angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const lenPx = state.lenPt * scale;
  const half = lenPx / 2;
  const cx = rect.left + state.xPt * scale;
  const cy = rect.top + state.yPt * scale;
  return { x: cx - ux * half, y: cy - uy * half, ux, uy, lenPx, scale };
}

/**
 * 把一个屏幕点吸到尺边上。不在吸附带里、或者超出尺身两端，返回 null（不吸）。
 *
 * 边界是硬的：带内一律整点投影、带外一律不动。试过「越靠边吸得越弱」的软过渡，
 * 那样 12 点外还留一半吸力，判据 4 的手抖线（抖 ±6 点）量出来的最大距离会到 2.7 点，
 * 过不了 ≤2 点。硬边界更符合「贴着尺子画」的真实手感。
 */
export function snapToRuler(hit: RulerHit, clientX: number, clientY: number): { x: number; y: number } | null {
  const dx = clientX - hit.x;
  const dy = clientY - hit.y;
  const along = dx * hit.ux + dy * hit.uy;
  if (along < 0 || along > hit.lenPx) return null;
  // 法线：把方向转 90°。
  const nx = -hit.uy;
  const ny = hit.ux;
  const perp = dx * nx + dy * ny;
  if (Math.abs(perp) > RULER_BAND * hit.scale) return null;
  return { x: clientX - nx * perp, y: clientY - ny * perp };
}

/** 落笔前问一句：这个屏幕点要不要被尺子掰一下。 */
export function snapClient(clientX: number, clientY: number): { x: number; y: number } | null {
  const hit = rulerHit();
  if (!hit) return null;
  return snapToRuler(hit, clientX, clientY);
}

/** 角度归到 (-180, 180]，免得转了十几圈以后存成 720°。 */
export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

/** 吸附到 step 的整数倍（按 Shift 转的时候用）。 */
export function snapAngle(deg: number, step = RULER_STEP): number {
  return normalizeAngle(Math.round(deg / step) * step);
}

/**
 * 打开直尺：第一次开摆在当前页中间偏下、水平、页宽七成；
 * 以后再开就回到上次那个位置（老师摆好了位置，关掉再开不该跑掉）。
 */
export function enableRuler(): void {
  const doc = useDoc.getState();
  const ui = useUi.getState();
  const key = doc.pageKeyAt(Math.max(0, doc.currentPage - 1));
  const box = doc.sizeOfKey(key);
  const w = box?.width ?? 595;
  const h = box?.height ?? 842;
  const prev = ui.ruler;
  if (prev.lenPt > 0 && doc.sizeOfKey(prev.pageKey)) {
    ui.setRuler({ on: true });
    return;
  }
  ui.setRuler({
    on: true,
    pageKey: key,
    lenPt: Math.round(w * RULER_SPAN),
    xPt: Math.round(w / 2),
    yPt: Math.round(h * 0.55),
    angle: 0,
  });
}

export function disableRuler(): void {
  useUi.getState().setRuler({ on: false });
}

export function toggleRuler(): boolean {
  const on = useUi.getState().ruler.on;
  if (on) disableRuler();
  else enableRuler();
  return !on;
}

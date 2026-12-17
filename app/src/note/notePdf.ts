// 把一张「空白笔记」画成真 PDF：纸色是铺底的一个矩形，格线是一条条矢量线，
// 点阵是小圆点。全文没有一张位图，所以放到多大都不糊，打印也清楚。
import { PDFDocument, rgb, moveTo, lineTo, stroke as strokeOp, setLineWidth, setStrokingColor, setDashPattern, pushGraphicsState, popGraphicsState, type PDFPage } from "pdf-lib";

import { mmToPoints } from "../ink/coords";
import { paperOf, templateOf, type NoteSpec } from "./spec";
import { hexToRgb } from "../pdf/color";

/** 边距：四边都留 15mm，跟老师在纸上留的白边差不多。 */
const MARGIN_MM = 15;
/** 康奈尔的三个分隔线位置（毫米）。 */
const CORNELL_TITLE_MM = 40;
const CORNELL_CUE_MM = 60;
const CORNELL_SUMMARY_MM = 55;
/** 线的粗细（点）。太细打印会断，太粗看着像格子画重了。 */
const LINE_PT = 0.6;
const DOT_R_PT = 0.55;

export interface NoteStats {
  /** 横线几条。 */
  horizontals: number;
  /** 竖线几条（含康奈尔那一条）。 */
  verticals: number;
  /** 点阵的圆点几个。 */
  dots: number;
  /** 田字格里的虚线十字几笔。 */
  crosses: number;
  /** 方格/田字格的格子数。 */
  cells: number;
  /** 页宽页高（点）。 */
  widthPt: number;
  heightPt: number;
  /** 康奈尔三条线的坐标（点，左下角为原点），别的模板是空数组。 */
  dividers: { name: string; x1: number; y1: number; x2: number; y2: number }[];
}

/** 从边距开始，每隔 step 毫米排一条，排到另一边距为止。 */
function positions(totalMm: number, stepMm: number): number[] {
  const out: number[] = [];
  for (let v = MARGIN_MM; v <= totalMm - MARGIN_MM + 1e-6; v += stepMm) out.push(v);
  return out;
}

const round = (n: number): number => Math.round(n * 100) / 100;

/**
 * 画一条线。
 * 为什么不直接用 page.drawLine：pdf-lib（1.17）的 drawLine 会把同一个起点写成两次
 * `m`（moveTo 在里面被调了两遍），内容流里就是 `42.5 728.5 m / 42.5 728.5 m / 552.7 728.5 l`。
 * 这里自己推操作符，一条线一个 `m`、一个 `l`、一个 `S`；坐标和线宽跟原来一模一样。
 */
function line(
  page: PDFPage,
  from: { x: number; y: number },
  to: { x: number; y: number },
  thickness: number,
  color: ReturnType<typeof rgb>,
  dash?: number[],
): void {
  page.pushOperators(
    pushGraphicsState(),
    setStrokingColor(color),
    setLineWidth(thickness),
    setDashPattern(dash ?? [], 0),
    moveTo(from.x, from.y),
    lineTo(to.x, to.y),
    strokeOp(),
    popGraphicsState(),
  );
}

/** 这份纸画出来有多少条线、多少个点——交回单上那几个数字就是它算的。 */
export function noteStats(spec: NoteSpec): NoteStats {
  const paper = paperOf(spec);
  const widthPt = mmToPoints(paper.width);
  const heightPt = mmToPoints(paper.height);
  const template = templateOf(spec.template);
  const base: NoteStats = { horizontals: 0, verticals: 0, dots: 0, crosses: 0, cells: 0, widthPt, heightPt, dividers: [] };
  if (spec.template === "cornell") {
    const top = mmToPoints(paper.height - CORNELL_TITLE_MM);
    const cue = mmToPoints(MARGIN_MM + CORNELL_CUE_MM);
    const low = mmToPoints(MARGIN_MM + CORNELL_SUMMARY_MM);
    const left = mmToPoints(MARGIN_MM);
    const right = widthPt - mmToPoints(MARGIN_MM);
    return {
      ...base,
      horizontals: 2,
      verticals: 1,
      dividers: [
        { name: "标题栏下面的横线", x1: left, y1: top, x2: right, y2: top },
        { name: "线索栏右边的竖线", x1: cue, y1: low, x2: cue, y2: top },
        { name: "总结栏上面的横线", x1: left, y1: low, x2: right, y2: low },
      ],
    };
  }
  if (spec.template === "blank" || !template.dense) return base;
  const cols = positions(paper.width, spec.density);
  const rows = positions(paper.height, spec.density);
  return {
    ...base,
    horizontals: spec.template === "columns" ? 0 : rows.length,
    verticals: spec.template === "ruled" ? 0 : cols.length,
    dots: spec.template === "dots" ? rows.length * cols.length : 0,
    cells: spec.template === "grid" || spec.template === "tianzi" ? (rows.length - 1) * (cols.length - 1) : 0,
    crosses: spec.template === "tianzi" ? 2 * (rows.length - 1) * (cols.length - 1) : 0,
  };
}

function drawCornell(page: PDFPage, spec: NoteSpec): void {
  const ink = hexToRgb(spec.line);
  const color = rgb(ink.r, ink.g, ink.b);
  const paper = paperOf(spec);
  const top = mmToPoints(paper.height - CORNELL_TITLE_MM);
  const cue = mmToPoints(MARGIN_MM + CORNELL_CUE_MM);
  const low = mmToPoints(MARGIN_MM + CORNELL_SUMMARY_MM);
  const left = mmToPoints(MARGIN_MM);
  const right = mmToPoints(paper.width) - mmToPoints(MARGIN_MM);
  line(page, { x: left, y: top }, { x: right, y: top }, LINE_PT, color);
  line(page, { x: cue, y: low }, { x: cue, y: top }, LINE_PT, color);
  line(page, { x: left, y: low }, { x: right, y: low }, LINE_PT, color);
}
function drawGrid(page: PDFPage, spec: NoteSpec): void {
  // 空白纸什么都不画（纸色那一下是外面的 drawRectangle 铺的）。
  if (spec.template === "blank") return;
  const ink = hexToRgb(spec.line);
  const color = rgb(ink.r, ink.g, ink.b);
  const paper = paperOf(spec);
  const left = mmToPoints(MARGIN_MM);
  const right = mmToPoints(paper.width) - mmToPoints(MARGIN_MM);
  const bottom = mmToPoints(MARGIN_MM);
  const top = mmToPoints(paper.height) - mmToPoints(MARGIN_MM);
  const cols = positions(paper.width, spec.density);
  const rows = positions(paper.height, spec.density);

  if (spec.template === "ruled" || spec.template === "grid" || spec.template === "tianzi" || spec.template === "dots") {
    for (const row of rows) {
      const y = mmToPoints(paper.height) - mmToPoints(row);
      line(page, { x: left, y }, { x: right, y }, LINE_PT, color);
    }
  }
  if (spec.template === "columns" || spec.template === "grid" || spec.template === "tianzi" || spec.template === "dots") {
    for (const col of cols) {
      const x = mmToPoints(col);
      line(page, { x, y: bottom }, { x, y: top }, LINE_PT, color);
    }
  }  if (spec.template === "dots") {
    for (const row of rows) {
      const y = mmToPoints(paper.height) - mmToPoints(row);
      for (const col of cols) {
        page.drawCircle({ x: mmToPoints(col), y, size: DOT_R_PT, color });
      }
    }
  }
  if (spec.template === "tianzi") {
    // 每个格子里再来一条虚线横线和一条虚线竖线，就是练字用的田字格。
    const half = spec.density / 2;
    for (let r = 0; r < rows.length - 1; r++) {
      const y = mmToPoints(paper.height) - mmToPoints(rows[r] + half);
      for (let c = 0; c < cols.length - 1; c++) {
        const x0 = mmToPoints(cols[c]);
        const x1 = mmToPoints(cols[c + 1]);
        line(page, { x: x0, y }, { x: x1, y }, LINE_PT / 2, color, [2, 2]);
      }
    }
    for (let c = 0; c < cols.length - 1; c++) {
      const x = mmToPoints(cols[c] + half);
      for (let r = 0; r < rows.length - 1; r++) {
        const y0 = mmToPoints(paper.height) - mmToPoints(rows[r]);
        const y1 = mmToPoints(paper.height) - mmToPoints(rows[r + 1]);
        line(page, { x, y: y0 }, { x, y: y1 }, LINE_PT / 2, color, [2, 2]);
      }
    }
  }
}

/** 生成一整页的 PDF。 */
export async function buildNotePdf(spec: NoteSpec): Promise<Uint8Array> {
  const paper = paperOf(spec);
  const widthPt = mmToPoints(paper.width);
  const heightPt = mmToPoints(paper.height);
  const doc = await PDFDocument.create();
  doc.setTitle("新建笔记");
  doc.setCreator("解题板");
  const page = doc.addPage([widthPt, heightPt]);
  // 纸色：铺满一页的矩形，不是图片。
  const paperRgb = hexToRgb(spec.paper);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: widthPt,
    height: heightPt,
    color: rgb(paperRgb.r, paperRgb.g, paperRgb.b),
  });
  if (spec.template === "cornell") drawCornell(page, spec);
  else drawGrid(page, spec);
  return doc.save();
}

/** 给交回单用：这一份纸的 MediaBox 宽高（点，保留两位）。 */
export function mediaBox(spec: NoteSpec): { width: number; height: number } {
  const stats = noteStats(spec);
  return { width: round(stats.widthPt), height: round(stats.heightPt) };
}

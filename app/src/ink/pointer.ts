// 笔压：真笔按压力度，鼠标给固定的中等力度。
export function pressureOf(pointerType: string, pressure: number): number {
  if (pointerType === "pen") return Math.max(0.06, pressure || 0.5);
  return 0.55;
}

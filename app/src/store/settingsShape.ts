// 插29：箭头头部样式（进设置的「手写」组，三档：尖角 V / 实心三角 / 细长 V）。
// 只存全局设置、不进 ShapeObj：旧文档不用迁移，改了设置以后已经画好的箭头也跟着换。
// 绘制端读值：objects/shape.ts（屏幕）、pdf/exportShapes.ts（导出），几何统一在 objects/geometry.ts。
import type { SettingItem } from "./settingsSchema";

export const SHAPE_SETTINGS: SettingItem[] = [
  {
    key: "arrowHead",
    label: "箭头头部样式",
    note: "在纸上画箭头时，尖端那一头长什么样。尖角 V 最接近原来的样子；实心三角是整块填实；细长 V 两翼更长更窄，像教材里的箭头。改了以后已经画好的箭头也跟着换，不用重画。",
    kind: "choice",
    def: "v",
    options: [
      { value: "v", label: "尖角 V（推荐）" },
      { value: "solid", label: "实心三角" },
      { value: "slim", label: "细长 V" },
    ],
  },
];

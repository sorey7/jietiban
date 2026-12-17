// 第十六轮新加的三项设置（写字手感），单独放一个文件，schema 那边只是把它们摊进「手写」组。
// 每一项背后都有代码接：
//   触屏只认笔 → ui/useInkInput.ts + ui/useTouchGesture.ts
//   压感曲线   → ink/tip.ts 的 curveFactor，下笔时记进笔迹（stroke.pc）
//   压感灵敏度 → 同上，两样一起组成一条曲线
import type { SettingItem } from "./settingsSchema";

export const PEN_FEEL_SETTINGS: SettingItem[] = [
  {
    key: "touchPenOnly",
    label: "触屏只认笔（手掌不落笔）",
    note: "开着的时候手指和手掌都不会画出线：单指平移、双指缩放；整片按到纸上的掌托连平移都不触发。关掉以后手指也能写，但就没有单指平移了。",
    kind: "switch",
    def: true,
  },
  {
    key: "mousePressure",
    label: "鼠标按速度模拟压感",
    note: "关着（默认）的时候，鼠标和触控板画出来粗细恒定 —— 老师用鼠标写字不会因为忽快忽慢看着像笔坏了。打开以后画得慢就粗、画得快就细，跟真笔一个手感。手写笔不受这个开关影响，永远用它自己报的压力。",
    kind: "switch",
    def: false,
  },
  {
    key: "pressureCurve",
    label: "压感曲线",
    note: "压力怎么换算成粗细。柔和轻轻一碰就粗、跨度最大；标准一比一；硬朗要使劲才变粗。改完下一笔就变，画好的笔迹不动。",
    kind: "choice",
    def: "normal",
    options: [
      { value: "soft", label: "柔和" },
      { value: "normal", label: "标准" },
      { value: "hard", label: "硬朗" },
    ],
  },
  {
    key: "pressureSense",
    label: "压感灵敏度",
    note: "整条曲线往哪边偏。往左是「要更用力才变粗」，往右是「轻轻一碰就粗」；50 是不偏。最细不低于笔粗的 20%，最粗不超过 200%。",
    kind: "slider",
    def: 50,
    min: 0,
    max: 100,
    step: 5,
    unit: "%",
  },
  {
    // 第二十二轮加的：轻写也粗就是这条曲线的低压段不够低。数值越大轻写越细。
    key: "pressureGamma",
    label: "轻写变细",
    note: "轻着写的时候笔画的细法。数值越大，轻轻一碰画出来越细；数值越小，轻写也接近笔粗。1.4 是标准（两成力气只出三成宽）。改完下一笔就变，画好的笔迹不动。",
    kind: "slider",
    def: 1.4,
    min: 0.8,
    max: 2.4,
    step: 0.1,
  },
];

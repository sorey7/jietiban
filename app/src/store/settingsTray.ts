// 第八轮新加的六项设置（第 43~48 项），单独放一个文件，schema 那边只是把它们摊进「界面」组。
// 前四十二项一字不动；这六项都要有灰字说明，而且背后都有代码接：
//   43 显示铅笔盒 / 44 放哪一边 / 45 显示哪些笔 / 46 常用颜色 / 47 铅笔盒条目 / 48 默认收起。
import type { SettingItem } from "./settingsSchema";

export const TRAY_UI_SETTINGS: SettingItem[] = [
  {
    key: "penTrayVisible",
    label: "显示铅笔盒",
    note: "屏幕底部那条铅笔栏。关掉以后整个屏幕只剩纸，需要时点右下角的小圆点还能叫出来。",
    kind: "switch",
    def: true,
  },
  {
    key: "penTraySide",
    label: "铅笔盒放哪一边",
    note: "默认放在下边。左手拿笔、或者横屏时想多留一点高度，可以挪到上、左、右，条目顺序不变。",
    kind: "choice",
    def: "bottom",
    options: [
      { value: "bottom", label: "下边" },
      { value: "top", label: "上边" },
      { value: "left", label: "左边" },
      { value: "right", label: "右边" },
    ],
  },
  {
    key: "penTrayTools",
    label: "显示哪些笔",
    note: "决定铅笔盒还是默认样子时，三种笔按什么顺序排。一旦在铅笔栏里拖动过条目（S39a），顺序就以栏里的为准，这一项不再管排序。",
    kind: "toolOrder",
    def: ["pen", "highlighter", "eraser"],
  },
  {
    key: "penTrayColors",
    label: "常用颜色",
    note: "铅笔盒中间那排色块。点一下换当前笔色；点色块能直接取新颜色，也可以把当前笔色存进来。",
    kind: "swatches",
    def: ["#111827", "#dc2626", "#2563eb", "#16a34a"],
  },
  {
    key: "penTrayItems",
    label: "铅笔盒条目",
    note: "每条是「工具 + 颜色 + 粗细 + 透明度」，形状条目还带描边和填充。在铅笔栏的「+」里增删、拖动排序、点条目改参数，改完存在这里，下次启动原样恢复。",
    kind: "tray",
    def: [],
  },
  {
    key: "penTrayCollapsed",
    label: "铅笔盒默认收起",
    note: "打开就把它收成一个小圆点，点到才展开。小屏平板上想让页面更高，可以打开。",
    kind: "switch",
    def: false,
  },
];

// S39b：非书写操作的「操作栏」——缩放、翻页、页码、保存、「⋯」都搬到屏幕边上的一条浮层里。
// 第 49 项选位置，第 50 项管它书写时收不收起。底部只留书写工具 + 撤销重做。
export const OPS_BAR_SETTINGS: SettingItem[] = [
  {
    key: "opsBarSide",
    label: "操作栏放哪一边",
    note: "缩小、放大、翻页、页码、保存、全部功能（⋯）都在这一条上。默认在上边；想让它离手更近可以选左边或右边。它是浮在纸上的一层，不占纸面。要是铅笔盒也挪到了同一边，操作栏会让到对面那条边（设置里记的还是你选的那边）。",
    kind: "choice",
    def: "top",
    options: [
      { value: "top", label: "上边" },
      { value: "left", label: "左边" },
      { value: "right", label: "右边" },
    ],
  },
  {
    key: "opsBarAutoHide",
    label: "书写时自动收起操作栏",
    note: "默认关闭：操作栏一直显示，笔落笔起都不收起，不会再一闪一闪（它仍然是浮层，不占纸面）。想恢复旧行为——落笔淡出、抬笔回来、板书时眼前只有纸——可以自己打开。",
    kind: "switch",
    def: false,
  },
];

// 插23（2026-12-10 11:46 他原话「把这几个方案都放进设置里，可以让我自由切换」）：
// 铅笔盒外观两项 —— 第 51 项隔板去留、第 52 项笔刷预览描边。**纯样式开关**，不动任何数据、
// 不动条目点击/拖动/参数面板。默认档就是这一轮推荐的画法（tools / auto），他觉得哪支笔还是看不清再自己切。
export const TRAY_LOOK_SETTINGS: SettingItem[] = [
  {
    key: "trayDivider",
    label: "铅笔盒分隔线",
    note: "铅笔盒里条目之间那条细竖线。去掉以后工具连成一片，靠间距区分；分区线是工具区、撤销、颜色、版本号之间那三条。",
    kind: "choice",
    def: "tools",
    options: [
      { value: "keep", label: "全部保留" },
      { value: "tools", label: "只去工具之间的线" },
      { value: "all", label: "连分区线一起去掉" },
      { value: "none", label: "所有线都去掉" },
    ],
  },
  {
    key: "trayGlyphOutline",
    label: "铅笔盒图标描边",
    note: "铅笔盒里每个工具的小图标（笔、荧光笔、形状、图章、橡皮等）都按这一项加衬底。深色图标在深色底上看不清时，加一圈边就能看出来；自动档会跟着图标颜色深浅换边色。",
    kind: "choice",
    def: "auto",
    options: [
      { value: "none", label: "不加（原样）" },
      { value: "auto", label: "自适应细描边" },
      { value: "glow", label: "柔和外发光" },
      { value: "pill", label: "浅色胶囊底" },
      { value: "sandwich", label: "三明治双描边" },
    ],
  },
];

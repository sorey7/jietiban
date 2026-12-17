// 设置面板的四十二项：全部中文，标题下面那句灰字一字不改照抄需求。
// 需求第九节写死了四十二项，一项都不能少，所以十项全部写回设置表。
// 但面板上只画「背后真的有代码接」的项：没实现的标 pending，抽屉底部统一说明还有几项没开。
import { OPS_BAR_SETTINGS, TRAY_LOOK_SETTINGS, TRAY_UI_SETTINGS } from "./settingsTray";
import { PEN_FEEL_SETTINGS } from "./settingsPen";
import { SHAPE_SETTINGS } from "./settingsShape";
export type SettingKind =
  | "switch"
  | "choice"
  | "slider"
  | "angles"
  | "path"
  | "toolOrder"
  | "shortcuts"
  | "button"
  | "swatches"
  | "tray"
  | "readonly"
  | "noteSpec";

export interface SettingChoice {
  value: string;
  label: string;
}

export interface SettingItem {
  key: string;
  label: string;
  note: string;
  kind: SettingKind;
  options?: SettingChoice[];
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  def: string | number | boolean | number[] | string[] | Record<string, unknown>;
  action?: string;
  danger?: boolean;
  /** 有这一项就表示背后的功能还没做，面板上先不画；值写「第几轮开放」。 */
  pending?: string;
}

export interface SettingGroup {
  title: string;
  items: SettingItem[];
}

/** 画在面板上的项：背后没有实现的先不画，免得点了没反应。 */
export function visibleItems(group: SettingGroup): SettingItem[] {
  return group.items.filter((item) => !item.pending);
}

const VIEW_OPTIONS: SettingChoice[] = [
  { value: "scroll", label: "连续滚动" },
  { value: "single", label: "单页" },
  { value: "double", label: "双页对开" },
];

export const SETTING_GROUPS: SettingGroup[] = [
  {
    title: "手写",
    items: [
      { key: "pressure", label: "压感", note: "关掉以后所有笔画粗细完全一样，画几何图形时更工整。", kind: "switch", def: true },
      {
        key: "pressureWeight",
        label: "压感轻重",
        note: "调的是用多大劲笔才变粗。选轻，轻轻一划就变粗，写字省力；选重，要按得比较用力才变粗。",
        kind: "choice",
        def: "normal",
        options: [
          { value: "light", label: "轻" },
          { value: "normal", label: "标准" },
          { value: "heavy", label: "重" },
        ],
      },
      { key: "smoothing", label: "笔画平滑", note: "数值越大线条越顺、抖动越少，但落笔会稍微慢半拍。觉得笔跟不上手，就往小调。", kind: "slider", min: 0, max: 100, step: 5, def: 60 },
      { key: "predictive", label: "画快时补点", note: "快速划动时自动补上中间的点，线条不容易断。关掉更跟手，但飞快划动时可能出现折角。", kind: "switch", def: true },
      { key: "highlighterOpacity", label: "荧光笔透明度", note: "调高更透，下面的字看得更清楚；调低颜色更实，遮字更狠。", kind: "slider", min: 10, max: 60, step: 5, unit: "%", def: 35 },
      {
        key: "highlighterBlend",
        label: "荧光笔叠色方式",
        note: "选透出底层文字时和真荧光笔一样，字能透出来；选正常覆盖颜色更正，但会挡住字。",
        kind: "choice",
        def: "seeThrough",
        options: [
          { value: "seeThrough", label: "透出底层文字" },
          { value: "normal", label: "正常覆盖" },
        ],
      },
      {
        key: "eraserMode",
        label: "橡皮方式",
        note: "整笔擦除是蹭到就整条线消失，快；擦除局部像用橡皮蹭掉一小块，适合修细节。",
        kind: "choice",
        def: "whole",
        options: [
          { value: "whole", label: "整笔擦除" },
          { value: "partial", label: "擦除局部" },
        ],
      },
      {
        // S24：橡皮擦多大由用户自己定。笔侧键橡皮和橡皮工具都读这一个值（以前一个写死 24 点直径，
        // 另一个悄悄借用了上一支笔的粗细，两条路完全对不上）。
        key: "eraserRadius",
        label: "橡皮半径",
        note: "橡皮能擦掉多大一圈。数值是半径，单位点（1 点约 0.35 毫米）；调小只蹭掉笔尖底下一小点，调大一把能扫掉一片。笔侧键和橡皮工具用同一个值。",
        kind: "slider",
        min: 4,
        max: 40,
        step: 1,
        unit: "点",
        def: 10,
      },
      {
        key: "palmRejection", label: "防误触", note: "开着的时候手掌压在屏幕上不会画出线，但两根手指依然能缩放和拖动。", kind: "switch", def: true },
      { key: "touchIgnoreMs", label: "落笔后忽略触摸", note: "刚写完的一瞬间，手掌碰到屏幕不算数。调大更不容易误触，但之后想用手指缩放要多等一会儿。", kind: "slider", min: 0, max: 800, step: 50, unit: "毫秒", def: 300 },
      { key: "straightenDelay", label: "墨迹拉直等待", note: "画完停住多久，这根线自动变直。设成 0 就是关掉这个功能，画什么样就是什么样。", kind: "slider", min: 0, max: 1.5, step: 0.1, unit: "秒", def: 0.6 },
      { key: "textDefaultSize", label: "文本框默认字号", note: "在页上拖出文本框时先用的字号，拖完以后还能在批注属性里单独改。", kind: "choice", def: "14", options: [{ value: "11", label: "11 点" }, { value: "14", label: "14 点" }, { value: "18", label: "18 点" }, { value: "24", label: "24 点" }] },
      ...SHAPE_SETTINGS,
      ...PEN_FEEL_SETTINGS,
    ],
  },
  {
    title: "页面与视图",
    items: [
      { key: "defaultView", label: "默认视图", note: "打开文档时的排版方式。连续滚动一直往下滑；单页一次只显示一页；双页对开像摊开的书，适合讲义左右对照。改了会立刻作用在当前这份文档上，铅笔栏「⋯」里的那一行也跟着变。", kind: "choice", def: "scroll", options: VIEW_OPTIONS },
      {
        key: "openZoom",
        label: "打开时缩放",
        note: "新打开的文档默认放大到多少。适应宽度让页面撑满左右，适应页面能看到整页。",
        kind: "choice",
        def: "fitWidth",
        options: [
          { value: "fitWidth", label: "适应宽度" },
          { value: "fitPage", label: "适应页面" },
          { value: "actual", label: "实际大小" },
        ],
      },
      { key: "pageGap", label: "页面间距", note: "两页之间留多宽的缝。只影响看上去的松紧，打印出来没有影响。", kind: "slider", min: 8, max: 60, step: 2, unit: "像素", def: 24 },
      { key: "noteTemplates", label: "新建笔记用的参数", note: "上次新建时选的模板、密度、线色、纸色和纸张大小。首页点「新建」时就是这一套，改完自动记住。", kind: "noteSpec", def: { template: "ruled", density: 8, line: "#9fb3c8", paper: "#ffffff", size: "a4", width: 210, height: 297, landscape: false } },
      { key: "notePinned", label: "置顶的笔记模板", note: "在新建对话框里给模板点过星的，会直接出现在首页「新建」那一排，点一下就用上次的参数出纸。取消置顶就在这里清掉。", kind: "noteSpec", def: [] },
      { key: "showThumbnails", label: "显示缩略图栏", note: "左边那条页面小图。关掉以后屏幕更宽，适合小屏平板。", kind: "switch", def: true },
      { key: "invertPage", label: "页面反色", note: "把白纸变黑、黑字变白，晚上和投影时眼睛舒服。只影响屏幕显示，导出的 PDF 还是原来的样子。", kind: "switch", def: false },
      {
        key: "blankSize",
        label: "插入空白页用多大",
        note: "选跟当前页一样大，不会出现大小不一的页，打印时不会串页。",
        kind: "choice",
        def: "same",
        options: [
          { value: "a4", label: "A4" },
          { value: "same", label: "跟当前页一样大" },
        ],
        pending: "第四轮",
      },
      {
        key: "blankPaper",
        label: "插入空白页用什么纸",
        note: "方格纸画几何图容易对齐，横线纸适合写解答过程，白板是全空的。",
        kind: "choice",
        def: "grid",
        options: [
          { value: "blank", label: "空白" },
          { value: "grid", label: "方格" },
          { value: "lined", label: "横线" },
          { value: "dots", label: "点阵" },
          { value: "board", label: "白板" },
        ],
        pending: "第四轮",
      },
      { key: "markInkedPages", label: "有笔迹的页做标记", note: "在缩略图上用小圆点标出写过字的页，翻的时候一眼能看到哪几页写过。", kind: "switch", def: true },
    ],
  },
  {
    title: "文件与保存",
    items: [
      { key: "autoSaveSeconds", label: "自动保存间隔", note: "每隔多久把笔迹存进解题板自己的资料库（防断电丢笔迹）。要把笔记真正写进那份 PDF 文件本身，按 Ctrl+S，或点铅笔栏上的「保存」。", kind: "slider", min: 1, max: 10, step: 1, unit: "秒", def: 2 },
      { key: "historyVersions", label: "保留历史版本", note: "每点一次「保存」留一版（整份文档，纸面+笔迹一起），最多留这么多份，超了删最老的。单份文档的历史总量不超过 300 MB。份数越多越占硬盘。", kind: "slider", min: 1, max: 30, step: 1, unit: "份", def: 5 },
      { key: "libraryRoot", label: "资料库文件夹", note: "所有文档和批注都存在这个文件夹里，不上传到任何地方。想换电脑，把整个文件夹拷过去就行；想备份，复制一份就是这个文件夹。", kind: "path", def: "" },
      { key: "recentLimit", label: "最近文档保留", note: "首页最近打开里一次列多少个文档；还有更旧的，点列表下面的「再看」接着翻。文件本身不会删，也不会被自动清掉。", kind: "slider", min: 10, max: 200, step: 10, unit: "个", def: 50 },
      {
        key: "openBehavior",
        label: "打开文档时",
        note: "再次打开同一份卷子时，是跳回上次写到的那一页，还是从头开始。",
        kind: "choice",
        def: "resume",
        options: [
          { value: "resume", label: "接着上次的页" },
          { value: "first", label: "从第一页开始" },
        ],
      },
    ],
  },
  {
    title: "导出与打印",
    items: [
      {
        key: "exportQuality",
        label: "导出清晰度",
        note: "数字越大越清楚，文件也越大。只在屏幕上看选标准；要打印选打印就够；要放大看细节才用高清。",
        kind: "choice",
        def: "print216",
        options: [
          { value: "standard144", label: "标准 144" },
          { value: "print216", label: "打印 216" },
          { value: "high288", label: "高清 288" },
        ],
        pending: "第四轮",
      },
      {
        key: "exportColor",
        label: "导出时笔迹颜色",
        note: "纯色打印出来最实、红线不断；半透明更接近屏幕上看到的样子，但浅色笔打印可能发虚。",
        kind: "choice",
        def: "solid",
        options: [
          { value: "solid", label: "纯色" },
          { value: "translucent", label: "半透明" },
        ],
      },
      { key: "exportOnlyInked", label: "只导出写过字的页", note: "九十页的卷子只写了十二页，打开这个选项后导出的文件里只有这十二页，省纸也省时间。", kind: "switch", def: true },
      { key: "exportCompressImages", label: "导出时压缩内嵌图片", note: "把文档里的照片重采样到 96 dpi 的 JPEG（质量 0.7），卷子体积小一半以上；笔迹和文字还是矢量，放大不发虚。文档里没有图片时这一项不起作用。", kind: "switch", def: false },
      { key: "fileNameDate", label: "文件名加日期", note: "导出时自动在文件名后面加日期，不会把原文件覆盖掉。", kind: "switch", def: true },
      {
        key: "afterExport",
        label: "导出完成后",
        note: "选直接打开文件，会立刻用默认阅读器打开刚导出的 PDF，方便马上检查。",
        kind: "choice",
        def: "showPath",
        options: [
          { value: "showPath", label: "提示保存位置" },
          { value: "openFile", label: "直接打开文件" },
        ],
      },
      { key: "printBlankPages", label: "打印时包含空白页", note: "关掉后，插进去的空白页不会打印出来。给学生的练习卷一般要保留，答题留白就靠它。", kind: "switch", def: true },
    ],
  },
  {
    title: "界面",
    items: [
      {
        key: "theme",
        label: "界面配色",
        note: "深色适合长时间备课，眼睛不累；浅色接近纸质，投屏时更亮。",
        kind: "choice",
        def: "dark",
        options: [
          { value: "dark", label: "深色" },
          { value: "light", label: "浅色" },
          { value: "system", label: "跟随系统" },
        ],
      },
      { key: "uiLanguage", label: "界面语言", note: "目前只有简体中文一种界面语言。", kind: "readonly", def: "简体中文" },
      {
        key: "toolbarSize",
        label: "工具栏按钮大小",
        note: "用手指点屏幕的选大，按钮更大不容易点错；用笔点的可以选紧凑，屏幕能多显示内容。",
        kind: "choice",
        def: "normal",
        options: [
          { value: "compact", label: "紧凑" },
          { value: "normal", label: "标准" },
          { value: "large", label: "大" },
        ],
      },
      { key: "toolbarTools", label: "工具栏显示哪些工具", note: "决定顶部工具栏出现哪些按钮、按什么顺序排。常用的放前面，用笔时抬手就能够到。", kind: "toolOrder", def: ["pen", "highlighter", "eraser", "undo", "redo"] },
      { key: "penCursor", label: "笔尖光标", note: "笔悬在屏幕上时显示一个圆圈，能提前看清落笔会落在哪里。", kind: "switch", def: true },
      { key: "showStatusBar", label: "显示底部状态栏", note: "底部那条显示第几页、共几页、缩放多少的信息条。", kind: "switch", def: true },
      {
        key: "uiScale",
        label: "界面整体缩放",
        note: "把整个界面等比放大。字看着小、要点好几次才点中时，调大一档。",
        kind: "choice",
        def: "100",
        options: [
          { value: "100", label: "100%" },
          { value: "110", label: "110%" },
          { value: "125", label: "125%" },
        ],
      },
      ...TRAY_UI_SETTINGS,
      ...OPS_BAR_SETTINGS,
      // 插23：第 51/52 项（面板里排在操作栏那两项之后，界面组末尾）。
      ...TRAY_LOOK_SETTINGS,
    ],
  },
  {
    title: "快捷键与维护",
    items: [
      { key: "shortcuts", label: "快捷键", note: "按自己的习惯改，点一下再按键就改好了。和别的键冲突时会提示你换一个。", kind: "shortcuts", def: [] },
      { key: "backupExport", label: "导出批注备份", note: "把所有批注存成一个文件。换电脑或重装系统前先导出一份，到新机器上再导入就都在。", kind: "button", def: false, action: "backupExport", pending: "第四轮" },
      { key: "backupImport", label: "导入批注备份", note: "把之前导出的批注文件读回来，按文件名自动对应到文档。", kind: "button", def: false, action: "backupImport", pending: "第四轮" },
      { key: "clearData", label: "清除本机数据", note: "会删掉这台电脑上所有的文档和批注，删了找不回来。动手前请先导出批注备份。", kind: "button", def: false, action: "clearData", danger: true },
      { key: "resetSettings", label: "恢复默认设置", note: "把上面所有设置改回刚装好时的样子。只改设置，不动你的文档和批注。", kind: "button", def: false, action: "resetSettings" },
    ],
  },
];

export const SETTING_COUNT = SETTING_GROUPS.reduce((n, g) => n + g.items.length, 0);

/** 面板上真正画出来的项数（四十二项里减去还没开放的六项）。 */
export const VISIBLE_COUNT = SETTING_GROUPS.reduce((n, g) => n + visibleItems(g).length, 0);

/** 面板底部那句灰字要用的数字：还没开放的项有几项。 */
export const PENDING_COUNT = SETTING_COUNT - VISIBLE_COUNT;

/** 把分组数据摊平成默认值，设置文件里就用这些键。 */
export function defaultSettings(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const group of SETTING_GROUPS) {
    for (const item of group.items) {
      out[item.key] = Array.isArray(item.def) ? [...item.def] : item.def;
    }
  }
  return out;
}

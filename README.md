# 解题板（jietiban）

面向教师和学生的**本机 PDF 手写批注**桌面软件：导入 PDF 试卷或讲义，拿笔直接在上面写、画、标，导出可以直接打印的 PDF。**全部在本机完成，不联网、不上传。**

> 平台：Windows 10/11（x64）· 基于 Tauri 2 + React + TypeScript

## 下载安装

到仓库的 [Releases](../../releases) 页面下载最新版本：

- **安装版**：`解题板_x.y.z_安装版.exe`，双击按提示安装即可
- **绿色版**：`jietiban_x.y.z_portable.zip`，解压后直接运行 `解题板.exe`
  （`WebView2Loader.dll` 必须和 exe 放在同一目录；如果系统没装 WebView2 运行时，安装版会自动装）

数据保存位置：`文档\解题板\`（`library.json` 文档库、`settings.json` 设置、`文档/` 下的各文档批注与页面）。

## 功能

- **手写**：钢笔、荧光笔、橡皮、笔刷线型（实线 / 虚线 / 波浪 / 删除线），多种笔和颜色收进铅笔盒
- **形状与对象**：矩形、椭圆、直线、箭头（尖角 V / 实心三角 / 细长 V 三档可选）、文本、图片、印章；选中后可改线宽（0.1 步长滑条）、颜色；画正圆/正方形时 45° 对角线提示
- **精修**：套索圈选（笔迹 + 形状 + 图片），多选移动、缩放、删除，撤销/重做
- **收藏夹**：把常用对象存进收藏夹，点预览图悬在笔尖，在纸面上点左上角落笔放置（可选连续放置）
- **阅读与整理**：多标签、缩略图面板、大纲/书签、翻页、缩放、页面增删与插入
- **导出**：导出带批注的 PDF，保留手写字迹和形状
- **历史版本**：自动存档，一键恢复
- **界面**：标题栏自动隐藏、铅笔盒长按拖动排序、深浅色主题、设置项覆盖全部铅笔盒图标

## 从源码构建

环境要求：Node.js 20+、Rust（stable，含 `cargo`）、Windows 上的 Tauri 2 依赖（WebView2、NSIS 等，见 [Tauri 文档](https://tauri.app/start/prerequisites/)）。

```bash
cd app
npm install
npm run typecheck      # TypeScript 类型检查
npm run build:web      # 构建前端（tsc + vite）
npm run tauri:dev      # 开发模式启动桌面窗口
npm run pack           # 打 Windows 安装包（NSIS）
```

打包产物在 `CARGO_TARGET_DIR`（默认系统临时目录下的 `jtb-target`）的 `release/bundle/nsis/` 下。

可选环境变量：

| 变量 | 作用 |
| --- | --- |
| `CARGO_TARGET_DIR` | 指定 Rust 编译输出目录（路径带空格时建议设成不带空格的路径） |
| `MINGW_BIN` | 把 MinGW 的 `bin` 目录加到 PATH 前面（部分环境编译需要） |
| `CARGO_BIN` | 把 cargo 的 `bin` 目录加到 PATH 前面 |
| `SIGN_PFX` / `SIGN_PASSWORD` | 代码签名证书路径与密码（不设则跳过签名） |

## 目录结构

```
app/
├─ src/                # 前端：React 组件、状态（store）、手写引擎（ink）、对象（objects）、PDF 导出（pdf）
├─ src-tauri/          # Tauri / Rust 外壳：窗口、能力（capabilities）、安装器脚本（nsis）
├─ scripts/            # 构建、版本同步、打包、签名脚本
├─ preview/            # 开发用 Electron 预览外壳（不进安装包）
├─ package.json        # 版本号唯一真源（sync-version 同步到 tauri.conf.json）
└─ index.html
```

## 开源说明

本项目暂未指定开源许可证，代码版权归作者所有。如果你希望用它，或希望我补充某个许可证，欢迎提 Issue 联系。

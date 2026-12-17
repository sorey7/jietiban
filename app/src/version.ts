// 界面上所有版本字串都从这里取，不许在别处写死。
// 值由 vite define 在构建期注入（源头：app/package.json 的 version + 打包那一刻的日期）。
export const APP_VERSION = __APP_VERSION__;
export const BUILD_DATE = __BUILD_DATE__;

/** 窗口标题用的名字：「解题板 v0.19.0」。 */
export const APP_NAME = `解题板 v${APP_VERSION}`;

/** 关于里那一行：「v0.19.0 · 构建 2026-11-14」。 */
export const ABOUT_LINE = `v${APP_VERSION} · 构建 ${BUILD_DATE}`;

// 构建期注入的两样东西，值来自 vite.config.ts 的 define（源头是 package.json 与打包时刻）。
// 故意放在 .d.ts 里而不是运行时代码里：这样界面上不可能「顺手写死一个版本号」。
declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;

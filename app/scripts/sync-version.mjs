// 版本号只有一处真源：app/package.json 的 version。
// tauri.conf.json 里的 version 和窗口标题都从这里「写出来」，不许手改那两处。
//
// 为什么要有这一步：tauri build 打安装包时读的是 tauri.conf.json，
// 界面里显示的是构建期注入的 __APP_VERSION__（vite define 从 package.json 读）。
// 两边各自硬编码迟早会不一致，所以每次构建前先把 tauri.conf 刷成 package.json 的值，
// 再回读一遍比对，不一致就直接失败，不让错的包打出去。
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, "..");
const pkgPath = join(appRoot, "package.json");
const confPath = join(appRoot, "src-tauri", "tauri.conf.json");

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const version = String(pkg.version || "").trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.log("package.json 里的 version 不是 x.y.z 形式：" + JSON.stringify(pkg.version));
  process.exit(1);
}

const raw = readFileSync(confPath, "utf8");
const conf = JSON.parse(raw);
const wantTitle = `解题板 v${version}`;

let changed = 0;
if (conf.version !== version) {
  conf.version = version;
  changed += 1;
}
const win = Array.isArray(conf.app?.windows) ? conf.app.windows[0] : null;
if (win && win.title !== wantTitle) {
  win.title = wantTitle;
  changed += 1;
}

if (changed > 0) {
  writeFileSync(confPath, JSON.stringify(conf, null, 2) + "\n", "utf8");
}

// 回读校验：三处（package.json / tauri.conf.version / tauri.conf 窗口标题）必须一字不差。
const check = JSON.parse(readFileSync(confPath, "utf8"));
const title = check.app?.windows?.[0]?.title ?? "";
const ok = check.version === version && title === wantTitle;
console.log(
  `版本同步：package.json=${version} / tauri.conf=${check.version} / 窗口标题=${JSON.stringify(title)} → ${
    ok ? "一致" : "不一致"
  }（本次改写 ${changed} 处）`,
);
if (!ok) process.exit(1);

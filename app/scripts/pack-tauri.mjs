// 本机打包：把编译输出指到不带空格的目录，再把 mingw 的 windres 加进 PATH。
// 项目路径里有空格，windres 处理不了，不指就会报「cc1.exe 找不到文件」。
//
// 打完还有一步：打好的安装包「发布者」一栏是空的，因为 tauri 自带的 NSIS 模板
// 只写了产品名、文件说明、版权、版本，没写 CompanyName。这里把生成好的 installer.nsi
// 补上那一行，再用同一个 makensis 重编一次，让安装包的属性里也有发布者。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, statSync, readdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";

const env = { ...process.env };
// 自动把常见的 rustup / cargo bin 目录加到 PATH 前面（存在才加）；也可用 MINGW_BIN / CARGO_BIN 显式指定。
const candidates = [
  env.MINGW_BIN,
  env.CARGO_BIN,
  join(homedir(), ".rustup-setup", "mingw64", "bin"),
  join(homedir(), ".cargo", "bin"),
].filter((dir) => dir && existsSync(dir));
if (candidates.length) env.PATH = `${candidates.join(";")};${env.PATH ?? ""}`;
const target = (env.CARGO_TARGET_DIR =
  process.env.CARGO_TARGET_DIR ||
  (existsSync("D:\\tmp") ? "D:\\tmp\\jtb-target" : join(tmpdir(), "jtb-target")));

console.log("打包环境：CARGO_TARGET_DIR=" + target);
const build = spawnSync(
  process.execPath,
  ["node_modules/@tauri-apps/cli/tauri.js", "build", ...process.argv.slice(2)],
  { stdio: "inherit", env },
);
if (build.status !== 0) process.exit(build.status ?? 1);

// 补发布者
const nsiDir = join(target, "release", "nsis", "x64");
const nsiPath = join(nsiDir, "installer.nsi");
if (!existsSync(nsiPath)) {
  console.log("没找到生成的 installer.nsi，跳过补发布者这一步：" + nsiPath);
  process.exit(0);
}

let text = readFileSync(nsiPath, "utf8");
if (/VIAddVersionKey\s+"CompanyName"/.test(text)) {
  console.log("installer.nsi 里已经有 CompanyName，不重复加。");
} else {
  const before = text;
  text = text.replace(
    /(VIAddVersionKey\s+"ProductName"[^\r\n]*\r?\n)/,
    '$1VIAddVersionKey "CompanyName" "${MANUFACTURER}"\n',
  );
  if (text === before) {
    console.log("installer.nsi 里没有 ProductName 那行，补发布者没成功，得换别的办法。");
    process.exit(1);
  }
  writeFileSync(nsiPath, text, "utf8");
  console.log("已把发布者那行写进 installer.nsi。");
}

const makensis = join(env.LOCALAPPDATA ?? "", "tauri", "NSIS", "makensis.exe");
if (!existsSync(makensis)) {
  console.log("找不到 makensis：" + makensis);
  process.exit(1);
}
// 生成的 installer.nsi 里 OutFile 写的是 ${OUTFILE}，脚本第 51 行把它定义成
// nsis-output.exe；tauri 自己也是先编出这个中间文件、再挪进 bundle 目录。
// 所以这里同样编出 nsis-output.exe，然后盖掉 bundle 里那个安装包。
const bundleDir = join(target, "release", "bundle", "nsis");
// 必须挑「对得上当前版本号」的那个 exe：bundle 目录是历史累积的，
// 里面常年躺着旧版本的安装包，取第一个会把新版打成的包盖到旧文件名上去。
const conf = JSON.parse(readFileSync(join("src-tauri", "tauri.conf.json"), "utf8"));
const wantName = `${conf.productName}_${conf.version}_x64-setup.exe`;
const all = (readdirSync(bundleDir) || []).filter((f) => f.endsWith(".exe"));
const outName = all.includes(wantName) ? wantName : "";
if (!outName) {
  console.log(`bundle 目录里没有 ${wantName}（现有：${all.join(" / ") || "空"}），跳过重编。`);
  process.exit(0);
}
const outFile = join(bundleDir, outName);
const compiled = join(nsiDir, "nsis-output.exe");
const compile = spawnSync(makensis, ["/V1", "/INPUTCHARSET", "UTF8", "installer.nsi"], {
  cwd: nsiDir,
  stdio: "inherit",
  env,
});
if (compile.status !== 0 || !existsSync(compiled)) {
  console.log("makensis 重编失败，退出码 " + compile.status);
  process.exit(compile.status || 1);
}
copyFileSync(compiled, outFile);
const after = statSync(outFile);
console.log(
  `重新打好的安装包：${outName}（${(after.size / 1048576).toFixed(2)} MB，发布者已补）`,
);


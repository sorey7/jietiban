// 代码签名的位置留在这儿：设了证书环境变量就签，没设就明说跳过。
// 主程序和卸载程序都要签，所以传几个文件给它都行。
//
// 用法：node scripts/sign-windows.mjs <文件1> [文件2 ...]
// 需要的环境变量：SIGN_PFX（证书路径）、SIGN_PASSWORD（证书密码），
// 可选 SIGN_TIMESTAMP（时间戳服务器，默认 http://timestamp.digicert.com）。
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const files = process.argv.slice(2);
const pfx = process.env.SIGN_PFX ?? "";
const password = process.env.SIGN_PASSWORD ?? "";
const timestamp = process.env.SIGN_TIMESTAMP ?? "http://timestamp.digicert.com";

if (files.length === 0) {
  console.error("要签哪些文件？把路径写在命令后面。");
  process.exit(2);
}
if (!pfx || !existsSync(pfx)) {
  console.log("没有配置签名证书（SIGN_PFX），这次不签名，文件照常可用。");
  process.exit(0);
}
const signtool = process.env.SIGNTOOL ?? "signtool";
let failed = 0;
for (const file of files) {
  if (!existsSync(file)) {
    console.log("找不到文件：" + file);
    failed = 1;
    continue;
  }
  const res = spawnSync(
    signtool,
    ["sign", "/fd", "sha256", "/f", pfx, "/p", password, "/tr", timestamp, "/td", "sha256", file],
    { stdio: "inherit" },
  );
  console.log((res.status === 0 ? "已签名：" : "签名失败：") + file);
  if (res.status !== 0) failed = 1;
}
process.exit(failed);

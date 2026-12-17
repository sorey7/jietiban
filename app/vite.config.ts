import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// 版本号与构建日期在构建期注入，界面里只读这两个常量（见 src/version.ts）。
// 真源是 package.json 的 version；tauri.conf.json 由 scripts/sync-version.mjs 同步，不在别处再写一遍。
const appRoot = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf8"));
const buildDate = new Date();
const pad = (n: number) => String(n).padStart(2, "0");
const buildStamp = `${buildDate.getFullYear()}-${pad(buildDate.getMonth() + 1)}-${pad(buildDate.getDate())}`;

// 相对路径，Tauri 与预览外壳都从本地文件加载，不访问网络。
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(String(pkg.version)),
    __BUILD_DATE__: JSON.stringify(buildStamp),
  },
  build: {
    target: "chrome110",
    outDir: "dist",
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 2000,
  },
  server: { port: 5273, strictPort: true },
});

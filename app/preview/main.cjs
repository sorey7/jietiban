// 只在本机用的预览外壳：打开 dist/index.html、跑一段可选脚本、截图。
// 产品本身是 Tauri（Rust + WebView2），这个 Electron 外壳不进安装包。
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");

const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
}
const shot = arg("--screenshot", "");
const evalFile = arg("--eval-file", "");
// 真实输入：走 Chromium 的输入管线（和用户动鼠标/笔一模一样），
// 用来验证 e.buttons、指针捕获这些「合成事件测不出来」的东西。
const dragSpec = arg("--drag", "");
const dragButton = arg("--drag-button", "left");
const realEval = arg("--real-eval", "");
const realWait = Number(arg("--real-wait", "900"));
/** 一串「切工具 → 拖动 → 量墨迹」的计划（JSON），用来一次跑完钢笔/荧光笔/直尺/橡皮。 */
const planFile = arg("--plan", "");
const width = Number(arg("--width", "1440"));
const height = Number(arg("--height", "900"));
const waitMs = Number(arg("--wait", "1400"));
const shouldExit = argv.includes("--exit");
const pixelScale = arg("--scale", "1");

app.disableHardwareAcceleration();
app.commandLine.appendSwitch("force-device-scale-factor", pixelScale);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width,
    height,
    show: Boolean(shot) === false,
    backgroundColor: "#0e1220",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.on("console-message", (_event, level, message) => {
    if (level >= 2 && !message.includes("Security Warning")) console.log("page-error:", message);
  });

  const indexPath = path.join(__dirname, "..", "dist", "index.html");
  if (!fs.existsSync(indexPath)) {
    console.error("dist/index.html 还没有，先跑 vite build");
    app.quit();
    return;
  }
  await win.loadFile(indexPath);
  await new Promise((r) => setTimeout(r, waitMs));

  if (evalFile) {
    try {
      const code = fs.readFileSync(evalFile, "utf8");
      const result = await win.webContents.executeJavaScript(code, true);
      console.log("eval:", typeof result === "string" ? result : JSON.stringify(result));
    } catch (err) {
      console.error("eval 失败:", err && err.message);
    }
    await new Promise((r) => setTimeout(r, Number(arg("--after", "700"))));
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // 走 CDP 的 Input.dispatchMouseEvent：这是 Chromium 真正的输入管线，
  // pointerType / buttons 都会像真鼠标一样填好（sendInputEvent 不填 pointerType，
  // 于是「按 e.buttons 判断收笔」这类 bug 在旧测法下永远测不出来）。
  let dbg = null;
  const ensureDbg = () => {
    if (dbg) return dbg;
    try {
      win.webContents.debugger.attach("1.3");
      dbg = (method, params) => win.webContents.debugger.sendCommand(method, params);
    } catch (err) {
      console.error("CDP 附不上，退回 sendInputEvent:", err && err.message);
      dbg = null;
    }
    return dbg;
  };

  const inkStat = () =>
    win.webContents.executeJavaScript(`(() => {
      const cv = document.querySelector('.page-shell canvas.layer-ink');
      if (!cv) return { n: -1, box: null };
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let n = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
      for (let y = 0; y < cv.height; y += 1) {
        for (let x = 0; x < cv.width; x += 1) {
          if (d[(y * cv.width + x) * 4 + 3] > 16) {
            n += 1;
            if (x < minX) minX = x; if (x > maxX) maxX = x;
            if (y < minY) minY = y; if (y > maxY) maxY = y;
          }
        }
      }
      return { n, box: maxX < 0 ? null : { w: maxX - minX, h: maxY - minY } };
    })()`);

  const selectTool = async (label) => {
    await win.webContents.executeJavaScript(
      `(() => { const b = [...document.querySelectorAll('.btn-tool')].find((x) => (x.textContent || '').includes(${JSON.stringify(label)}));
        if (b) b.click(); return Boolean(b); })()`,
    );
    await sleep(260);
    // 选钢笔/荧光笔会弹出色板，把它关掉，免得挡住落笔区域。
    for (let k = 0; k < 3; k += 1) {
      const open = await win.webContents.executeJavaScript("Boolean(document.querySelector('.swatch-panel'))");
      if (!open) break;
      await win.webContents.executeJavaScript(
        "(() => { const b = document.querySelector('.btn-tool.is-active'); if (b) b.click(); return true; })()",
      );
      await sleep(200);
    }
  };

  const drag = async ({ fx, fy, dx, dy, steps: stepsRaw, button = "left", pt = "mouse" }) => {
    const steps = Math.max(1, Math.round(stepsRaw || 24));
    const box = await win.webContents.executeJavaScript(
      `(() => { const el = document.querySelector('.page-shell'); if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height }; })()`,
    );
    if (!box) return "no-page";
    const useCdp = Boolean(ensureDbg());
    // 按下时 buttons 位掩码要和 button 一致（左 1 / 右 2 / 中 4），
    // 否则 Chromium 里的按键状态会错乱，污染后面的步骤（测出来像是产品 bug）。
    const mask = button === "right" ? 2 : button === "middle" ? 4 : 1;
    const raw = (type, x, y, b, btns) =>
      win.webContents.sendInputEvent({ type, x, y, button: b, buttons: btns, clickCount: 1 });
    const cdp = (type, x, y, b, btns) =>
      dbg("Input.dispatchMouseEvent", { type, x, y, button: b, buttons: btns, clickCount: 1, pointerType: pt });
    const press = (x, y) => (useCdp ? cdp("mousePressed", x, y, button, mask) : raw("mouseDown", x, y, button));
    const move = (x, y) => (useCdp ? cdp("mouseMoved", x, y, button, mask) : raw("mouseMove", x, y, button));
    const release = (x, y) => (useCdp ? cdp("mouseReleased", x, y, button, 0) : raw("mouseUp", x, y, button));
    const at = (t) => ({
      x: Math.round(box.left + box.width * (fx + dx * t)),
      y: Math.round(box.top + box.height * (fy + dy * t)),
    });
    const p0 = at(0);
    const viewH = win.getContentSize()[1];
    const viewW = win.getContentSize()[0];
    const outside = [p0, at(1)].some((p) => p.x < 0 || p.y < 0 || p.x > viewW || p.y > viewH - 24);
    if (outside) console.error("警告：拖动坐标超出窗口可视区，这一步的结果不算数");
    // 清空事件探针，用来确认「这次按下真的落在页面事件层上」，
    // 而不是被浮层（色板之类）挡住了却看不出原因。
    await win.webContents.executeJavaScript("window.__ev = []; true");
    await move(p0.x, p0.y);
    await sleep(40);
    await press(p0.x, p0.y);
    await sleep(40);
    for (let i = 1; i <= steps; i += 1) {
      const p = at(i / steps);
      await move(p.x, p.y);
      await sleep(16);
    }
    const p1 = at(1);
    await release(p1.x, p1.y);
    await sleep(realWait);
    const ev = await win.webContents.executeJavaScript(
      "({ down: (window.__ev || []).filter((e) => e.t === 'down').length, move: (window.__ev || []).filter((e) => e.t === 'move').length, up: (window.__ev || []).filter((e) => e.t === 'up').length })",
    );
    return { via: useCdp ? "cdp" : "sendInputEvent", ...ev };
  };

  if (dragSpec) {
    // 形如 "0.16,0.2,0.4,0.1,24"：起点在页面内的比例、位移比例、分几步走。
    const [fx, fy, dx, dy, steps] = dragSpec.split(",").map(Number);
    const via = await drag({ fx, fy, dx, dy, steps, button: dragButton });
    console.log("drag:", dragSpec, JSON.stringify(via));
  }

  if (planFile) {
    const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
    const rows = [];
    for (const step of plan.steps) {
      if (step.tool) await selectTool(step.tool);
      const before = await inkStat();
      const via = await drag(step);
      const after = await inkStat();
      rows.push({
        步骤: step.label || step.tool || "",
        按钮: step.button || "left",
        通道: via.via,
        收到: `down ${via.down} / move ${via.move} / up ${via.up}`,
        新增墨迹像素: after.n - before.n,
        新增笔迹范围: after.box,
      });
    }
    console.log("plan: " + JSON.stringify(rows, null, 1));
  }

  if (realEval) {
    try {
      const code = fs.readFileSync(realEval, "utf8");
      const result = await win.webContents.executeJavaScript(code, true);
      console.log("real-eval:", typeof result === "string" ? result : JSON.stringify(result));
    } catch (err) {
      console.error("real-eval 失败:", err && err.message);
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  if (shot) {
    const image = await win.webContents.capturePage();
    fs.mkdirSync(path.dirname(shot), { recursive: true });
    fs.writeFileSync(shot, image.toPNG());
    console.log("screenshot:", shot);
  }

  // --sample "x,y"：截一屏、把那个点的一个像素读出来（BGRA），用来量「反色到底有没有生效」。
  const sampleSpec = arg("--sample", "");
  if (sampleSpec) {
    const [sx, sy] = sampleSpec.split(",").map(Number);
    const image = await win.webContents.capturePage();
    const one = image.crop({ x: Math.round(sx), y: Math.round(sy), width: 1, height: 1 });
    const bmp = one.toBitmap();
    console.log("sample:", JSON.stringify({ x: sx, y: sy, r: bmp[2], g: bmp[1], b: bmp[0], a: bmp[3] }));
  }

  if (shot || shouldExit) {
    win.destroy();
    app.quit();
  }
});

app.on("window-all-closed", () => app.quit());

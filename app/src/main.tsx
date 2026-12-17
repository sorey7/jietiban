import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installTestBridge } from "./dev/testBridge";
import "./index.css";

// 自动验收通道先挂上再渲染界面：脚本连上的时候不一定已经渲染完，
// 但函数一直在。见 dev/testBridge.ts 开头那段说明。
installTestBridge();

const holder = document.getElementById("root");
if (!holder) throw new Error("找不到 #root");

ReactDOM.createRoot(holder).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

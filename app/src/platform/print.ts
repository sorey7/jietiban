// 打印这一步单独一个文件：查系统登记了哪个动作，再把矢量 PDF 交出去。
// 跟其它文件读写分开放，是因为这里一半的复杂度在「交不出去怎么办」，跟落盘无关。
import { invoke } from "@tauri-apps/api/core";
import { bytesToBase64, isDesktop } from "./files";

/** 打印走哪条路：桌面版交给 Windows 的打印动作，预览版只把 PDF 记下来。 */
export type PrintChannel = "print" | "printto" | "open" | "explorer" | "preview";

/** 交给系统以后的结果；tries 是 ShellExecuteW 的原始返回值，大于 32 才算成功。 */
export interface PrintResult {
  channel: PrintChannel;
  file?: string;
  tries?: Record<string, number>;
}

/** 一个动作在这台机器上有没有被登记；hr 是 AssocQueryStringW 的原始返回值，0 才表示有。 */
export interface PrintVerb {
  verb: string;
  hr: string;
  ok: boolean;
  command: string;
}

export interface PrintVerbs {
  platform: string;
  print: PrintVerb;
  printto: PrintVerb;
  open: PrintVerb;
  shell?: Record<string, number>;
  probeFile?: string;
}

function noVerb(verb: string): PrintVerb {
  return { verb, hr: "", ok: false, command: "" };
}

/**
 * 问系统：这台机器给 .pdf 登记了哪些动作（print / printto / open）。
 * 只查登记表、不启动任何程序，所以打开打印面板时随手问一次没有副作用。
 */
export async function printVerbs(): Promise<PrintVerbs> {
  if (isDesktop()) {
    const raw = await invoke<string>("print_verbs", { probe: false });
    try {
      return JSON.parse(raw) as PrintVerbs;
    } catch {
      // 读不出登记表就当没有打印动作，界面会给「打开并打印」这条明路。
    }
    return { platform: "unknown", print: noVerb("print"), printto: noVerb("printto"), open: noVerb("open") };
  }
  return { platform: "preview", print: noVerb("print"), printto: noVerb("printto"), open: noVerb("open") };
}

/** 预览外壳里最近一次交给打印的那份 PDF 的地址，只在本机检查时用。 */
const lastPrinted = new Map<string, string>();

export function lastPrintedUrl(title: string): string | undefined {
  return lastPrinted.get(title);
}

/**
 * 把一份矢量 PDF 交给系统。
 * 桌面版：Rust 写到临时文件，先试 print、再试 printto，都不行就退回 open
 * （在默认阅读器里打开，请老师按 Ctrl+P）。份数、打印机交给系统对话框。
 * 预览外壳里没有 Rust，只把这份 PDF 记下来，不真的叫打印（否则会弹模态窗口）。
 */
export async function printPdfBytes(bytes: Uint8Array, title: string): Promise<PrintResult> {
  if (isDesktop()) {
    const raw = await invoke<string>("print_pdf", { contents: bytesToBase64(bytes), title });
    return JSON.parse(raw) as PrintResult;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  lastPrinted.set(title, url);
  return { channel: "preview" };
}

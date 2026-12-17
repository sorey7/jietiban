// 打印对话框：先算清「一共有几页、这次要打几页」，再生成矢量 PDF、交给系统。
// 两条路都明摆着：主按钮交给系统打印（系统没登记打印动作时改成「打开并打印」），
// 次按钮走已有的导出，存成 PDF 自己打——这条路不依赖系统登记的动作，成功率高。
import { useEffect, useMemo, useState } from "react";
import { buildPrintPdf, sendPrintPdf, type PrintPdf } from "../pdf/print";
import { currentBytes, currentDoc } from "../pdf/session";
import type { PageObject } from "../objects/types";
import { readImageFile } from "../store/annotationFiles";
import { useDoc } from "../store/doc";
import { printVerbs, type PrintResult, type PrintVerbs } from "../platform/print";
import { inkStyleFromSettings, settingBool, settingText, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { useFeedback } from "./feedback";
import { exportNow } from "./useExport";

/** 系统没登记打印动词时，退回阅读器打开以后要说的那句话。 */
const OPEN_HINT = "系统没登记 PDF 的打印动作，已在阅读器里打开，请按 Ctrl+P 打印；内容是矢量，不会发虚";

function errorText(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

/** 把「交给系统」的结果翻成一句人话。 */
function resultText(result: PrintResult, pages: number): { text: string; tone: "done" | "warn" | "info" } {
  if (result.channel === "print" || result.channel === "printto") {
    return { text: `已把 ${pages} 页交给系统打印，打印机和份数在系统对话框里选。`, tone: "done" };
  }
  if (result.channel === "open") return { text: OPEN_HINT, tone: "warn" };
  if (result.channel === "explorer") {
    return {
      text: "系统没登记 PDF 的打印动作，已让资源管理器打开这份 PDF，请按 Ctrl+P 打印；内容是矢量，不会发虚",
      tone: "warn",
    };
  }
  return { text: `已生成 ${pages} 页矢量内容，预览外壳里没有系统打印，这份 PDF 已经备好。`, tone: "info" };
}

export function PrintDialog() {
  const open = useUi((s) => s.printOpen);
  const close = useUi((s) => s.closePrint);
  const pageCount = useDoc((s) => s.pageCount);
  const order = useDoc((s) => s.pageOrder);
  const ink = useDoc((s) => s.ink);
  const allObjects = useDoc((s) => s.objects);
  const values = useSettings((s) => s.values);
  const setValue = useSettings((s) => s.setValue);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"idle" | "gen" | "send">("idle");
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [failed, setFailed] = useState("");
  const [verbs, setVerbs] = useState<PrintVerbs | null>(null);

  const includeBlank = settingBool(values, "printBlankPages", true);

  const inked = useMemo(() => {
    const list: number[] = [];
    for (let page = 1; page <= pageCount; page++) {
      const key = order[page - 1] ?? page - 1;
      if ((ink[key]?.length ?? 0) > 0) list.push(page);
    }
    return list;
  }, [ink, pageCount, order]);

  const target = includeBlank ? Array.from({ length: pageCount }, (_, i) => i + 1) : inked;

  // 打开面板时问一次系统：这台机器给 PDF 登记了打印动作没有。查登记表而已，没有副作用。
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setVerbs(null);
    setFailed("");
    void printVerbs()
      .then((next) => {
        if (alive) setVerbs(next);
      })
      .catch(() => {
        if (alive) setVerbs({ platform: "unknown", print: { verb: "print", hr: "", ok: false, command: "" }, printto: { verb: "printto", hr: "", ok: false, command: "" }, open: { verb: "open", hr: "", ok: false, command: "" } });
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;

  const canSend = verbs ? verbs.print.ok || verbs.printto.ok : true;
  const sendVerb = verbs?.print.ok ? "print" : verbs?.printto.ok ? "printto" : "none";
  const verbLine = !verbs
    ? "正在看这台机器给 PDF 登记了哪个打印动作……"
    : canSend
      ? `这台机器登记了 PDF 的「${sendVerb === "print" ? "打印" : "打印到指定打印机"}」动作，点下面会弹系统打印对话框，打印机和份数在那儿选。`
      : `这台机器没给 PDF 登记「打印」动作（AssocQueryStringW 返回 ${verbs.print.hr || "读不到"}），点下面会在阅读器里打开这份 PDF，按 Ctrl+P 打印；内容是矢量，不会发虚。`;

  const run = async () => {
    const doc = currentDoc();
    const bytes = currentBytes();
    const docId = useDoc.getState().id;
    if (!doc || !bytes || target.length === 0 || busy) return;
    setBusy(true);
    setFailed("");
    setDone(0);
    setTotal(target.length);
    setStage("gen");

    // 第一段：生成。这一段失败和「交不出去」是两回事，说法也不同。
    const byPage: Record<number, (typeof ink)[number]> = {};
    for (const page of target) byPage[page] = ink[order[page - 1] ?? page - 1] ?? [];
    const objects: Record<number, PageObject[]> = {};
    for (const page of target) {
      const list = allObjects[order[page - 1] ?? page - 1];
      if (list && list.length > 0) objects[page] = list;
    }
    let pdf: PrintPdf;
    try {
      pdf = await buildPrintPdf({
        sourceBytes: bytes,
        pages: target,
        order,
        rotations: useDoc.getState().rotations,
        aliases: useDoc.getState().aliases,
        vRot: useDoc.getState().vRots,
        ink: byPage,
        objects,
        readImage: docId ? (file: string) => readImageFile(docId, file) : undefined,
        style: inkStyleFromSettings(values),
        colorMode: settingText(values, "exportColor", "solid") === "translucent" ? "translucent" : "solid",
        onProgress: (page, all) => {
          setDone(page);
          setTotal(all);
        },
      });
    } catch (err) {
      setFailed(`生成打印内容失败：${errorText(err)}`);
      setBusy(false);
      setStage("idle");
      return;
    }

    // 第二段：交给系统。失败时把 Rust 回来的原文一并说出来，但 PDF 已经生成好了。
    setStage("send");
    try {
      const result = await sendPrintPdf(pdf.bytes, "解题板");
      const message = resultText(result, pdf.pages);
      useFeedback.getState().toast(message.text, message.tone);
      setBusy(false);
      setStage("idle");
      close();
    } catch (err) {
      setFailed(`已生成 ${pdf.pages} 页 PDF，但系统没能接过去：${errorText(err)}`);
      setBusy(false);
      setStage("idle");
    }
  };

  /** 次按钮：走已有的导出，存成 PDF 再自己打，不依赖系统登记的动作。 */
  const exportInstead = async () => {
    close();
    await exportNow();
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">打印</h3>
        <dl className="modal-facts">
          <div>
            <dt>这份文档</dt>
            <dd>共 {pageCount} 页</dd>
          </div>
          <div>
            <dt>这次要打</dt>
            <dd>{target.length} 页</dd>
          </div>
          <div>
            <dt>写过字的</dt>
            <dd>{inked.length} 页</dd>
          </div>
        </dl>
        <label className="modal-check">
          <input
            type="checkbox"
            checked={!includeBlank}
            onChange={(e) => setValue("printBlankPages", !e.target.checked)}
          />
          <span>只打印写过字的页</span>
        </label>
        <p className="modal-hint">
          打印和导出走同一条路：把要打的页排成矢量 PDF 再交给系统打印，字和线都不会发虚。屏幕上反色只影响眼睛，纸上仍是白底黑字。
        </p>
        <p className="modal-hint" data-verb={sendVerb} data-verb-hr={verbs?.print.hr ?? ""}>
          {verbLine}
        </p>
        {busy && (
          <p className="modal-hint" data-progress={`${done}/${total}`} data-stage={stage}>
            {stage === "send" ? `已经生成好 ${total} 页，正在交给系统……` : `正在生成第 ${Math.max(1, done)} 页，共 ${total} 页`}
          </p>
        )}
        {failed && (
          <p className="modal-hint is-warn" data-failed="1">
            {failed}
          </p>
        )}
        <div className="modal-actions">
          <button className="btn" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="btn" disabled={busy || target.length === 0} onClick={() => void exportInstead()}>
            导出 PDF 再打印
          </button>
          <button className="btn is-primary" disabled={busy || target.length === 0} onClick={() => void run()}>
            {target.length === 0 ? "没有写过字的页" : canSend ? "交给系统打印" : "打开并打印"}
          </button>
        </div>
      </div>
    </div>
  );
}

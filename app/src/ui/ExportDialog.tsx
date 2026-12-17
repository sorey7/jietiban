// 导出对话框：只导写过字的页、压缩内嵌图片、导出当前页 PNG、导出批注清单。
// 数字都是真实字节数，「压缩前 → 压缩后」是同一份文档导两次量出来的。
import { useEffect, useMemo, useState } from "react";
import { countEmbeddedImages } from "../pdf/compress";
import { currentBytes } from "../pdf/session";
import { inkedPages } from "../store/pagedata";
import { settingBool, useSettings } from "../store/settings";
import { useUi } from "../store/ui";
import { useDoc } from "../store/doc";
import { bytesText, exportMinutesNow, exportNow, exportPngNow, sizeSentence, type ExportRun } from "./useExport";

type Busy = "idle" | "pdf" | "png" | "txt";

export function ExportDialog() {
  const open = useUi((s) => s.exportOpen);
  const close = useUi((s) => s.closeExport);
  const pageCount = useDoc((s) => s.pageCount);
  const order = useDoc((s) => s.pageOrder);
  const ink = useDoc((s) => s.ink);
  const objects = useDoc((s) => s.objects);
  const values = useSettings((s) => s.values);
  const setValue = useSettings((s) => s.setValue);
  const [busy, setBusy] = useState<Busy>("idle");
  const [run, setRun] = useState<ExportRun | null>(null);
  const [pngLine, setPngLine] = useState("");
  const [txtLine, setTxtLine] = useState("");
  const [images, setImages] = useState<number | null>(null);
  const [format, setFormat] = useState<"txt" | "csv">("txt");

  const onlyInked = settingBool(values, "exportOnlyInked", true);
  const compress = settingBool(values, "exportCompressImages", false);

  const wrote = useMemo(() => inkedPages(order, ink, objects), [order, ink, objects]);

  // 打开时数一数这份 PDF 里有没有内嵌位图，没有就把「压缩」这一项置灰。
  useEffect(() => {
    if (!open) return;
    setRun(null);
    setPngLine("");
    setTxtLine("");
    setImages(null);
    const bytes = currentBytes();
    if (!bytes) return;
    let alive = true;
    void countEmbeddedImages(bytes)
      .then((n) => {
        if (alive) setImages(n);
      })
      .catch(() => {
        if (alive) setImages(0);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;

  const targetPages = onlyInked ? (wrote.length > 0 ? wrote.length : pageCount) : pageCount;
  const allBlank = onlyInked && wrote.length === 0;
  const noImages = images === 0;

  const doPdf = async () => {
    setBusy("pdf");
    const result = await exportNow({ onlyInked, compress });
    setBusy("idle");
    if (result) setRun(result);
  };

  const doPng = async () => {
    setBusy("png");
    const result = await exportPngNow();
    setBusy("idle");
    if (result) setPngLine(`${result.width} × ${result.height} 像素，${bytesText(result.bytes)}`);
  };

  const doList = async () => {
    setBusy("txt");
    const result = await exportMinutesNow(format);
    setBusy("idle");
    if (result) setTxtLine(`共 ${result.rows} 条，写了 ${result.lines} 行`);
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && busy === "idle" && close()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">导出</h3>
        <dl className="modal-facts">
          <div>
            <dt>这份文档</dt>
            <dd>共 {pageCount} 页</dd>
          </div>
          <div>
            <dt>写过字的</dt>
            <dd>{wrote.length} 页</dd>
          </div>
          <div>
            <dt>这次导出</dt>
            <dd data-export-pages={targetPages}>{targetPages} 页</dd>
          </div>
        </dl>

        <label className="modal-check">
          <input
            type="checkbox"
            checked={onlyInked}
            data-check="only-inked"
            onChange={(e) => setValue("exportOnlyInked", e.target.checked)}
          />
          <span>只导出写过字的页（没笔迹也没批注的空白页直接不要）</span>
        </label>

        <label className="modal-check" data-compress-disabled={noImages ? "1" : "0"}>
          <input
            type="checkbox"
            checked={compress}
            disabled={noImages}
            data-check="compress"
            onChange={(e) => setValue("exportCompressImages", e.target.checked)}
          />
          <span title={noImages ? "这份文档里没有内嵌图片，压缩这一项用不上" : "把内嵌照片重采样到 96 dpi 的 JPEG，笔迹和文字仍是矢量"}>
            压缩内嵌图片（重采样到 96 dpi 的 JPEG，笔迹仍是矢量）
          </span>
        </label>
        {images !== null && (
          <p className="modal-hint" data-image-count={images}>
            {noImages
              ? "这份文档里没有内嵌图片，压缩这一项用不上（灰着）。"
              : `这份文档里有 ${images} 张内嵌图片，可以压。`}
          </p>
        )}

        {allBlank && (
          <p className="modal-hint is-warn" data-all-blank="1">
            这份没有任何笔迹，仍然导出全部页？（按「全部页」导出，不会给你一份 0 页的空 PDF）
          </p>
        )}

        {run && (
          <p className="modal-hint" data-export-result="1" data-bytes={run.bytes} data-before={run.beforeBytes}>
            {compress ? `压缩结果：${sizeSentence(run.beforeBytes, run.bytes)}。` : ""}
            导出 {run.pages} 页（原件第 {run.pageNumbers.map((n) => n + 1).join("、")} 页），
            文件 {bytesText(run.bytes)}。
          </p>
        )}
        {pngLine && (
          <p className="modal-hint" data-png-result="1">
            图片存好了：{pngLine}
          </p>
        )}
        {txtLine && (
          <p className="modal-hint" data-list-result="1">
            清单存好了：{txtLine}
          </p>
        )}

        <p className="modal-hint">
          PDF 里的线和字都是矢量的；图片是用 pdfjs 按 2 倍重画的，屏幕上那条工具栏不会被拍进去。
        </p>

        <div className="modal-actions">
          <button className="btn" disabled={busy !== "idle"} onClick={close}>
            关掉
          </button>
          <button className="btn" disabled={busy !== "idle"} data-act="png" onClick={() => void doPng()}>
            {busy === "png" ? "正在画…" : "导出当前页图片"}
          </button>
          <button className="btn" disabled={busy !== "idle"} data-act="list" onClick={() => void doList()}>
            {busy === "txt" ? "正在写…" : "导出批注清单"}
          </button>
          <select
            className="modal-select"
            value={format}
            aria-label="清单格式"
            data-act="format"
            onChange={(e) => setFormat(e.target.value === "csv" ? "csv" : "txt")}
          >
            <option value="txt">文本 .txt</option>
            <option value="csv">表格 .csv</option>
          </select>
          <button className="btn is-primary" disabled={busy !== "idle"} data-act="pdf" onClick={() => void doPdf()}>
            {busy === "pdf" ? "正在生成…" : "导出 PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}

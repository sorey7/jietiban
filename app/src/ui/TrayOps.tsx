// 铅笔栏右段：撤销 / 重做、缩放。原来在顶部工具栏里，第八轮搬到这里，
// 用的还是同一套 store 和同几个 class 名（.zoom-cluster / .zoom-value）。
import { useDoc } from "../store/doc";
import { Icon } from "./icons";
import { redoDepth, redoOnce, undoDepth, undoOnce } from "./historyActions";

export function TrayHistory() {
  const historyTick = useDoc((s) => s.historyTick);

  return (
    <div className="tray-cluster" data-tick={historyTick} title={`共可撤销 ${undoDepth()} 步`}>
      <button type="button" className="btn-icon" onClick={() => undoOnce()} aria-label="撤销" title="撤销（控制键+Z）">
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="btn-icon"
        onClick={() => redoOnce()}
        aria-label="重做"
        title={`重做（控制键+上档键+Z 或 控制键+Y），共 ${redoDepth()} 步`}
      >
        <Icon name="redo" />
      </button>
    </div>
  );
}

export function TrayZoom() {
  const zoom = useDoc((s) => s.zoom);
  const setZoom = useDoc((s) => s.setZoom);
  return (
    <div className="zoom-cluster">
      <button type="button" className="btn-icon" onClick={() => setZoom(zoom / 1.15)} aria-label="缩小">
        <Icon name="zoomOut" />
      </button>
      <button type="button" className="zoom-value" onClick={() => setZoom(100, "free")} title="点一下回到 100%">
        {Math.round(zoom)}%
      </button>
      <button type="button" className="btn-icon" onClick={() => setZoom(zoom * 1.15)} aria-label="放大">
        <Icon name="zoomIn" />
      </button>
      <button type="button" className="btn-icon" onClick={() => setZoom(zoom, "width")} aria-label="适应宽度">
        <Icon name="fitWidth" />
      </button>
      <button type="button" className="btn-icon" onClick={() => setZoom(zoom, "page")} aria-label="适应页面">
        <Icon name="fitPage" />
      </button>
    </div>
  );
}

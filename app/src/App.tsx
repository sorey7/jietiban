// 整个窗口的骨架：只剩「纸 + 底部铅笔栏」。顶部不再有工具栏，
// 所有功能都从铅笔栏最右那个「⋯」进去；缩略图和诊断信息改成浮层，不再挤页面宽度。
import { useCallback, useEffect, useState } from "react";
import { CanvasArea } from "./ui/CanvasArea";
import { OpsBar } from "./ui/OpsBar";
import { EmptyState } from "./ui/EmptyState";
import { Diagnostics } from "./ui/StatusBar";
import { SettingsDrawer } from "./ui/SettingsDrawer";
import { NavPanel } from "./ui/NavPanel";
import { NameDialog } from "./ui/NameDialog";
import { PrintDialog } from "./ui/PrintDialog";
import { ExportDialog } from "./ui/ExportDialog";
import { DocToolsDialog } from "./ui/DocToolsDialog";
import { HistoryDialog } from "./ui/HistoryDialog";
import { FavoritesDialog } from "./ui/FavoritesDialog";
import { BatchPasteDialog } from "./ui/BatchPasteDialog";
import { ObjectMenu } from "./ui/ObjectMenu";
// 右键纸面的页面菜单（S35：复制这一页不带手写、转 90°）。
import { PageMenu } from "./ui/PageMenu";
import { AskSave } from "./ui/AskSave";
import { useCloseGuard } from "./ui/useCloseGuard";
import { useStartupFile } from "./ui/useStartupFile";
import { useWindowDoc } from "./ui/useWindowDoc";
import { PenTray } from "./ui/PenTray";
import { TabBar } from "./ui/TabBar";
import { TitleBar } from "./ui/TitleBar";
import { ObjectTools } from "./ui/ObjectProps";
import { InkTools } from "./ui/InkProps";
import { useSearch } from "./store/search";
import { useBookmarks } from "./store/bookmarks";
import { useFeedback } from "./ui/feedback";
import { useBoot } from "./ui/useBoot";
import { useShortcuts } from "./ui/useShortcuts";
import { useAutoSave } from "./ui/useAutoSave";
import { useDesktopDrop } from "./ui/useDesktopDrop";
import { openFiles } from "./ui/useOpenDoc";
import { filesFromDrop } from "./platform/files";
import { useDoc } from "./store/doc";
import { useUi } from "./store/ui";
import { useFavHover } from "./store/favHover";
import { Icon } from "./ui/icons";
import { APP_NAME } from "./version";

function Toasts() {
  const toasts = useFeedback((s) => s.toasts);
  const dismiss = useFeedback((s) => s.dismiss);
  return (
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`} onClick={() => dismiss(toast.id)}>
          <Icon
            name={toast.tone === "error" ? "close" : toast.tone === "done" ? "check" : "page"}
            size={16}
          />
          <span>{toast.text}</span>
        </div>
      ))}
    </div>
  );
}

function BusyOverlay() {
  const busy = useFeedback((s) => s.busy);
  const detail = useFeedback((s) => s.busyDetail);
  const percent = useFeedback((s) => s.busyPercent);
  if (!busy) return null;
  return (
    <div className="busy-mask">
      <div className="busy-card">
        <div className="busy-title">{busy}</div>
        {detail && <div className="busy-detail">{detail}</div>}
        <div className="busy-bar">
          <span style={{ width: `${percent < 0 ? 30 : Math.min(100, Math.max(2, percent))}%` }} />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  useBoot();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const closeOverlays = useCallback(() => setSettingsOpen(false), []);
  useShortcuts(closeOverlays);
  useAutoSave();
  useCloseGuard();
  useDesktopDrop();
  useStartupFile();
  // 新窗口带 ?doc= 起来时，资料库读好就把那一份打开（S15）。
  useWindowDoc();
  const pageCount = useDoc((s) => s.pageCount);
  const docId = useDoc((s) => s.id);
  const title = useDoc((s) => s.title);
  const diagOpen = useUi((s) => s.diagOpen);

  // 换了一份文档：把它的书签读进来，上一份的搜索高亮清掉。
  // 回到首页（一份都没有）时把书签也清掉，别让面板挂着上一份的条目。
  useEffect(() => {
    // 切文档 / 关文档 ⇒ 收掉收藏夹悬在笔尖那一条（插32）。
    useFavHover.getState().end();
    if (!docId) {
      useBookmarks.getState().clear();
      useSearch.getState().clear();
      return;
    }
    void useBookmarks.getState().load(docId);
    useSearch.getState().clear();
    useUi.getState().openTab("none");
  }, [docId]);

  // 窗口标题跟着文档走：单文档时没有标签条，标题就是唯一的「我在哪份卷子上」。
  // 版本号放在最前面，且只从构建期注入的常量取（version.ts），不在这里写死。
  useEffect(() => {
    document.title = docId && title ? `${APP_NAME} — ${title}` : APP_NAME;
  }, [docId, title]);

  const onDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = await filesFromDrop(event.dataTransfer);
    if (files.length > 0) await openFiles(files);
  };

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => void onDrop(e)}
    >
      {/* 自绘标题栏（插22）：原生那一条已经关掉（decorations:false），
          这里画的是「左上角小箭头 + 点它才滑出的 34px 标题条」。两层都是 fixed，不占布局。 */}
      <TitleBar />
      {/* 开着一份以上文档时，顶上多一条 28px 的标签栏；只有一份时它自己不渲染。 */}
      <TabBar />
      <main className="app-body">
        {pageCount > 0 ? (
          <>
            <CanvasArea />
            {/* 操作栏（S39b）：缩放 / 翻页 / 页码 / 保存 / 「⋯」，贴在屏幕边上（设置里选上·左·右）。
                绝对定位的浮层，不进文档流，所以有没有它纸都一样大。 */}
            <OpsBar onOpenSettings={() => setSettingsOpen(true)} />
            <ObjectTools />
            {/* 选中一笔时的属性条（S29）：改线型、改颜色。和批注的属性条互斥。 */}
            <InkTools />
          </>
        ) : (
          <EmptyState />
        )}
      </main>
      {/* 没有打开文档的首页上不放铅笔栏：那时候没纸可写，一条工具栏只会碍事。 */}
      {docId && <PenTray />}
      {/* 诊断信息默认不显示，要用时从铅笔栏「⋯」里叫出来；关着的时候连那一条小标签都不占地方。 */}
      {diagOpen && <Diagnostics />}
      <SettingsDrawer open={settingsOpen} onClose={closeOverlays} />
      <NavPanel />
      <NameDialog />
      <PrintDialog />
      <ExportDialog />
      <DocToolsDialog />
      <HistoryDialog />
      <FavoritesDialog />
      <BatchPasteDialog />
      <ObjectMenu />
      <PageMenu />
      <AskSave />
      <BusyOverlay />
      <Toasts />
      {dragging && <div className="drop-hint">松开手就可以打开这份 PDF</div>}
    </div>
  );
}

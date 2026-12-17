// 没有打开文档时的首页，以及第一次启动时选资料库的卡片。
// 首页上并排两个同等分量的按钮：「打开文件」和「新建」；置顶过的模板直接排在「新建」下面，
// 点一下就用上次那套参数出纸，不用再进对话框。
import { useState } from "react";
import { useLibrary } from "../store/library";
import { settingNumber, useSettings } from "../store/settings";
import { createNote, lastSpec } from "../note/createNote";
import { describeSpec, readPinned, templateOf, type NoteSpec } from "../note/spec";
import { pickAndOpen } from "./useOpenDoc";
import { RecentCards } from "./RecentCards";
import { NoteDialog } from "./NoteDialog";
import { Icon } from "./icons";

function LibrarySetup() {
  const chooseRoot = useLibrary((s) => s.chooseRoot);
  const status = useLibrary((s) => s.status);
  return (
    <div className="setup-card">
      <h2>先选一个文件夹放文档</h2>
      <p>
        解题板会把文档和批注都存进这个文件夹，不上传到任何地方。默认放在「我的文档\解题板」，也可以改成自己习惯的位置。
      </p>
      <p className="setup-note">换电脑时，把这个文件夹整个拷过去就能继续用。</p>
      <button
        type="button"
        className="btn-primary btn-large"
        disabled={status === "idle"}
        onClick={() => void chooseRoot()}
      >
        {status === "idle" ? "正在准备…" : "选择文件夹"}
      </button>
    </div>
  );
}

/** 置顶的模板：一点就用上次的参数出纸。 */
function PinnedRow() {
  const pinned = readPinned(useSettings((s) => s.values.notePinned));
  const [busy, setBusy] = useState(false);
  if (pinned.length === 0) return null;

  const make = async (spec: NoteSpec) => {
    if (busy) return;
    setBusy(true);
    await createNote(spec);
    setBusy(false);
  };

  return (
    <div className="note-pinned-row">
      <span className="note-pinned-label">置顶模板</span>
      {pinned.map((id) => {
        const spec: NoteSpec = { ...lastSpec(), template: id };
        return (
          <button
            key={id}
            type="button"
            className="note-pinned-chip"
            disabled={busy}
            title={`用上次的参数新建：${describeSpec(spec)}`}
            onClick={() => void make(spec)}
          >
            <Icon name="page" size={14} />
            <span>新建 {templateOf(id).label}</span>
            <span className="note-pinned-spec">{describeSpec(spec)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function EmptyState() {
  const status = useLibrary((s) => s.status);
  const entries = useLibrary((s) => s.entries);
  const root = useLibrary((s) => s.root);
  const recentLimit = settingNumber(useSettings((s) => s.values), "recentLimit", 50);
  const [noteOpen, setNoteOpen] = useState(false);

  return (
    <div className="empty-area">
      {status === "needRoot" ? (
        <LibrarySetup />
      ) : (
        <div className="empty-card">
          <div className="empty-icon">
            <Icon name="page" size={44} />
          </div>
          <p className="empty-text">
            还没有打开文档。点「打开文件」挑一份 PDF，或者点「新建」拿一张空白笔记（横线、方格、康奈尔随便挑）马上写。
          </p>
          <div className="empty-actions">
            <button type="button" className="btn-primary btn-large" onClick={() => void pickAndOpen()}>
              <Icon name="open" size={18} />
              <span>打开文件</span>
            </button>
            <button type="button" className="btn-primary btn-large note-new-btn" onClick={() => setNoteOpen(true)}>
              <Icon name="plus" size={18} />
              <span>新建</span>
            </button>
          </div>
          <PinnedRow />
          <p className="empty-path" title={root}>
            {root ? `资料库：${root}` : "还没有设置资料库"}
          </p>
        </div>
      )}
      {noteOpen && <NoteDialog onClose={() => setNoteOpen(false)} />}
      <section className="recent">
        <h3>最近打开</h3>
        <RecentCards entries={entries} limit={recentLimit} />
      </section>
    </div>
  );
}

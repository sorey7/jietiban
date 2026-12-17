// 新建空白笔记的对话框：选模板 → 设密度、线色、纸色、纸张大小 → 建好直接打开。
// 每个模板右上角那颗星是「置顶」：置顶以后首页「新建」那一排就有它，一点直接出纸。
import { useEffect, useState } from "react";
import { createNote, lastSpec, togglePinned } from "../note/createNote";
import {
  NOTE_DENSITIES,
  NOTE_LINE_COLORS,
  NOTE_PAPERS,
  NOTE_SIZES,
  NOTE_TEMPLATES,
  paperOf,
  readPinned,
  templateOf,
  type NoteSpec,
} from "../note/spec";
import { useSettings } from "../store/settings";

const SIZE_CHOICES = NOTE_SIZES.map((one) => ({ id: one.id, label: one.label }));

export function NoteDialog({ onClose }: { onClose: () => void }) {
  const pinned = readPinned(useSettings((s) => s.values.notePinned));
  const [spec, setSpec] = useState<NoteSpec>(() => lastSpec());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const patch = (part: Partial<NoteSpec>) => setSpec((now) => ({ ...now, ...part }));
  const template = templateOf(spec.template);
  const paper = paperOf(spec);

  const build = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await createNote(spec);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card note-card" role="dialog" aria-modal="true" aria-label="新建空白笔记">
        <h3 className="modal-title">新建一张空白笔记</h3>

        <div className="note-sec">
          <div className="note-sec-title">模板</div>
          <div className="note-templates">
            {NOTE_TEMPLATES.map((one) => {
              const on = spec.template === one.id;
              const star = pinned.includes(one.id);
              return (
                <span key={one.id} className={`note-template ${on ? "is-active" : ""}`} title={one.note}>
                  <button type="button" className="note-template-name" onClick={() => patch({ template: one.id })}>
                    {one.label}
                  </button>
                  <button
                    type="button"
                    className={`note-pin ${star ? "is-on" : ""}`}
                    aria-pressed={star}
                    aria-label={`置顶 ${one.label}`}
                    title={star ? `取消置顶 ${one.label}` : `把 ${one.label} 置顶到首页`}
                    onClick={() => togglePinned(one.id)}
                  >
                    {star ? "★" : "☆"}
                  </button>
                </span>
              );
            })}
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">密度{template.dense ? "" : "（这个模板不跟密度走）"}</div>
          <div className="choice-row">
            {NOTE_DENSITIES.map((mm) => (
              <button
                key={mm}
                type="button"
                className={`choice ${spec.density === mm ? "is-active" : ""}`}
                disabled={!template.dense}
                onClick={() => patch({ density: mm })}
              >
                {mm}mm
              </button>
            ))}
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">线的颜色</div>
          <div className="note-colors">
            {NOTE_LINE_COLORS.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`note-color ${spec.line === hex ? "is-active" : ""}`}
                style={{ background: hex }}
                title={hex}
                aria-label={`线的颜色 ${hex}`}
                onClick={() => patch({ line: hex })}
              />
            ))}
            <input
              type="color"
              className="note-color-pick"
              value={spec.line}
              aria-label="自己挑线的颜色"
              onChange={(e) => patch({ line: e.target.value })}
            />
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">纸张底色</div>
          <div className="note-colors">
            {NOTE_PAPERS.map((one) => (
              <button
                key={one.value}
                type="button"
                className={`note-color note-paper ${spec.paper === one.value ? "is-active" : ""}`}
                style={{ background: one.value }}
                title={one.label}
                aria-label={`纸色 ${one.label}`}
                onClick={() => patch({ paper: one.value })}
              />
            ))}
            <input
              type="color"
              className="note-color-pick"
              value={spec.paper}
              aria-label="自己调纸的颜色"
              onChange={(e) => patch({ paper: e.target.value })}
            />
          </div>
        </div>

        <div className="note-sec">
          <div className="note-sec-title">纸张大小</div>
          <div className="note-sizes">
            <div className="choice-row">
              {SIZE_CHOICES.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  className={`choice ${spec.size === one.id ? "is-active" : ""}`}
                  onClick={() => patch({ size: one.id })}
                >
                  {one.label}
                </button>
              ))}
            </div>
            <div className="note-orient">
              {spec.size === "custom" && (
                <>
                  <input
                    className="nav-input note-mm"
                    type="number"
                    min={50}
                    max={2000}
                    value={spec.width}
                    aria-label="纸宽毫米"
                    onChange={(e) => patch({ width: Number(e.target.value) || 210 })}
                  />
                  <span className="note-mm-x">×</span>
                  <input
                    className="nav-input note-mm"
                    type="number"
                    min={50}
                    max={2000}
                    value={spec.height}
                    aria-label="纸高毫米"
                    onChange={(e) => patch({ height: Number(e.target.value) || 297 })}
                  />
                  <span className="note-mm-x">mm</span>
                </>
              )}
              <button
                type="button"
                className={`choice ${spec.landscape ? "is-active" : ""}`}
                onClick={() => patch({ landscape: !spec.landscape })}
              >
                {spec.landscape ? "横向" : "纵向"}
              </button>
              <span className="note-money">
                {paper.width}×{paper.height}mm
              </span>
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn is-primary" onClick={() => void build()} disabled={busy}>
            {busy ? "正在建…" : "建好就打开"}
          </button>
        </div>
      </div>
    </div>
  );
}

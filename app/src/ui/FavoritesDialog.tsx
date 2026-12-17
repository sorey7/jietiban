// 标注收藏夹（功能 32 / 插32）：左边分组、右边预览缩略图网格，上面能按名字搜。
// 点一张预览卡 = 关弹窗 + 这条收藏悬在笔尖（FavGhostLayer），再点纸面左上角落在指针处放下。
// 弹窗底部勾选「连续放置」：不勾 = 放完恢复原工具（默认）；勾上存 localStorage，重开仍生效。
import { useEffect, useMemo, useState } from "react";
import { useDoc } from "../store/doc";
import { useFavorites, DEFAULT_GROUP } from "../store/favorites";
import { useFavHover } from "../store/favHover";
import { useUi } from "../store/ui";
import { groupStrokes } from "../store/favshape";
import { useFeedback } from "./feedback";
import type { FavItem } from "../store/favshape";
import { FavThumb, forgetThumb } from "./FavThumb";

const KIND_LABEL: Record<string, string> = {
  stroke: "手写",
  text: "文本框",
  note: "便签",
  callout: "引线",
  shape: "形状",
  image: "图片",
  mark: "高亮",
  stamp: "图章",
};

export function FavoritesDialog() {
  const open = useUi((s) => s.favoritesOpen);
  const close = useUi((s) => s.closeFavorites);
  const groups = useFavorites((s) => s.groups);
  const items = useFavorites((s) => s.items);
  const message = useFavorites((s) => s.message);
  const load = useFavorites((s) => s.load);
  const toast = useFeedback((s) => s.toast);
  const docId = useDoc((s) => s.id);
  const currentPage = useDoc((s) => s.currentPage);
  const ink = useDoc((s) => s.ink);
  const pageKey = useDoc((s) => s.pageKeyAt);
  const inkGroup = useUi((s) => s.inkGroup);
  const keep = useFavHover((s) => s.keep);
  const setKeep = useFavHover((s) => s.setKeep);

  const [group, setGroup] = useState<string>(DEFAULT_GROUP);
  const [search, setSearch] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmGroup, setConfirmGroup] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const shown = useMemo(() => {
    const word = search.trim();
    return items.filter((one) => {
      const inGroup = group === "全部" ? true : one.group === group;
      const hit = !word || one.name.includes(word) || (KIND_LABEL[one.kind] ?? "").includes(word);
      return inGroup && hit;
    });
  }, [items, group, search]);

  // 这一页的手写按「外框挨着」聚成小组（S28-实现1）：以前只列最后 6 笔，
  // 一页板书 40 笔时第 3 笔那行公式根本没入口，先擦掉后面 37 笔才能收藏。
  const pageStrokeKey = pageKey(currentPage - 1);
  const candidates = useMemo(() => groupStrokes(ink[pageStrokeKey] ?? []), [ink, pageStrokeKey]);
  /** 套索正圈着这一页的一片 —— 优先给「存选中的这一片」，别让他去列表里对号。 */
  const picked = inkGroup && inkGroup.page === pageStrokeKey ? inkGroup.ids : null;
  const pickedStrokes = useMemo(() => {
    if (!picked || picked.length === 0) return [];
    const ids = new Set(picked);
    return (ink[pageStrokeKey] ?? []).filter((one) => ids.has(one.id));
  }, [picked, ink, pageStrokeKey]);

  if (!open) return null;

  /** 点预览卡：关弹窗 + 这条悬在笔尖（条目已经被删掉就不进悬停）。 */
  const pick = (item: FavItem) => {
    const live = useFavorites.getState().items.some((one) => one.id === item.id);
    if (!live) return;
    close();
    useFavHover.getState().start(item.id);
    toast(`「${item.name}」悬在笔尖了：点纸面左上角落下，Esc / 右键取消。`, "done");
  };

  const removeItem = async (item: FavItem) => {
    if (confirmId !== item.id) {
      setConfirmId(item.id);
      return;
    }
    setConfirmId(null);
    forgetThumb(item.id);
    await useFavorites.getState().remove(item.id);
    toast("收藏删掉了，纸上已经放过的那些没动。", "done");
  };

  const countOf = (name: string) => items.filter((one) => one.group === name).length;

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal-card tool-modal fav-modal" role="dialog" aria-modal="true">
        <h3 className="modal-title">标注收藏夹</h3>
        <div className="tool-body">
          <div className="tool-row">
            <input
              className="tool-input"
              value={search}
              placeholder="按名字搜收藏…"
              data-fav-search="1"
              onChange={(e) => setSearch(e.target.value)}
            />
            <input
              className="tool-input"
              style={{ flex: "0 0 160px" }}
              value={draft}
              placeholder="新分组名"
              data-fav-draft="1"
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              className="btn"
              data-act="add-group"
              onClick={async () => {
                const ok = await useFavorites.getState().addGroup(draft);
                if (ok) {
                  setGroup(draft.trim());
                  setDraft("");
                } else toast(useFavorites.getState().message, "warn");
              }}
            >
              新建分组
            </button>
          </div>

          <label className="fav-keep-row">
            <input
              type="checkbox"
              data-fav-keep="1"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
            />
            <span>
              连续放置：放下后对象继续悬在笔尖，不自动恢复原来的工具（不勾 = 放完就回到操作前的工具）
            </span>
          </label>

          <div className="fav-split">
            <div className="fav-groups">
              <button
                type="button"
                className={`fav-group${group === "全部" ? " is-on" : ""}`}
                data-fav-group="全部"
                onClick={() => setGroup("全部")}
              >
                全部 <span className="fav-count">{items.length}</span>
              </button>
              {groups.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`fav-group${group === name ? " is-on" : ""}`}
                  data-fav-group={name}
                  onClick={() => setGroup(name)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setConfirmGroup(name);
                  }}
                >
                  {name} <span className="fav-count">{countOf(name)}</span>
                </button>
              ))}
              <div className="tool-row" style={{ marginTop: 6 }}>
                {group !== "全部" && (
                  <>
                    <button
                      className="btn"
                      data-act="rename-group"
                      onClick={async () => {
                        if (renaming !== group) {
                          setRenaming(group);
                          setDraft(group);
                          return;
                        }
                        const ok = await useFavorites.getState().renameGroup(group, draft);
                        if (ok) {
                          setGroup(draft.trim());
                          setRenaming(null);
                        } else toast(useFavorites.getState().message, "warn");
                      }}
                    >
                      {renaming === group ? "存这个新名字" : "改名"}
                    </button>
                    <button
                      className="btn"
                      data-act="remove-group"
                      onClick={async () => {
                        if (confirmGroup !== group) {
                          setConfirmGroup(group);
                          return;
                        }
                        setConfirmGroup(null);
                        await useFavorites.getState().removeGroup(group);
                        setGroup(DEFAULT_GROUP);
                        toast("分组删掉了，里面的收藏移到默认分组。", "done");
                      }}
                    >
                      {confirmGroup === group ? "真的删掉？" : "删分组"}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="fav-items">
              {shown.length === 0 && (
                <div className="fav-empty">这里还没有收藏。在纸上的笔记、形状、图片或批注上点右键，选「添加进收藏夹」。</div>
              )}
              {shown.length > 0 && (
                <div className="fav-grid" data-fav-grid="1">
                  {shown.map((item) => (
                    <div
                      key={item.id}
                      className="fav-card"
                      data-fav-id={item.id}
                      data-fav-card="1"
                      role="button"
                      tabIndex={0}
                      title={`点一下：悬在笔尖；再点纸面左上角落下。${item.name}`}
                      onClick={() => pick(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pick(item);
                        }
                      }}
                    >
                      <div className="fav-thumb">
                        <FavThumb item={item} />
                      </div>
                      <div className="fav-card-meta">
                        <span className="fav-kind">{KIND_LABEL[item.kind] ?? item.kind}</span>
                        <span className="fav-name" title={item.name}>
                          {item.name}
                        </span>
                      </div>
                      <div className="fav-card-foot">
                        <span className="fav-count">
                          {Math.round(item.box.w)}×{Math.round(item.box.h)}
                        </span>
                        <div className="fav-card-btns" onClick={(e) => e.stopPropagation()}>
                          <select
                            className="fav-move"
                            data-act="move"
                            title="改分组"
                            aria-label="改分组"
                            value={item.group}
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                            onKeyDown={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              e.stopPropagation();
                              void useFavorites.getState().moveTo(item.id, e.target.value);
                            }}
                          >
                            {[...new Set([item.group, ...groups])].map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-mini"
                            data-act="remove"
                            onClick={(e) => {
                              e.stopPropagation();
                              void removeItem(item);
                            }}
                          >
                            {confirmId === item.id ? "真的删掉？" : "删掉"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <p className="tool-hint">
            {docId
              ? `当前是第 ${currentPage} 页。点一张预览卡，那条收藏就悬在笔尖；再点纸面，左上角落在你点的位置。下面是这一页的手写，按位置聚成了几组，点一组就连粗细颜色线型一起收进收藏夹。`
              : "先打开一份文档，收藏才能放到纸上。"}
          </p>
          <div className="tool-row">
            {pickedStrokes.length > 0 && (
              <button
                className="btn is-primary"
                data-act="save-selected"
                onClick={async () => {
                  const saved = await useFavorites
                    .getState()
                    .addStrokes(pickedStrokes, group === "全部" ? DEFAULT_GROUP : group);
                  if (saved) {
                    useUi.getState().selectInkGroup(null, null);
                    toast(`「${saved.name}」存进收藏夹了。`, "done");
                  }
                }}
              >
                存选中的这一片（{pickedStrokes.length} 笔）
              </button>
            )}
            {pickedStrokes.length === 0 && candidates.length === 0 && (
              <span className="tool-hint">这一页还没有手写。</span>
            )}
            {pickedStrokes.length === 0 &&
              candidates.map((list, index) => (
                <button
                  key={list[0]?.id ?? index}
                  className="btn"
                  data-stroke-save={index}
                  data-group-ids={list.map((one) => one.id).join(",")}
                  data-group-n={list.length}
                  onClick={async () => {
                    const saved = await useFavorites
                      .getState()
                      .addStrokes(list, group === "全部" ? DEFAULT_GROUP : group);
                    if (saved) toast(`「${saved.name}」存进收藏夹了。`, "done");
                  }}
                >
                  {list.length === 1
                    ? `存这一笔（${list[0].points.length} 点）`
                    : `存这一组（${list.length} 笔）`}
                </button>
              ))}
          </div>

          {message && <p className="tool-hint" data-fav-msg="1">{message}</p>}
        </div>

        <div className="modal-actions">
          <button className="btn" onClick={close}>
            关掉
          </button>
        </div>
      </div>
    </div>
  );
}

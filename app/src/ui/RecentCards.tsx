// 首页的「最近打开」卡片：缩略图、页数、最后修改时间，还能改名、删除记录、按时间或名称排序。
// 缩略图读的是资料库里现成的 `缩略图/第1页.png`，没有就显示灰块，不会卡住首页。
import { useEffect, useMemo, useState } from "react";
import { thumbnailUrl } from "../store/annotationFiles";
import { useLibrary, type LibraryEntry } from "../store/library";
import { useFeedback } from "./feedback";
import { Icon } from "./icons";
import { openFromLibrary } from "./useOpenDoc";

type SortMode = "time" | "name";

const SORT_KEY = "jietiban.recentSort";
/** 筛选态存这儿：不进 settings schema（那里每加一项就欠一条说明文案，11-24 夜1 被坑过）。 */
const FILTER_KEY = "jietiban.recentTags";

/** 一条文档最多几个标签、单个标签最多几个字。超了不提交、给提示，不静默截断。 */
const TAG_MAX_COUNT = 8;
const TAG_MAX_LEN = 8;
/** 弹窗里「资料库里已有的标签」最多列几个（按出现次数降序）。 */
const TAG_POOL = 12;

function readSort(): SortMode {
  const raw = localStorage.getItem(SORT_KEY);
  return raw === "name" ? "name" : "time";
}

/** 上次选中的筛选标签。坏了（不是数组 / 元素不是字符串）就当没选，不让首页被一条脏数据卡住。 */
function readFilter(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FILTER_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.map((t) => String(t).trim()).filter(Boolean).slice(0, 64);
  } catch {
    return [];
  }
}

/** 一个输入框里可能写了好几个：半角逗号、全角逗号、顿号都当分隔（他的书写习惯）。 */
function splitTags(raw: string): string[] {
  return raw
    .split(/[,，、]/)
    .map((t) => t.replace(/[\u3000\s]+/g, " ").trim())
    .filter(Boolean);
}

/** 按「字」数：中文一个算一个，emoji 也算一个。 */
function tagLen(t: string): number {
  return Array.from(t).length;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function RecentCards({ entries, limit }: { entries: LibraryEntry[]; limit: number }) {
  const [sort, setSort] = useState<SortMode>(readSort);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [renaming, setRenaming] = useState<LibraryEntry | null>(null);
  const [deleting, setDeleting] = useState<LibraryEntry | null>(null);
  const [tagging, setTagging] = useState<LibraryEntry | null>(null);
  // 「再看 N 份」已展开几档。只在本次会话里记，不落盘 —— 免得下次开机首页一下铺 200 张卡。
  const [extra, setExtra] = useState(0);
  // 选中的筛选标签（多选 = 并集）与标签条的「更多」展开档数。
  const [filter, setFilter] = useState<string[]>(readFilter);
  const [poolExtra, setPoolExtra] = useState(0);

  const perBatch = Math.max(1, limit);

  /** 标签池：全库汇总（不单独存标签表）—— 最后一份带某标签的文档删掉，这个标签自然消失。 */
  const poolAll = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of entries) for (const t of e.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hans-CN"))
      .map(([tag, n]) => ({ tag, n }));
  }, [entries]);

  /** 弹窗里给建议用的前 12 个（班1 的既有行为，不动）。 */
  const pool = useMemo(() => poolAll.slice(0, TAG_POOL).map((p) => p.tag), [poolAll]);

  /** 筛选条先显示前 12 个，点「更多」再往外放。 */
  const poolShown = useMemo(() => poolAll.slice(0, TAG_POOL * (1 + poolExtra)), [poolAll, poolExtra]);

  /**
   * 选中但库里已经没有的标签要剔掉（边7：删掉最后一份带某标签的文档，筛选条里该标签消失）。
   * 剔完就落盘，下次开机不会带着一个永远筛空的条件。
   */
  const effectiveFilter = useMemo(() => {
    if (poolAll.length === 0) return filter;
    const alive = new Set(poolAll.map((p) => p.tag));
    return filter.filter((t) => alive.has(t));
  }, [filter, poolAll]);

  useEffect(() => {
    if (poolAll.length === 0) return;
    if (effectiveFilter.length === filter.length) return;
    setFilter(effectiveFilter);
    localStorage.setItem(FILTER_KEY, JSON.stringify(effectiveFilter));
  }, [effectiveFilter, filter, poolAll]);

  /** 先筛后排：筛选只决定「哪些进来」，不影响排序规则；调换顺序会让分页先切走再筛，筛不满一屏。 */
  const sorted = useMemo(() => {
    const list =
      effectiveFilter.length === 0
        ? entries.slice()
        : entries.filter((e) => {
            const mine = e.tags ?? [];
            return effectiveFilter.some((t) => mine.includes(t)); // 并集：满足任一即显示
          });
    if (sort === "name") list.sort((a, b) => a.fileName.localeCompare(b.fileName, "zh-Hans-CN"));
    else list.sort((a, b) => b.modifiedAt - a.modifiedAt);
    return list;
  }, [entries, sort, effectiveFilter]);

  const shown = useMemo(
    () => sorted.slice(0, Math.min(sorted.length, perBatch * (1 + extra))),
    [sorted, perBatch, extra],
  );
  const remain = sorted.length - shown.length;

  const persistFilter = (next: string[]) => {
    setFilter(next);
    setExtra(0);
    localStorage.setItem(FILTER_KEY, JSON.stringify(next));
  };

  const toggleTag = (tag: string) =>
    persistFilter(
      effectiveFilter.includes(tag) ? effectiveFilter.filter((t) => t !== tag) : [...effectiveFilter, tag],
    );

  useEffect(() => {
    let alive = true;
    void (async () => {
      const next: Record<string, string | null> = {};
      for (const entry of shown) {
        next[entry.id] = await thumbnailUrl(entry.id);
      }
      if (alive) setThumbs((prev) => ({ ...prev, ...next }));
    })();
    return () => {
      alive = false;
    };
  }, [shown]);

  const pickSort = (mode: SortMode) => {
    setSort(mode);
    localStorage.setItem(SORT_KEY, mode);
  };

  if (entries.length === 0) {
    return <p className="recent-empty">还没有打开过文档。第一份卷子打开以后，会出现在这里。</p>;
  }

  return (
    <>
      {/* 筛选条：标签池空的时候整条不出现（不留一条空白条占位置）。 */}
      {poolAll.length > 0 && (
        <div
          className="recent-filter"
          data-filter={effectiveFilter.join(",")}
          data-pool={poolAll.length}
          data-pool-shown={poolShown.length}
        >
          <button
            type="button"
            className={`chip ${effectiveFilter.length === 0 ? "is-active" : ""}`}
            data-filter-all="1"
            onClick={() => persistFilter([])}
          >
            全部
          </button>
          {poolShown.map((p) => (
            <button
              key={p.tag}
              type="button"
              className={`chip recent-filter-tag ${effectiveFilter.includes(p.tag) ? "is-active" : ""}`}
              data-filter-tag={p.tag}
              data-count={p.n}
              onClick={() => toggleTag(p.tag)}
            >
              {p.tag}
              <span className="recent-filter-n">{p.n}</span>
            </button>
          ))}
          {poolShown.length < poolAll.length && (
            <button
              type="button"
              className="chip recent-filter-more"
              onClick={() => setPoolExtra((n) => n + 1)}
            >
              更多（还有 {poolAll.length - poolShown.length} 个）
            </button>
          )}
        </div>
      )}
      <div className="recent-sort" data-sort={sort}>
        <button type="button" className={`chip ${sort === "time" ? "is-active" : ""}`} onClick={() => pickSort("time")}>
          按时间
        </button>
        <button type="button" className={`chip ${sort === "name" ? "is-active" : ""}`} onClick={() => pickSort("name")}>
          按名称
        </button>
        <span className="recent-meta">
          {effectiveFilter.length > 0
            ? `共 ${entries.length} 份，筛出 ${sorted.length} 份，这里显示 ${shown.length} 份`
            : `共 ${entries.length} 份，这里显示 ${shown.length} 份`}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="recent-empty recent-empty-filter" data-empty-filter="1">
          没有带「{effectiveFilter.join("」或「")}」的文档。
          <button type="button" className="btn recent-filter-reset" onClick={() => persistFilter([])}>
            看全部
          </button>
        </p>
      ) : (
        <ul
          className="recent-cards"
          data-shown={shown.length}
          data-total={entries.length}
          data-matched={sorted.length}
        >
        {shown.map((entry) => (
          <li key={entry.id} className="recent-card" data-id={entry.id} data-sort-name={entry.fileName}>
            {/* 整张卡片（除了「标签」「改名」「删除」）都能点开，不再只靠缩略图。 */}
            <button
              type="button"
              className="recent-open"
              onClick={() => void openFromLibrary(entry)}
              title={`打开「${entry.fileName}」`}
            >
              <span className="recent-thumb">
                {thumbs[entry.id] ? (
                  <img src={thumbs[entry.id] ?? ""} alt={`${entry.fileName} 的第一页`} />
                ) : (
                  <span className="recent-thumb-empty">还没有缩略图</span>
                )}
              </span>
              <span className="recent-name" title={entry.fileName}>
                {entry.fileName}
              </span>
              {/* 标签跟着这条文档自己走（不是按列表下标取），排过序也不会串。 */}
              {(entry.tags ?? []).length > 0 && (
                <span className="recent-tags" data-count={(entry.tags ?? []).length}>
                  {(entry.tags ?? []).map((t) => (
                    <span key={t} className="recent-tag" data-tag={t}>
                      {t}
                    </span>
                  ))}
                </span>
              )}
              <span className="recent-meta">
                {entry.pageCount} 页 · {formatTime(entry.modifiedAt)}
              </span>
            </button>
            <div className="recent-actions">
              {/* 不能塞进卡片主体：那是 <button>，按钮套按钮 HTML 非法、点击会穿透（S35 踩过）。 */}
              <button type="button" data-act="tag" onClick={() => setTagging(entry)}>
                标签
              </button>
              <button type="button" onClick={() => setRenaming(entry)}>
                改名
              </button>
              <button type="button" onClick={() => setDeleting(entry)}>
                删除
              </button>
            </div>
          </li>
        ))}
        </ul>
      )}
      {remain > 0 && (
        <div className="recent-more-row">
          <button type="button" className="btn recent-more" onClick={() => setExtra((n) => n + 1)}>
            {remain > perBatch ? `再看 ${perBatch} 份（还有 ${remain} 份）` : `显示剩下的 ${remain} 份`}
          </button>
        </div>
      )}
      {tagging && <TagEditor entry={tagging} pool={pool} onClose={() => setTagging(null)} />}
      {renaming && <RenameCard entry={renaming} onClose={() => setRenaming(null)} />}
      {deleting && <DeleteCard entry={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

/**
 * 打标签的小弹窗。
 * 只在「确定」时写一次盘（不边打边写，免得连敲 8 个标签就重写 8 次 library.json）。
 */
function TagEditor({ entry, pool, onClose }: { entry: LibraryEntry; pool: string[]; onClose: () => void }) {
  const [draft, setDraft] = useState<string[]>(entry.tags ?? []);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const setTags = useLibrary((s) => s.setTags);
  const feedback = useFeedback.getState();

  const add = (raw: string) => {
    const parts = splitTags(raw);
    if (parts.length === 0) {
      setError("");
      return;
    }
    const next = draft.slice();
    let problem = "";
    for (const t of parts) {
      if (tagLen(t) > TAG_MAX_LEN) {
        problem = `「${t}」超过 ${TAG_MAX_LEN} 个字，没加上。`;
        continue;
      }
      if (next.includes(t)) continue;
      if (next.length >= TAG_MAX_COUNT) {
        problem = `一条文档最多 ${TAG_MAX_COUNT} 个标签，后面的没加上。`;
        break;
      }
      next.push(t);
    }
    setDraft(next);
    setError(problem);
  };

  const suggestions = pool.filter((t) => !draft.includes(t));

  const submit = async () => {
    await setTags(entry.id, draft);
    feedback.toast(draft.length > 0 ? `标签存好了：${draft.join("、")}` : "标签清空了，文档本身没动。", "done");
    onClose();
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card tag-editor" role="dialog" aria-modal="true">
        <h3 className="modal-title">给「{entry.fileName}」打标签</h3>
        <div className="tag-draft" data-count={draft.length}>
          {draft.length === 0 ? (
            <span className="tag-draft-empty">还没有标签</span>
          ) : (
            draft.map((t) => (
              <span key={t} className="tag-draft-item" data-tag={t}>
                {t}
                <button
                  type="button"
                  aria-label={`删掉标签 ${t}`}
                  onClick={() => {
                    setDraft(draft.filter((x) => x !== t));
                    setError("");
                  }}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <input
          className="nav-input tag-input"
          autoFocus
          value={input}
          placeholder="打一个标签，回车加上（用逗号可以一次写几个）"
          onChange={(e) => {
            setInput(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              add(input);
              setInput("");
            }
            if (e.key === "Escape") onClose();
          }}
        />
        <p className="tag-error" data-error={error ? "1" : "0"}>
          {error}
        </p>
        {suggestions.length > 0 && (
          <>
            <p className="modal-hint">资料库里已经有的标签，点一下加上：</p>
            <div className="tag-suggest">
              {suggestions.map((t) => (
                <button key={t} type="button" className="tag-suggest-item" onClick={() => add(t)}>
                  {t}
                </button>
              ))}
            </div>
          </>
        )}
        <p className="modal-hint">
          标签只记在资料库目录里，不改 PDF、不进撤销栈，也不影响「最近打开」的顺序。最多 {TAG_MAX_COUNT} 个，
          每个不超过 {TAG_MAX_LEN} 个字。
        </p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn is-primary tag-add" onClick={() => void submit()}>
            确定
          </button>
        </div>
      </div>
    </div>
  );
}

function RenameCard({ entry, onClose }: { entry: LibraryEntry; onClose: () => void }) {
  const [name, setName] = useState(entry.fileName.replace(/\.pdf$/i, ""));
  const renameEntry = useLibrary((s) => s.renameEntry);
  const feedback = useFeedback.getState();

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    await renameEntry(entry.id, /\.pdf$/i.test(trimmed) ? trimmed : `${trimmed}.pdf`);
    feedback.toast(`名字改成「${trimmed}」了，原文件没动。`, "done");
    onClose();
  };

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">改个名字</h3>
        <input
          className="nav-input"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void submit();
            if (e.key === "Escape") onClose();
          }}
        />
        <p className="modal-hint">只改资料库里显示的名字和列表里的记录，磁盘上的 PDF 文件本身不改名。</p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn is-primary" onClick={() => void submit()}>
            改名
          </button>
        </div>
      </div>
    </div>
  );
}

function DeleteCard({ entry, onClose }: { entry: LibraryEntry; onClose: () => void }) {
  const removeEntry = useLibrary((s) => s.removeEntry);
  const feedback = useFeedback.getState();

  return (
    <div className="modal-mask" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true">
        <h3 className="modal-title">删掉这条记录？</h3>
        <p className="modal-hint">
          「{entry.fileName}」会从最近打开里消失。只删这条记录，不删文件——磁盘上的 PDF 和批注都还在原处。
        </p>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>
            再想想
          </button>
          <button
            className="btn is-primary"
            onClick={() => {
              void removeEntry(entry.id);
              feedback.toast("那一条记录删掉了，磁盘上的文件还在。", "done");
              onClose();
            }}
          >
            删掉记录
          </button>
        </div>
      </div>
    </div>
  );
}

/** 卡片右上角的小图标，保留旧列表用的那个「页」图标语义。 */
export function CardIcon() {
  return <Icon name="page" size={16} />;
}

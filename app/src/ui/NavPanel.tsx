// 左边那块面板：书签、目录、搜索三页共用同一个抽屉，标题那排是三个页签。
import { BookmarkPanel } from "./BookmarkPanel";
import { OutlinePanel } from "./OutlinePanel";
import { SearchPanel } from "./SearchPanel";
import { Icon, type IconName } from "./icons";
import { useUi, type NavTab } from "../store/ui";

const TABS: { id: Exclude<NavTab, "none">; label: string; icon: IconName }[] = [
  { id: "bookmark", label: "书签", icon: "bookmark" },
  { id: "outline", label: "目录", icon: "list" },
  { id: "search", label: "搜索", icon: "search" },
];

export function NavPanel() {
  const tab = useUi((s) => s.tab);
  const openTab = useUi((s) => s.openTab);
  const close = useUi((s) => s.toggleTab);
  if (tab === "none") return null;
  return (
    <aside className="nav-panel" role="complementary">
      <header className="nav-head">
        <div className="nav-tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={item.id === tab ? "nav-tab is-on" : "nav-tab"}
              onClick={() => openTab(item.id)}
            >
              <Icon name={item.icon} size={15} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        <button className="nav-close" title="收起面板" onClick={() => close(tab)}>
          <Icon name="close" size={16} />
        </button>
      </header>
      {tab === "bookmark" && <BookmarkPanel />}
      {tab === "outline" && <OutlinePanel />}
      {tab === "search" && <SearchPanel />}
    </aside>
  );
}

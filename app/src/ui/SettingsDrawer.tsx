// 设置面板：从右边滑出来，六组，需求写了四十二项。
// 只画背后真有代码的项；还没做的那几项在底部用一行灰字说明随后续功能开放。
import { useMemo, useState } from "react";
import { PENDING_COUNT, SETTING_COUNT, SETTING_GROUPS, visibleItems } from "../store/settingsSchema";
import { useSettings } from "../store/settings";
import { SettingRow } from "./SettingRow";
import { Icon } from "./icons";
import { ABOUT_LINE, APP_NAME } from "../version";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function SettingsDrawer({ open, onClose }: Props) {
  const [activeGroup, setActiveGroup] = useState(0);
  const reset = useSettings((s) => s.reset);
  const groups = useMemo(() => SETTING_GROUPS.map((g) => ({ ...g, items: visibleItems(g) })), []);

  if (!open) return null;

  return (
    <div className="drawer-mask" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <div>
            <h2>设置</h2>
            <p>一共 {SETTING_COUNT} 项，改完立刻生效，不用点确定。</p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="关闭">
            <Icon name="close" />
          </button>
        </header>
        <div className="drawer-body">
          <nav className="drawer-nav">
            {groups.map((group, index) => (
              <button
                key={group.title}
                type="button"
                className={`drawer-nav-item ${index === activeGroup ? "is-active" : ""}`}
                onClick={() => setActiveGroup(index)}
              >
                {group.title}
                <span>{group.items.length}</span>
              </button>
            ))}
          </nav>
          <div className="drawer-groups">
            {groups.map((group, index) => (
              <section key={group.title} hidden={index !== activeGroup}>
                <h3 className="group-title">{group.title}</h3>
                {group.items.map((item) => (
                  <SettingRow key={item.key} item={item} />
                ))}
              </section>
            ))}
            {PENDING_COUNT > 0 && (
              <p className="drawer-pending" data-pending={PENDING_COUNT}>
                还有 {PENDING_COUNT} 项设置会随后续功能开放
              </p>
            )}
          </div>
        </div>
        {/* 关于：钉在设置面板底部，不用滚到最后才看得见。
            版本号与构建日期都来自构建期注入（src/version.ts），不在这里写死。 */}
        <div className="drawer-about" data-about="1">
          <span className="drawer-about-tag">关于</span>
          <strong>{APP_NAME}</strong>
          <span className="drawer-about-line">{ABOUT_LINE}</span>
          <span className="drawer-about-note">离线批注，只存本机</span>
        </div>
        <footer className="drawer-foot">
          <span>设置会自动存进资料库，不用手动保存。</span>
          <button type="button" className="btn-ghost" onClick={reset}>
            恢复默认设置
          </button>
        </footer>
      </div>
    </div>
  );
}

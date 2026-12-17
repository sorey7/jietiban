// 收藏夹「悬在笔尖」（插32）：点预览后对象跟着指针走，点纸面才放下。
// 只放界面状态：不写文档、不进 笔迹.json、不进撤销栈、不触发 dirty。
// 「连续放置」勾选存 localStorage（jietiban.favKeep），重开程序仍生效；默认不勾 = 放完恢复原工具。
import { create } from "zustand";

const KEEP_KEY = "jietiban.favKeep";

function readKeep(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) === "1";
  } catch {
    return false;
  }
}

interface FavHoverState {
  /** 正悬在笔尖的那条收藏 id；null = 没在悬。 */
  itemId: string | null;
  /** 放下后是否继续悬着（弹窗勾选框）；默认 false = 放完退出、原工具原样在手里。 */
  keep: boolean;
  start: (id: string) => void;
  end: () => void;
  setKeep: (on: boolean) => void;
}

export const useFavHover = create<FavHoverState>((set) => ({
  itemId: null,
  keep: readKeep(),
  start: (id) => set({ itemId: id || null }),
  end: () => set({ itemId: null }),
  setKeep: (on) => {
    const next = on === true;
    try {
      localStorage.setItem(KEEP_KEY, next ? "1" : "0");
    } catch {
      // 存不了只影响下次启动，不拦当下
    }
    set({ keep: next });
  },
}));

/** 事件监听 / store 动作里用的快捷退出（不订阅、不触发多余重渲染）。 */
export function endFavHover(): void {
  if (useFavHover.getState().itemId !== null) useFavHover.setState({ itemId: null });
}

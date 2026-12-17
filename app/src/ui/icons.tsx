// 界面用的线性图标，都是一条一条画出来的，不引用外部图片。
import type { ReactNode } from "react";

const PATHS: Record<string, ReactNode> = {
  pen: (
    <>
      <path d="M4 20l6-1.6L20.2 8.2a2.2 2.2 0 0 0-3.1-3.1L6.1 15.3 4 20z" />
      <path d="M14.5 6.5l3 3" />
    </>
  ),
  highlighter: (
    <>
      <path d="M7 15l6.4-6.4 3.6 3.6L10.6 18H7z" />
      <path d="M4 21h13" />
      <path d="M13.4 8.6l2.2-2.2a1.8 1.8 0 0 1 2.5 0l.9.9a1.8 1.8 0 0 1 0 2.5l-2.2 2.2" />
    </>
  ),
  eraser: (
    <>
      <path d="M8.5 19.5H21" />
      <path d="M4.3 15.6l7.6-7.6a1.6 1.6 0 0 1 2.3 0l3 3a1.6 1.6 0 0 1 0 2.3l-5.1 5.1H7.5z" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14l-4.5-4.5L9 5" />
      <path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11H9" />
    </>
  ),
  redo: (
    <>
      <path d="M15 14l4.5-4.5L15 5" />
      <path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h5" />
    </>
  ),
  zoomIn: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.4 15.4L21 21" />
      <path d="M10.5 7.8v5.4M7.8 10.5h5.4" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.4 15.4L21 21" />
      <path d="M7.8 10.5h5.4" />
    </>
  ),
  fitWidth: (
    <>
      <path d="M3 6v12M21 6v12" />
      <path d="M7 12h10" />
      <path d="M9.5 9.5L7 12l2.5 2.5M14.5 9.5L17 12l-2.5 2.5" />
    </>
  ),
  fitPage: (
    <>
      <rect x="6" y="3" width="12" height="18" rx="1.5" />
      <path d="M12 7v6" />
      <path d="M9.8 8.8L12 6.6l2.2 2.2M9.8 11.2L12 13.4l2.2-2.2" />
    </>
  ),
  open: (
    <>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2.5h8.5A1.5 1.5 0 0 1 21 10v7.5A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" />
    </>
  ),
  export: (
    <>
      <path d="M12 3v11" />
      <path d="M8.5 10.5L12 14l3.5-3.5" />
      <path d="M4 16v3.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V16" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
      <circle cx="9" cy="7" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="8" cy="17" r="2" />
    </>
  ),
  chevron: <path d="M6 9l6 6 6-6" />,
  chevronUp: <path d="M6 15l6-6 6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  page: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" />
    </>
  ),
  thumbnails: (
    <>
      <rect x="3" y="4" width="7" height="16" rx="1.2" />
      <rect x="13" y="4" width="8" height="7" rx="1.2" />
      <rect x="13" y="13" width="8" height="7" rx="1.2" />
    </>
  ),
  check: <path d="M5 13l4.5 4.5L19 7" />,
  plus: <path d="M12 5v14M5 12h14" />,
  bookmark: <path d="M7 4h10v16l-5-3.2L7 20z" />,
  print: (
    <>
      <path d="M7 8V4h10v4" />
      <rect x="4" y="8" width="16" height="7" rx="1.6" />
      <path d="M7 15h10v5H7z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  list: (
    <>
      <path d="M9 7h11M9 12h11M9 17h11" />
      <circle cx="4.6" cy="7" r="1" />
      <circle cx="4.6" cy="12" r="1" />
      <circle cx="4.6" cy="17" r="1" />
    </>
  ),
  text: (
    <>
      <path d="M5 6h14" />
      <path d="M12 6v13" />
      <path d="M8.5 19h7" />
    </>
  ),
  note: (
    <>
      <path d="M5 4h14v11l-4 5H5z" />
      <path d="M15 20v-5h4" />
      <path d="M8.5 9h7M8.5 12.5h4" />
    </>
  ),
  callout: (
    <>
      <path d="M4 19l6-6" />
      <circle cx="4" cy="19" r="1.4" />
      <rect x="10" y="4" width="10" height="7" rx="1.4" />
      <path d="M12.5 14.5L10 11" />
    </>
  ),
  shape: (
    <>
      <rect x="3.5" y="4" width="9" height="9" rx="1.2" />
      <circle cx="15.5" cy="15.5" r="4.5" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="1.6" />
      <circle cx="8.5" cy="10" r="1.6" />
      <path d="M4.5 17l5-5 4 4 3-3 4 4" />
    </>
  ),
  highlight: (
    <>
      <path d="M5 20h14" />
      <path d="M7 16l8.2-8.2 3 3L10 19H7z" />
      <path d="M14 5.2a1.7 1.7 0 0 1 2.4 0l1.4 1.4a1.7 1.7 0 0 1 0 2.4l-1 1-3.8-3.8z" />
    </>
  ),
  select: (
    <>
      <path d="M5 3.5l13 8.2-5.6 1.2-2.6 5.4z" />
    </>
  ),
  ruler: (
    <>
      <rect x="2.5" y="8" width="19" height="8" rx="1.4" />
      <path d="M7 8v3M11 8v2M15 8v3M19 8v2" />
    </>
  ),
  /* 套索（S37）：一圈虚线 + 一条甩出来的绳尾，一眼和「选择」的箭头分开。 */
  lasso: (
    <>
      <path d="M4.6 10.4c0-3.1 3.2-5.4 7.1-5.4s7.1 2.3 7.1 5.4-3.2 5.4-7.1 5.4c-1.2 0-2.4-.2-3.4-.6" strokeDasharray="2.2 1.6" />
      <path d="M7.9 15.4c-1 1.6-.4 3.7 1.1 4.5" />
      <path d="M8.9 19.9l-.4 1.5" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

/** 插26：给铅笔盒条目做叠层用（衬底+本色画同一个图标），不另外复制一套路径。 */
export function iconPaths(name: IconName): ReactNode {
  return PATHS[name];
}

export function Icon({
  name,
  size = 18,
  className = "",
  stroke = "currentColor",
  strokeWidth = 1.7,
}: {
  name: IconName;
  size?: number;
  className?: string;
  /** 插26：默认不传 = currentColor（旧调用零改动）；铅笔盒叠层时传具体颜色。 */
  stroke?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}

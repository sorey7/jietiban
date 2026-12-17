// 页上原位写字的输入框：文字框、便签、引线都共这一个。
// 打字时先把内容写进状态（不记撤销，屏幕上马上能看到），
// 失焦或收起时才记一条撤销；输入框被别的操作提前收掉，字也不会丢。
import { useEffect, useRef, useState } from "react";
import { fitTextHeight } from "../objects/text";
import { boundsOf, calloutBox, type PageObject } from "../objects/types";
import { commitObjects, objectsOf, previewObjects } from "../store/objects";

interface Props {
  pageIndex: number;
  obj: PageObject;
  scale: number;
  onDone: () => void;
}

export function ObjectTextEditor({ pageIndex, obj, scale, onDone }: Props) {
  const initial = obj.kind === "callout" || obj.kind === "text" || obj.kind === "note" ? obj.text : "";
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const beforeRef = useRef<PageObject[]>(objectsOf(pageIndex));
  const latestRef = useRef(initial);
  /** 中文输入法正在拼字：这期间不改状态，等挑完字（compositionend）再一次性写进去。 */
  const composingRef = useRef(false);
  const box = obj.kind === "callout" ? calloutBox(obj) : boundsOf(obj);
  const size = obj.kind === "note" ? 11 : obj.kind === "text" || obj.kind === "callout" ? obj.size : 12;
  const color = obj.kind === "text" || obj.kind === "callout" ? obj.color : "#1f2937";

  useEffect(() => {
    const timer = window.setTimeout(() => ref.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, []);

  /** 把现在的字写进状态（不记撤销）。 */
  const apply = (value: string) => {
    latestRef.current = value;
    const list = objectsOf(pageIndex).map((o) => {
      if (o.id !== obj.id) return o;
      if (o.kind === "text") return { ...o, text: value, h: Math.max(24, fitTextHeight(value, o.w, o.size, 26)) };
      if (o.kind === "note" || o.kind === "callout") return { ...o, text: value };
      return o;
    });
    previewObjects(pageIndex, list);
  };

  /** 收工：内容变了就记一条撤销，空文本的文本框直接删掉。 */
  const commit = () => {
    const before = beforeRef.current;
    const current = objectsOf(pageIndex);
    const me = current.find((o) => o.id === obj.id);
    if (!me) {
      onDone();
      return;
    }
    if (me.kind === "text" && latestRef.current.trim().length === 0) {
      previewObjects(pageIndex, current.filter((o) => o.id !== obj.id));
      commitObjects(pageIndex, before, "清空文字框");
      onDone();
      return;
    }
    commitObjects(pageIndex, before, "改文字", obj.id);
    onDone();
  };

  // 输入框被收掉（换工具、点别处、切换页面）也要把字存下。
  useEffect(() => {
    return () => {
      commitObjects(pageIndex, beforeRef.current, "改文字", obj.id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex]);

  return (
    <textarea
      ref={ref}
      className="obj-editor"
      value={text}
      style={{
        left: box.x * scale,
        top: box.y * scale,
        width: Math.max(40, box.w * scale),
        height: Math.max(24, box.h * scale),
        fontSize: size * scale,
        color,
        textAlign: obj.kind === "text" ? obj.align ?? "left" : "left",
        background:
          obj.kind === "note"
            ? obj.color
            : obj.kind === "text" && obj.bg
              ? obj.bg === "cream"
                ? "#fdf6d8"
                : "#ffffff"
              : "rgba(255,255,255,0.86)",
      }}
      onChange={(e) => {
        setText(e.target.value);
        // 敲拼音的时候先不动文档，免得把拼音字母写进框里；挑完字再写。
        if (!composingRef.current) apply(e.target.value);
      }}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const value = e.currentTarget.value;
        setText(value);
        apply(value);
      }}
      onBlur={commit}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

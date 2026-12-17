// 插入图片：从本机挑一张 PNG 或 JPG，原样存进文档目录，再在当前页摆上去。
// 存的是原始字节，导出时按原分辨率嵌进 PDF；屏幕上按页面点坐标画，跟着倍率一起放大，不会糊。
import { makeId } from "../ink/geometry";
import { primeImage } from "../objects/images";
import type { ImageObj } from "../objects/types";
import { pickImageFiles } from "../platform/files";
import { saveImageFile } from "../store/annotationFiles";
import { useDoc } from "../store/doc";
import { addObject } from "../store/objects";
import { useFeedback } from "./feedback";

/** 屏幕 96 像素一英寸，PDF 72 点一英寸，所以像素换点是乘 0.75。 */
const PT_PER_PX = 72 / 96;

async function naturalSize(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  try {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
    const size = { w: bitmap.width, h: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { w: 320, h: 240 };
  }
}

/**
 * dry = 只走到「有没有打开文档」这一道检查就返回，不弹系统对话框。
 * 只给验收脚本用（S39a 要验「点了图片条目工具不变」，弹了原生对话框脚本就卡死）；
 * 界面上任何地方都不传这个参数。
 */
export async function insertImage(opts?: { dry?: boolean }): Promise<void> {
  const state = useDoc.getState();
  const feedback = useFeedback.getState();
  if (!state.id) {
    feedback.toast("先打开一份 PDF 再插图。", "warn");
    return;
  }
  if (opts?.dry) return;
  let picked;
  try {
    const list = await pickImageFiles();
    picked = list[0];
  } catch {
    feedback.toast("没能读这张图片，换一张试试。", "error");
    return;
  }
  if (!picked) return;
  if (!/^image\/(png|jpeg|webp)$/.test(picked.mime)) {
    feedback.toast("只能插入 PNG 或 JPG 图片。", "warn");
    return;
  }
  const id = makeId();
  const relative = await saveImageFile(state.id, picked.bytes, picked.mime, id);
  primeImage(relative, picked.bytes, picked.mime);
  const natural = await naturalSize(picked.bytes);
  const pageIndex = Math.max(0, state.pageKeyAt(Math.max(0, state.currentPage - 1)));
  const box = state.sizeOfKey(pageIndex) ?? { width: 595, height: 842 };
  // 原尺寸放上去（96dpi 换算），太大的缩到页宽七成，比例不变。
  let w = natural.w * PT_PER_PX;
  let h = natural.h * PT_PER_PX;
  const maxW = box.width * 0.7;
  const maxH = box.height * 0.7;
  const k = Math.min(1, maxW / w, maxH / h);
  w *= k;
  h *= k;
  const obj: ImageObj = {
    kind: "image",
    id,
    x: Math.max(8, (box.width - w) / 2),
    y: Math.max(8, (box.height - h) / 2),
    w,
    h,
    file: relative,
    mime: picked.mime,
  };
  addObject(pageIndex, obj, "插入图片");
  feedback.toast(`已插入 ${picked.name}，${Math.round(w)}×${Math.round(h)} 点，可拖动和缩放。`, "done");
}

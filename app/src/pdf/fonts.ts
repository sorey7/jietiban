// 导出时往 PDF 里写中文，得先有中文字体。三种字体各找一份系统的 TrueType 文件，
// 从盘上读一次就记住；内嵌时只取用到的那几个字（subset），文件不会因此涨十几兆。
// 实测这台机器上 simhei.ttf / STSONG.TTF / simkai.ttf 都能被 fontkit 内嵌。
import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument, PDFFont } from "pdf-lib";
import type { FontFamily } from "../objects/types";
import { isDesktop, readBinary } from "../platform/files";

const DIR = "C:\\Windows\\Fonts\\";

/** 每种字体按顺序找，第一个读得出来的就用它；最后都退到黑体，保证导出的仍是真文字。 */
const CANDIDATES: Record<FontFamily, string[]> = {
  hei: ["simhei.ttf", "Deng.ttf", "STXIHEI.TTF", "msyh.ttc"],
  song: ["STSONG.TTF", "simfang.ttf", "simsun.ttc", "simsunb.ttf", "simhei.ttf"],
  kai: ["simkai.ttf", "STKAITI.TTF", "simhei.ttf"],
};

const bytesCache = new Map<FontFamily, Uint8Array | null>();

export async function fontBytes(family: FontFamily): Promise<Uint8Array | null> {
  if (bytesCache.has(family)) return bytesCache.get(family) ?? null;
  if (!isDesktop()) return null;
  for (const name of CANDIDATES[family]) {
    try {
      const bytes = await readBinary(DIR + name);
      if (bytes.byteLength > 1024) {
        bytesCache.set(family, bytes);
        return bytes;
      }
    } catch {
      // 没这个字体，试下一个。
    }
  }
  bytesCache.set(family, null);
  return null;
}

/** 一份 PDF 里每种字体只嵌一次；找不到字体就返回 null，调用方退回「把字画成图」。 */
export interface FontBook {
  get(family?: string): PDFFont | null;
  any(): PDFFont | null;
}

export async function embedFonts(pdf: PDFDocument, families: FontFamily[]): Promise<FontBook> {
  const map = new Map<FontFamily, PDFFont | null>();
  pdf.registerFontkit(fontkit);
  const list: FontFamily[] = [...new Set(families)];
  for (const family of list) {
    const bytes = await fontBytes(family);
    if (!bytes) {
      map.set(family, null);
      continue;
    }
    try {
      map.set(family, await pdf.embedFont(bytes, { subset: true }));
    } catch {
      map.set(family, null);
    }
  }
  const pick = (family?: string): PDFFont | null => {
    const key: FontFamily = family === "song" || family === "kai" ? family : "hei";
    return map.get(key) ?? map.get("hei") ?? null;
  };
  return {
    get: pick,
    any: () => {
      for (const font of map.values()) if (font) return font;
      return null;
    },
  };
}

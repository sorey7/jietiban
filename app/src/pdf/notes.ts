// 把笔记存进 PDF 文件本身：接在文件末尾的一小段带标记的 JSON，PDF 正文一个字节都不动。
//
// 为什么不重写页面内容流：这份 209 页、47MB 的讲义，PDF 引擎读一遍要 14 秒、写一遍 19 秒。
// 老师写完就要走，等不起。追加只在文件尾接几十 KB，毫秒级完成，而且最坏情况也只是
// 这段数据被别的软件丢掉——PDF 本体还是完好的一份。
//
// 代价：笔迹只在解题板里显示；要让别的软件和打印看到，走「保存一份带笔迹的 PDF」。

const BEGIN = "\n%JTB-NOTES-BEGIN v1 ";
const END = "\n%JTB-NOTES-END\n";
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface NotesPayload {
  version: 1;
  savedAt: number;
  /** 原件页号 → 该页的笔迹。 */
  ink: Record<string, unknown>;
  /** 原件页号 → 该页的批注对象。 */
  objects: Record<string, unknown>;
  /** 屏幕页序；没删过页就是 0,1,2… */
  pageOrder?: number[];
  /** 每页转了多少度。 */
  rotations?: number[];
  /**
   * 复制出来的页：负数页键 → 借的原件页号（插2，见 store/vpages.ts）。
   * 复制页不重写 PDF，题面是借原件那一页显示的，所以这一项不存就等于那一页丢了。
   * 老文件没有这一项 ⇒ 按空处理，一个字都不用改。
   */
  aliases?: Record<string, number>;
  /** 复制出来的页各自的方向。 */
  vRots?: Record<string, number>;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 从 from 往前找 needle，返回起点；没有返回 -1。 */
function lastIndexOfBytes(hay: Uint8Array, needle: Uint8Array, from: number): number {
  const start = Math.min(from, hay.length) - needle.length;
  for (let i = start; i >= 0; i--) {
    let j = 0;
    while (j < needle.length && hay[i + j] === needle[j]) j++;
    if (j === needle.length) return i;
  }
  return -1;
}

interface Found {
  payload: NotesPayload;
  start: number;
  end: number;
}

/** 在 at 处按标记解一段；长度、校验和、版本三样都对得上才算数。 */
function parseAt(bytes: Uint8Array, at: number, markerLen: number): Found | null {
  let i = at + markerLen;
  let head = "";
  while (i < bytes.length && head.length < 40 && bytes[i] !== 10) {
    head += String.fromCharCode(bytes[i]);
    i++;
  }
  if (bytes[i] !== 10) return null;
  i++;
  const m = /^(\d+) (\d+)$/.exec(head.trim());
  if (!m) return null;
  const len = Number(m[1]);
  const sum = Number(m[2]);
  const end = i + len;
  if (len <= 0 || end > bytes.length) return null;
  const body = bytes.subarray(i, end);
  if (crc32(body) !== sum) return null;
  try {
    const data = JSON.parse(dec.decode(body)) as NotesPayload;
    if (!data || data.version !== 1 || typeof data.ink !== "object") return null;
    return { payload: data, start: at, end };
  } catch {
    return null;
  }
}

/** 这份 PDF 里有我们存的笔记就返回，没有（或者是被写坏的）返回 null。 */
export function readNotes(bytes: Uint8Array): NotesPayload | null {
  const marker = enc.encode(BEGIN);
  let from = bytes.length;
  // 数据里万一恰好出现同样的字符串，校验通不过就往前再找一个，最多试 8 次。
  for (let guard = 0; guard < 8; guard++) {
    const at = lastIndexOfBytes(bytes, marker, from);
    if (at < 0) return null;
    const found = parseAt(bytes, at, marker.length);
    if (found) return found.payload;
    from = at;
  }
  return null;
}

/** 这份 PDF 里有没有我们的数据段（只看标记，不解析）。 */
export function hasNotes(bytes: Uint8Array): boolean {
  return lastIndexOfBytes(bytes, enc.encode("%JTB-NOTES-BEGIN v1 "), bytes.length) >= 0;
}

/** 去掉旧的笔记段，返回干净的正文。找不到、或者后面没有收尾标记，就原样返回。 */
export function stripNotes(bytes: Uint8Array): Uint8Array {
  const marker = enc.encode(BEGIN);
  const foot = enc.encode(END.slice(1));
  let from = bytes.length;
  for (let guard = 0; guard < 8; guard++) {
    const at = lastIndexOfBytes(bytes, marker, from);
    if (at < 0) return bytes;
    const found = parseAt(bytes, at, marker.length);
    if (found) {
      let k = found.end;
      while (k < bytes.length && (bytes[k] === 10 || bytes[k] === 13)) k++;
      let ok = k + foot.length <= bytes.length;
      for (let j = 0; ok && j < foot.length; j++) if (bytes[k + j] !== foot[j]) ok = false;
      if (ok) return bytes.subarray(0, at);
    }
    from = at;
  }
  return bytes;
}

/** 把笔记写进 PDF 字节（旧的先摘掉，永远只有一段）。 */
export function writeNotes(bytes: Uint8Array, payload: NotesPayload): Uint8Array {
  const clean = stripNotes(bytes);
  const body = enc.encode(JSON.stringify(payload));
  const header = enc.encode(`${BEGIN}${body.length} ${crc32(body)}\n`);
  const foot = enc.encode(END);
  const out = new Uint8Array(clean.length + header.length + body.length + foot.length);
  out.set(clean, 0);
  out.set(header, clean.length);
  out.set(body, clean.length + header.length);
  out.set(foot, clean.length + header.length + body.length);
  return out;
}

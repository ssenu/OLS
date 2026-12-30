// heic-convert는 색 프로파일(ICC)을 버린다. HEIC에서 읽어 JPEG에 다시 넣는다.
// 낯선 사람의 폰이 만든 바이트라서 정해진 자리를, 정해진 만큼만 읽고 조금이라도 이상하면 그만둔다.

const MAX_BOXES = 1000;
const MAX_PROFILE = 4 * 1024 * 1024;
/** APP2 조각 하나에 담는 크기: 65535에서 길이(2), 이름(12), 번호(2)를 뺀 값 */
const SEGMENT = 65519;

/** 상자들을 차례로. 크기가 틀리거나 너무 많으면 던진다. */
function* boxes(bytes: Buffer): Generator<{ type: string; body: Buffer }> {
  let count = 0;
  for (let at = 0; at < bytes.length; ) {
    if (++count > MAX_BOXES) throw new RangeError("상자가 너무 많아요");
    let size = bytes.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      size = Number(bytes.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) {
      size = bytes.length - at; // 끝까지
    }
    if (size < header || size > bytes.length - at) throw new RangeError("상자 크기가 틀려요");
    yield { type: bytes.toString("latin1", at + 4, at + 8), body: bytes.subarray(at + header, at + size) };
    at += size;
  }
}

function child(bytes: Buffer, type: string): Buffer | null {
  for (const box of boxes(bytes)) if (box.type === type) return box.body;
  return null;
}

/** JPEG(RGB)에 쓸 수 있는 ICC 프로파일이면 적힌 길이만큼, 아니면 null */
function rgbProfile(data: Buffer): Buffer | null {
  if (data.length < 128 || data.length > MAX_PROFILE) return null;
  const size = data.readUInt32BE(0);
  const text = (start: number) => data.toString("latin1", start, start + 4);
  return size >= 128 && size <= data.length && text(16) === "RGB " && text(36) === "acsp" ? data.subarray(0, size) : null;
}

/** meta → iprp → ipco → colr에 든 첫 RGB 프로파일. 없거나 읽을 수 없으면 null. */
export function heicProfile(heic: Buffer): Buffer | null {
  try {
    const meta = child(heic, "meta");
    // meta의 앞 4바이트는 버전과 표시
    const iprp = meta && child(meta.subarray(4), "iprp");
    const ipco = iprp && child(iprp, "ipco");
    if (!ipco) return null;
    for (const { type, body } of boxes(ipco)) {
      const kind = body.toString("latin1", 0, 4);
      if (type !== "colr" || (kind !== "prof" && kind !== "rICC")) continue;
      const profile = rgbProfile(body.subarray(4));
      if (profile) return profile;
    }
    return null;
  } catch {
    return null;
  }
}

/** JPEG에 ICC 프로파일을 APP2 조각으로 넣는다. */
export function withProfile(jpeg: Buffer, icc: Buffer): Buffer {
  // JFIF(APP0)가 있으면 그 뒤에, 없으면 SOI 바로 뒤에 넣는다.
  const at = jpeg.length > 6 && jpeg.readUInt16BE(2) === 0xffe0 ? 4 + jpeg.readUInt16BE(4) : 2;
  const count = Math.ceil(icc.length / SEGMENT);
  const segments = Array.from({ length: count }, (_, i) => {
    const chunk = icc.subarray(i * SEGMENT, (i + 1) * SEGMENT);
    const head = Buffer.from("\xff\xe2\0\0ICC_PROFILE\0\0\0", "latin1");
    head.writeUInt16BE(head.length - 2 + chunk.length, 2);
    head[16] = i + 1;
    head[17] = count;
    return Buffer.concat([head, chunk]);
  });
  return Buffer.concat([jpeg.subarray(0, at), ...segments, jpeg.subarray(at)]);
}

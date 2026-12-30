const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** 서버와 브라우저가 함께 쓰는 새 ID. crypto.randomUUID는 브라우저에서 https일 때만 있어서 쓰지 않는다. */
export function newId(length = 10): string {
  let id = "";
  while (id.length < length) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0]!;
    // 62의 배수를 넘는 끝의 몇 개를 버려야 모든 글자가 고르게 나온다.
    if (byte < 248) id += ALPHABET[byte % ALPHABET.length];
  }
  return id;
}

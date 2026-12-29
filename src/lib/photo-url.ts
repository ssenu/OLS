/** 사진 주소. Cloudflare는 확장자를 보고 캐시한다. */
export function photoUrl(id: string, size: "view" | "thumb"): string {
  return `/photos/${id}-${size}.webp`;
}

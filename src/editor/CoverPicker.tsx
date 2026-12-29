import { photoUrl } from "../lib/photo-url";
import { slotsOf } from "./post-state";
import type { InfoProps } from "./PostInfo";

/** 대표 사진. 고르기 전에는, 그리고 고른 사진이 글에서 빠지면 첫 사진이다. */
export function CoverPicker({ post, change, missing }: InfoProps & { missing: ReadonlySet<string> }) {
  const photos = [...new Set(post.blocks.flatMap(slotsOf).flatMap(({ id }) => (id !== null && !missing.has(id) ? id : [])))];
  const chosen = photos.find((id) => id === post.coverPhotoId) ?? photos[0];
  return (
    <section aria-labelledby="info-cover-heading">
      <h3 id="info-cover-heading">대표 사진 · 지도 카드와 목록에 보여요</h3>
      {photos.length === 0 ? (
        <p className="info-note">사진이 없으면 그날의 하늘이 대표 그림이 돼요</p>
      ) : (
        <div className="info-covers" role="radiogroup" aria-label="대표 사진">
          {photos.map((id, i) => (
            <label key={id}>
              <input type="radio" name="info-cover" aria-label={`${i + 1}번째 사진`} checked={id === chosen} onChange={() => change({ coverPhotoId: id })} />
              <img src={photoUrl(id, "thumb")} alt="" />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

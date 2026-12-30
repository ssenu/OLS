import { photoUrl } from "../lib/photo-url";
import type { ShelfPost } from "../lib/types";
import { Moving } from "./Moving";
import { WeatherMark } from "./WeatherMark";
import "./frame.css";

/**
 * 글의 대표 사진. 없으면 그날의 날씨 표시가 그림을 대신한다. soon이면 가까이 갈 때까지 기다리지 않고 받는다.
 * moving이면 글을 열 때 사진이 본문의 사진으로 옮겨 간다. 고른 글의 검은 테두리는 상자의 것이라서 목록에 남는다.
 */
export function Frame({ post, soon = false, moving = false }: { post: ShelfPost; soon?: boolean; moving?: boolean }) {
  return (
    <div className="frame">
      {post.cover === null ? (
        <div className="none">
          <WeatherMark weather={post.weather} size="big" />
        </div>
      ) : (
        <Moving name={moving ? `shot-${post.id}` : null}>
          <img src={photoUrl(post.cover, "thumb")} alt="" loading={soon ? "eager" : "lazy"} />
        </Moving>
      )}
    </div>
  );
}

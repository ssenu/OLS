import { photoUrl } from "../lib/photo-url";
import type { ShelfPost } from "../lib/types";
import { WeatherMark } from "./WeatherMark";
import "./frame.css";

/** 글의 대표 사진. 없으면 그날의 날씨 표시가 그림을 대신한다. soon이면 가까이 갈 때까지 기다리지 않고 받는다. */
export function Frame({ post, soon = false }: { post: ShelfPost; soon?: boolean }) {
  return (
    <div className="frame">
      {post.cover === null ? (
        <div className="none">
          <WeatherMark weather={post.weather} size="big" />
        </div>
      ) : (
        <img src={photoUrl(post.cover, "thumb")} alt="" loading={soon ? "eager" : "lazy"} />
      )}
    </div>
  );
}

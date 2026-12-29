import { skyVars, type SkyKey } from "../lib/sky";
import { photoUrl } from "../lib/photo-url";
import { WeatherIcon } from "./WeatherIcon";
import "./sky.css";

/**
 * 글의 대표 그림. 부모 상자를 채운다.
 * 사진이 없으면 그 날의 하늘색과 날씨 그림. 목록에 여럿 놓이므로 움직이지 않는다.
 */
export function Cover({ photoId, sky, size }: { photoId: string | null; sky: SkyKey; size: "view" | "thumb" }) {
  if (photoId !== null) return <img className="ols-cover" src={photoUrl(photoId, size)} alt="" loading="lazy" />;
  return (
    <div className="ols-cover ols-cover-sky" style={skyVars(sky)}>
      <WeatherIcon weather={sky.weather} time={sky.time} />
    </div>
  );
}

/** 지도 자료의 출처 */
export function MapCredits() {
  return (
    <>
      <a href="https://openfreemap.org/">OpenFreeMap</a> <a href="https://openmaptiles.org/">© OpenMapTiles</a>{" "}
      <a href="https://www.openstreetmap.org/copyright">Data from OpenStreetMap</a>
    </>
  );
}

/** 지도, 장소, 날씨 자료의 출처 한 줄. 색은 놓인 곳의 글자색을 따른다. */
export function Credits() {
  return (
    <p className="credits">
      지도 <MapCredits /> · 날씨 <a href="https://open-meteo.com/">Open-Meteo</a>
    </p>
  );
}

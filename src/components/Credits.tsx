/** 지도 자료의 출처. 글을 쓰는 화면에서는 새 창(target)으로 연다. */
export function MapCredits({ target }: { target?: "_blank" }) {
  return (
    <>
      <a href="https://openfreemap.org/" target={target}>
        OpenFreeMap
      </a>{" "}
      <a href="https://openmaptiles.org/" target={target}>
        © OpenMapTiles
      </a>{" "}
      <a href="https://www.openstreetmap.org/copyright" target={target}>
        Data from OpenStreetMap
      </a>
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

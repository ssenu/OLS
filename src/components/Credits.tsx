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

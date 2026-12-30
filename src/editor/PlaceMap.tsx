import type { Map, MapMouseEvent, MapOptions, Marker } from "maplibre-gl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { MapCredits } from "../components/Credits";
import type { LngLat } from "../lib/geo";
import { KOREA, loadMap, PLACE_ZOOM, type Loaded } from "../map/load-map";

type At = { lat: number; lng: number };
type Props = { place: At | null; onPin: (at: At) => void };

/** 핀을 끌거나 지도를 눌러 정한 자리. 소수점 아래 여섯 자리면 10cm쯤이다. */
const rounded = ({ lat, lng }: LngLat): At => ({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) });
const isSame = (a: At | null, b: At) => a?.lat === b.lat && a.lng === b.lng;

const OPTIONS: Partial<MapOptions> = {
  // 한 손가락은 화면을 스크롤하고 두 손가락이 지도를 움직인다. PC의 휠도 화면의 것이다.
  cooperativeGestures: true,
  // 잇달아 누르면 핀을 두 번 놓은 것이다.
  doubleClickZoom: false,
  locale: {
    "CooperativeGesturesHandler.WindowsHelpText": "Ctrl을 누른 채 휠을 굴리면 확대돼요",
    "CooperativeGesturesHandler.MacHelpText": "⌘을 누른 채 스크롤하면 확대돼요",
    "CooperativeGesturesHandler.MobileHelpText": "두 손가락으로 지도를 움직여요",
    "Marker.Title": "장소 핀",
  },
};

/** 핀을 놓는 작은 지도. 누르면 핀이 그 자리로 가고, 핀은 끌거나 방향키로 옮긴다. */
export function PlaceMap({ place, onPin }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const show = useEffectEvent((map: Map) => {
    if (place) map.jumpTo({ center: [place.lng, place.lat], zoom: PLACE_ZOOM });
    else map.fitBounds(KOREA, { padding: 8, duration: 0 });
  });

  useEffect(() => {
    const remove = loadMap(
      container.current!,
      {
        onCreated: (created) => {
          show(created.map);
          setLoaded(created);
        },
        onFail: () => {
          setLoaded(null);
          setFailed(true);
        },
      },
      OPTIONS,
    );
    return () => {
      setLoaded(null);
      remove();
    };
  }, [attempt]);

  /** 이 지도에서 정한 자리. 그때는 보던 지도를 움직이지 않는다. */
  const pinned = useRef<At>(null);
  const pin = useEffectEvent((to: LngLat) => {
    pinned.current = rounded(to);
    onPin(pinned.current);
  });

  useEffect(() => {
    if (!loaded) return;
    const { map } = loaded;
    // 핀을 누른 것도 지도의 click으로 온다.
    const onClick = ({ lngLat, originalEvent }: MapMouseEvent) => originalEvent.target === map.getCanvas() && pin(lngLat.wrap());
    map.on("click", onClick);
    return () => void map.off("click", onClick);
  }, [loaded]);

  const marker = useRef<Marker>(null);
  const hasPlace = place !== null;
  useEffect(() => {
    if (!loaded || !hasPlace) return;
    const made = new loaded.MarkerClass({ draggable: true, color: "#1a62e6", className: "write-pin" });
    made.on("dragend", () => pin(made.getLngLat().wrap()));
    marker.current = made;
    return () => {
      marker.current = null;
      made.remove();
    };
  }, [loaded, hasPlace]);

  useEffect(() => {
    if (!loaded || !place) return;
    marker.current!.setLngLat([place.lng, place.lat]).addTo(loaded.map);
    if (!isSame(pinned.current, place)) show(loaded.map);
  }, [loaded, place?.lat, place?.lng]);

  function retry() {
    // 누른 단추가 사라지므로 초점을 지도 자리에 둔다.
    frame.current!.focus({ preventScroll: true });
    setFailed(false);
    setAttempt((n) => n + 1);
  }

  return (
    <>
      <div ref={frame} className="write-map" tabIndex={-1}>
        <div ref={container} />
        {failed && (
          <div className="write-map-failed" role="alert">
            <p>지도를 불러오지 못했어요</p>
            <button type="button" onClick={retry}>
              다시 불러오기
            </button>
          </div>
        )}
      </div>
      <p className="info-note">지도를 누르거나 핀을 끌어서 자리를 정해요</p>
      <p className="info-credits">
        <MapCredits target="_blank" />
      </p>
    </>
  );
}

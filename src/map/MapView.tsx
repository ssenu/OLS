"use client";

import type { ErrorEvent, Map, MapSourceDataEvent, Marker, StyleSpecification } from "maplibre-gl";
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { MapCredits } from "../components/Credits";
import { boundsOf, wrapNear, type Bounds, type LngLat } from "../lib/geo";
import { isPhoneLayout } from "./BottomSheet";
import { clusterPins, dividingZoom, groupWith, MAX_ZOOM, refreshGroup, type PinGroup, type PinPost } from "./cluster";
import { koreanSky } from "./map-theme";
import { watchMouse } from "./mouse";
import { PinMarker } from "./PinMarker";
import { MapCard, PostCard, PostListCard } from "./PostCard";
import "./map.css";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
/** scripts/copy-maplibre.mjs가 복사해 둔다. */
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
const LOAD_TIMEOUT_MS = 15_000;

const KOREA: Bounds = [124.5, 33, 131, 38.7];
const WORLD: Bounds = [-180, -90, 180, 90];
/** 한 곳을 보여줄 때의 확대 */
const PLACE_ZOOM = 14;
/** 세계를 모두 담을 수 있을 만큼 축소한다. */
const MIN_ZOOM = -1;

/** 핀에서 카드로 옮겨 가는 동안 기다려 주는 시간 */
const LEAVE_MS = 150;
const DIVIDE_MS = 800;

/** 초점이 지도에 있을 때 지도를 움직이는 키 */
const MAP_KEYS = /^(Arrow(Left|Right|Up|Down)|[-+=_])$/;

export type MapHandle = {
  /** 그곳으로 날아간다. 도착하면 핀이 카드를 띄울 자리의 가운데에 온다. 도착하거나 중간에 멈춰서 지도가 멎으면 onEnd를 부른다. */
  flyTo(group: PinGroup, ms: number, onEnd?: () => void): void;
  /** 지금 지도의 가운데 */
  center(): LngLat;
  /** 날아가던 것을 그 자리에서 멈춘다. */
  stopFlight(): void;
  /** 모든 핀이 보이게 한다. 핀이 없으면 한국 전체. */
  fitAll(ms: number): void;
};

type Props = {
  pins: PinPost[];
  /** 카드가 떠 있는 핀. 부모가 갖고 있고, 폰에서는 부모가 시트에 보여준다. */
  active: PinGroup | null;
  onActive(group: PinGroup | null): void;
  onOpen(postId: string): void;
  /** 핀을 누르면 먼저 부른다. 그다음에 카드가 뜨거나, 글이 열리거나, 묶음이 나뉘게 확대한다. */
  onPinPress(): void;
  /**
   * 방문자가 지도, 핀, 카드를 조종하면 하려던 일보다 먼저 부른다: 누르기, 휠, 지도 키, 핀이나 카드에 올리거나 초점 주기, Escape.
   * 지도가 저절로 움직인 것은 알리지 않는다.
   */
  onControl(): void;
  /** 지도가 처음으로 그려지면 부른다. 못 불러왔다가 다시 불러온 때도 부른다. */
  onReady(): void;
  ref?: Ref<MapHandle>;
};

type Loaded = { map: Map; MarkerClass: typeof Marker };

/** 기본 제한은 세계의 높이가 화면을 채울 때까지만 축소해서, 세로로 긴 폰에서는 먼 나라들이 한 번에 보이지 않는다. */
function keepInWorld(container: HTMLElement) {
  return (center: { lng: number; lat: number }, wanted: number) => {
    const zoom = Math.max(MIN_ZOOM, Math.min(wanted, MAX_ZOOM));
    const half = container.clientHeight / 2 / (512 * 2 ** zoom);
    const y = Math.asinh(Math.tan((center.lat * Math.PI) / 180)) / (2 * Math.PI);
    const room = Math.max(0, 0.5 - half);
    const lat = (Math.atan(Math.sinh(Math.max(-room, Math.min(y, room)) * 2 * Math.PI)) * 180) / Math.PI;
    return { lng: center.lng, lat, zoom };
  };
}

/** 지도 코드와 스타일을 받아서 지도를 만든다. WebGL이 없으면 던진다. */
async function createMap(container: HTMLElement, signal: AbortSignal): Promise<Loaded> {
  const [gl, style] = await Promise.all([
    import("maplibre-gl"),
    fetch(STYLE_URL, { signal }).then((res) => {
      if (!res.ok) throw new Error(`지도 스타일을 받지 못했어요: ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    }),
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  signal.throwIfAborted();
  gl.setWorkerUrl(WORKER_URL);
  const constrain = keepInWorld(container);
  const map = new gl.Map({
    container,
    style: koreanSky(style),
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxPitch: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    // 출처는 끌어도 접히지 않게 직접 그린다.
    attributionControl: false,
    locale: { "Map.Title": "지도", "NavigationControl.ZoomIn": "확대", "NavigationControl.ZoomOut": "축소" },
    transformConstrain: (center, zoom) => {
      const kept = constrain(center, zoom);
      return { center: new gl.LngLat(kept.lng, kept.lat), zoom: kept.zoom };
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new gl.NavigationControl({ showCompass: false }), "bottom-right");
  return { map, MarkerClass: gl.Marker };
}

/** 화면 밖으로 조금 나간 핀까지 담는 범위 */
function boundsAround(map: Map): Bounds {
  const { clientWidth, clientHeight } = map.getContainer();
  const [topLeft, bottomRight] = [map.unproject([-22, -22]), map.unproject([clientWidth + 22, clientHeight + 22])];
  return [topLeft.lng, bottomRight.lat, bottomRight.lng, topLeft.lat];
}

/** 첫 화면의 지도. 핀과, PC에서는 핀 위의 카드까지 보여준다. */
export function MapView({ pins, active, onActive, onOpen, onPinPress, onControl, onReady, ref }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const roomRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [groups, setGroups] = useState<PinGroup[]>([]);

  // ---------- 보는 자리 ----------

  /** 제목 바, 시트, 카드가 가리지 않는 자리(.map-room)까지의 여백 */
  function roomPadding() {
    const [outer, inner] = [frameRef.current!.getBoundingClientRect(), roomRef.current!.getBoundingClientRect()];
    return { top: inner.top - outer.top, bottom: outer.bottom - inner.bottom, left: inner.left - outer.left, right: outer.right - inner.right };
  }

  /** 그곳이 .map-room의 가운데에 오게 하는 카메라 */
  function centeredOn({ lng, lat }: PinGroup) {
    const { top, bottom, left, right } = roomPadding();
    return { center: [lng, lat] as [number, number], offset: [(left - right) / 2, (top - bottom) / 2] as [number, number] };
  }

  function fitAll(map: Map, ms: number) {
    const places = clusterPins(pins, WORLD, MAX_ZOOM);
    map.fitBounds(places.length ? boundsOf(places) : KOREA, { padding: roomPadding(), maxZoom: PLACE_ZOOM, duration: ms });
  }

  useImperativeHandle(ref, () => ({
    flyTo(group, ms, onEnd) {
      if (!loaded) return;
      const { map } = loaded;
      // 앞의 움직임이 멎은 것을 이번 것으로 여기지 않게 먼저 끝낸다.
      map.stop();
      if (onEnd) map.once("moveend", onEnd);
      map.flyTo({ ...centeredOn(group), zoom: PLACE_ZOOM, curve: 1.35, duration: ms });
    },
    center: () => loaded!.map.getCenter(),
    stopFlight: () => void loaded?.map.stop(),
    fitAll: (ms) => loaded && fitAll(loaded.map, ms),
  }));

  // ---------- 불러오기 ----------

  const showStart = useEffectEvent((map: Map) => fitAll(map, 0));
  const announceReady = useEffectEvent(onReady);

  useEffect(() => {
    const controller = new AbortController();
    let map: Map | undefined;
    const clear = () => {
      clearTimeout(timer);
      controller.abort();
      setLoaded(null);
      map?.remove();
      // 못 불러온 뒤에 다시 부르거나 화면을 떠날 때 또 불린다.
      map = undefined;
    };
    const fail = () => {
      if (controller.signal.aborted) return;
      clear();
      setFailed(true);
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);

    createMap(containerRef.current!, controller.signal).then((created) => {
      map = created.map;
      // 첫 타일이 오거나, 타일이 안 와도 그릴 것을 다 그렸으면 쓸 수 있는 지도다.
      let usable = false;
      const settle = () => {
        if (usable) return;
        usable = true;
        clearTimeout(timer);
        announceReady();
      };
      map.on("load", settle);
      map.on("sourcedata", (event: MapSourceDataEvent) => event.tile && settle());
      // 타일 한 장이 안 온 것은 넘어간다. 타일이 어디 있는지를 못 받으면 빈 지도만 남는다.
      map.on("error", (event: ErrorEvent & { sourceId?: string; tile?: unknown }) => {
        if (!usable && event.sourceId && !event.tile) fail();
      });
      showStart(map);
      setLoaded(created);
    }).catch(fail);
    return clear;
  }, [attempt]);

  function retry() {
    // 누른 단추가 사라지므로 초점을 지도 자리에 둔다.
    frameRef.current!.focus();
    setFailed(false);
    setAttempt((n) => n + 1);
  }

  // ---------- 핀 ----------

  const pinWith = (postId: string) => frameRef.current!.querySelector<HTMLElement>(`.map-pin[data-posts~="${postId}"]`);
  /** 초점이 있던 핀이 없어지면(확대해서 나뉨) 초점을 넘겨받을 글 */
  const refocus = useRef<string>(null);

  useLayoutEffect(() => {
    if (!loaded) return setGroups([]);
    const { map } = loaded;
    const update = () => {
      const now = clusterPins(pins, boundsAround(map), map.getZoom());
      const focused = document.activeElement?.closest<HTMLElement>(".map-pin")?.dataset.posts;
      if (focused && !now.some((group) => group.key === focused)) {
        refocus.current = pins.find((post) => focused.split(" ").includes(post.id))?.id ?? null;
      }
      setGroups((before) => (now.length === before.length && now.every((group, i) => group === before[i]) ? before : now));
    };
    update();
    map.on("move", update);
    map.on("resize", update);
    return () => {
      map.off("move", update);
      map.off("resize", update);
    };
  }, [loaded, pins]);

  useLayoutEffect(() => {
    const postId = refocus.current;
    refocus.current = null;
    if (postId) pinWith(postId)?.focus();
  }, [groups]);

  // ---------- 카드 ----------

  /** 우리가 띄운 카드와 그 까닭. 올리거나 골라서 띄운 카드는 떠나면 사라지고, 눌러서 띄운 카드는 남는다. */
  const shown = useRef<{ group: PinGroup; by: "hover" | "focus" | "press" }>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Escape로 카드를 닫고 핀으로 돌아온 초점이 카드를 다시 띄우지 않게 한다. */
  const quiet = useRef(false);

  function show(group: PinGroup, by: "hover" | "focus" | "press") {
    clearTimeout(leaveTimer.current);
    shown.current = { group, by };
    onActive(group);
  }

  /** 떠 있는 카드가 뜬 까닭. 핀을 다시 받아 글이 빠졌어도 같은 카드다. 부모가 띄운 카드면 null. */
  function shownBy() {
    const ours = shown.current && refreshGroup(shown.current.group, pins);
    return ours && ours.key === active?.key ? shown.current!.by : null;
  }

  /** 떠나도 남는 카드인지. 눌러서 띄웠거나 부모가 띄운 것이다. */
  function isLasting() {
    const by = shownBy();
    return by === null || by === "press";
  }

  const leave = useCallback(
    (by: "hover" | "focus") => {
      if (shown.current?.by !== by) return;
      clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => onActive(null), LEAVE_MS);
    },
    [onActive],
  );
  useEffect(() => () => clearTimeout(leaveTimer.current), []);
  useEffect(watchMouse, []);

  // 묶이거나 나뉘어 없어진 핀은 떠났다는 신호를 보내지 않는다. 부모가 띄운 카드는 건드리지 않는다.
  useEffect(() => {
    if (!active) return void (shown.current = null);
    // 핀을 다시 받은 바로 뒤에는 groups가 아직 옛 핀으로 묶여 있다.
    const holder = groupWith(groups, active.posts[0]!.id);
    const gone = !holder || refreshGroup(holder, pins)?.key !== active.key;
    if (gone && !isLasting()) onActive(null);
  }, [groups, pins, active, onActive]);

  /** 여러 글의 핀이고 확대하면 나뉠 때, 나뉘는 확대 */
  const divides = (group: PinGroup) => (group.posts.length > 1 ? dividingZoom(pins, group, loaded!.map.getZoom()) : null);

  function point(group: PinGroup, by: "hover" | "focus") {
    if (quiet.current) return;
    onControl();
    if (isPhoneLayout() || divides(group) !== null) return;
    if (active?.key === group.key && isLasting()) return;
    show(group, by);
  }

  function press(group: PinGroup, by: "mouse" | "touch" | "keyboard") {
    onPinPress();
    const zoom = divides(group);
    if (zoom !== null) {
      const { map } = loaded!;
      // 휠로 확대하던 것이 끝나면서 새 움직임까지 멈추지 않게 먼저 끝낸다.
      map.stop();
      return void map.easeTo({ ...centeredOn(group), zoom, duration: DIVIDE_MS });
    }
    const first = by === "touch" && active?.key !== group.key;
    if (group.posts.length === 1 && !isPhoneLayout() && !first) return onOpen(group.posts[0]!.id);
    flushSync(() => show(group, "press"));
    if (isPhoneLayout()) uncover(group);
    if (by === "keyboard") frameRef.current!.querySelector<HTMLElement>(".map-card a")?.focus();
  }

  /** 글 목록으로 높아진 시트가 누른 핀을 가리면 지도를 올린다. */
  function uncover({ lng, lat }: PinGroup) {
    const { map } = loaded!;
    const hidden = map.project([wrapNear(lng, map.getCenter().lng), lat]).y - (map.getContainer().clientHeight - roomPadding().bottom);
    if (hidden > 0) map.panBy([0, hidden]);
  }

  const closeCard = useEffectEvent(() => {
    onControl();
    const inCard = document.activeElement?.closest(".map-card");
    const pin = inCard && pinWith(active!.posts[0]!.id);
    onActive(null);
    quiet.current = true;
    pin?.focus();
    quiet.current = false;
  });

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !frameRef.current!.closest("[inert]")) closeCard();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);

  useEffect(() => {
    if (!loaded) return;
    const { map } = loaded;
    const container = map.getContainer();
    // 핀을 누른 것도 지도의 click으로 온다.
    const onClick = (event: { originalEvent: MouseEvent }) => event.originalEvent.target === map.getCanvas() && onActive(null);
    // 핀을 잇달아 두 번 누른 것은 두 번 눌러 확대하기가 아니다. 지도가 가로채면 핀의 click이 오지 않는다.
    const onPointerDown = (event: PointerEvent) => map.doubleClickZoom[(event.target as Element).closest(".map-pin") ? "disable" : "enable"]();
    map.on("click", onClick);
    container.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => {
      map.off("click", onClick);
      container.removeEventListener("pointerdown", onPointerDown, { capture: true });
    };
  }, [loaded, onActive]);

  const holder = active && (groupWith(groups, active.posts[0]!.id) ?? active);

  function enterCard() {
    onControl();
    if (!isLasting()) show(active!, "hover");
  }

  // 지도와 핀보다 먼저 받는다. 화면 읽기 프로그램이나 키보드로 누르면 click만 온다.
  const controls = loaded && {
    onPointerDownCapture: onControl,
    onClickCapture: onControl,
    onWheelCapture: onControl,
    onKeyDownCapture: (event: ReactKeyboardEvent) => MAP_KEYS.test(event.key) && !(event.altKey || event.ctrlKey || event.metaKey) && onControl(),
  };

  return (
    <div ref={frameRef} className="map" tabIndex={-1} {...controls}>
      <div ref={containerRef} className="map-canvas" />
      <div ref={roomRef} className="map-room" data-empty={pins.length === 0 || undefined} />
      {loaded &&
        groups.map((group) => (
          <PinMarker key={group.key} {...loaded} group={group} active={group === holder} onPoint={point} onLeave={leave} onPress={press} />
        ))}
      {loaded && holder && (
        <MapCard map={loaded.map} at={holder} onEnter={enterCard} onLeave={() => leave("hover")}>
          {active.posts.length === 1 ? <PostCard post={active.posts[0]!} /> : <PostListCard posts={active.posts} />}
        </MapCard>
      )}
      <p className="map-credits">
        <MapCredits />
      </p>
      {failed && (
        <div className="map-failed" role="alert">
          <p>지도를 불러오지 못했어요</p>
          <button type="button" onClick={retry}>
            다시 불러오기
          </button>
        </div>
      )}
    </div>
  );
}

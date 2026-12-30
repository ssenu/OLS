"use client";

import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { groupOf, type PinGroup, type PinPost } from "./cluster";
import type { MapHandle } from "./MapView";
import { createTour, groupByPlace } from "./tour";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const isMotionReduced = () => window.matchMedia(REDUCED_MOTION).matches;
function watchMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** 고른 핀. 둘러보기가 다음 곳으로 날아가는 동안(flying)에는 카드만 치우고, 하늘과 시트는 앞에 들른 글을 따른다. */
type Chosen = { group: PinGroup | null; flying: boolean };
const NOTHING: Chosen = { group: null, flying: false };

type Options = {
  pins: PinPost[];
  mapRef: RefObject<MapHandle | null>;
  /** 첫 화면이 보이는지. 글이 덮으면 멈춘다. */
  visible: boolean;
  /** 글을 막 닫고 온 화면이면 저절로 떠나지 않는다. */
  afterPost: boolean;
};

/**
 * 첫 화면에 자동 둘러보기를 잇는다. 지도가 뜨면 저절로 떠나고, 방문자가 무엇이든 조종하면(stop) 그 자리에 선다.
 * 그 뒤로는 단추(resume)로만 다시 떠난다. 고른 핀은 둘러보기와 방문자가 함께 바꾸므로 여기에 있다.
 */
export function useTour({ pins, mapRef, visible, afterPost }: Options) {
  const [chosen, setChosen] = useState(NOTHING);
  const [ready, setReady] = useState(false);
  /** 방문자가 직접 조종하는 중 */
  const [controlled, setControlled] = useState(afterPost);
  const motionReduced = useSyncExternalStore(watchMotion, isMotionReduced, () => false);

  const [tour] = useState(() =>
    createTour({
      places: [],
      leave: () => setChosen(({ group }) => ({ group, flying: true })),
      visit: (place, _post, ms, arrived) => mapRef.current!.flyTo(place, ms, arrived),
      arrive: (post) => setChosen({ group: groupOf([post]), flying: false }),
      from: () => mapRef.current!.center(),
      random: Math.random,
    }),
  );
  const running = useSyncExternalStore(tour.subscribe, tour.running, () => false);

  const stop = useCallback(() => {
    setControlled(true);
    if (!tour.running()) return;
    tour.stop();
    mapRef.current?.stopFlight();
    setChosen((now) => (now.flying ? NOTHING : now));
  }, [tour, mapRef]);

  /** 시트에 보이는 글을 누르거나 고르며 멈춘다. 이동 중이어도 누르는 사이에 다른 글로 바뀌지 않게 그대로 둔다. */
  const stopAtShown = useCallback(() => {
    setChosen((now) => (now.flying ? { ...now, flying: false } : now));
    stop();
  }, [stop]);

  const resume = useCallback(() => {
    setControlled(false);
    tour.start(0);
  }, [tour]);

  /** 방문자가 핀을 고르거나 카드를 닫았다. */
  const choose = useCallback((group: PinGroup | null) => {
    setChosen((now) => {
      // 날아가는 동안에는 닫을 카드가 없다.
      const same = now.flying ? group === null : now.group?.key === group?.key;
      return same ? now : { group, flying: false };
    });
  }, []);

  /** 지도가 떴다. */
  const onReady = useCallback(() => {
    setReady(true);
    if (!controlled) tour.start();
  }, [tour, controlled]);

  useEffect(() => tour.setPlaces(groupByPlace(pins)), [tour, pins]);

  useEffect(() => {
    if (motionReduced || !visible) stop();
  }, [motionReduced, visible, stop]);

  // 지도가 사라지기 전에 멈추도록 layout effect로 치운다.
  useLayoutEffect(() => {
    const onVisibilityChange = () => tour.setPaused(document.hidden);
    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      tour.stop();
    };
  }, [tour]);

  return {
    chosen: chosen.group,
    flying: chosen.flying,
    choose,
    running,
    controlled,
    /** 멈추고 잇는 단추를 보일지 */
    offered: ready && pins.length > 0 && !motionReduced,
    onReady,
    stop,
    stopAtShown,
    resume,
  };
}

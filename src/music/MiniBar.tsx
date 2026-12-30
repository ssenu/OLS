"use client";

import { useEffect, useState } from "react";
import { useMusic, useMusicState, useProgress } from "./MusicProvider";
import { shareOf } from "./SongBar";
import { PlayButton, UNTITLED } from "./SongBox";

/** 이 바의 높이와 아래 틈보다 조금 크다. 유튜브 화면이 이만큼 아래에 있을 때부터 비켜서, 밑에서 올라오는 화면을 덮지 않는다. */
const CLEARANCE = 100;

/** 유튜브 화면이 보이지 않게 스크롤하면 나타나는 작은 조작 바. */
export function MiniBar() {
  const { scrollerRef, slot } = useMusic();
  const { song } = useMusicState();
  const [away, setAway] = useState(false);

  useEffect(() => {
    if (!slot) return;
    const observer = new IntersectionObserver((entries) => setAway(!entries.at(-1)!.isIntersecting), {
      root: scrollerRef.current,
      rootMargin: `0px 0px ${CLEARANCE}px`,
    });
    observer.observe(slot);
    return () => {
      observer.disconnect();
      setAway(false);
    };
  }, [slot, scrollerRef]);

  if (!slot || !song || !away) return null;

  function goBack() {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    slot!.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    // 이 바가 사라지면 초점도 사라지므로 바로 앞의 노래 칸(SongBox)으로 옮긴다.
    (slot!.previousElementSibling as HTMLElement).focus({ preventScroll: true });
  }

  return (
    <aside className="mini" aria-label="작은 조작 바">
      <PlayButton />
      <button type="button" className="tosong" onClick={goBack}>
        {song.title || UNTITLED}
        {song.artist && <span>{song.artist}</span>}
      </button>
      <Line />
    </aside>
  );
}

/** 구간에서 지금까지 온 만큼. 재생하는 동안 자주 바뀌어서 따로 그린다. */
function Line() {
  const { at, length } = useProgress();
  return <i style={shareOf(at, length)} />;
}

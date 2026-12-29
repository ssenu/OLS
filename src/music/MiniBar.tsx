"use client";

import { useEffect, useState } from "react";
import { useMusic, useMusicState } from "./MusicProvider";
import { Equalizer, NoteIcon, PlayButton } from "./SongBox";

/** 노래 자리가 이만큼 아래에 있을 때부터 비켜서, 밑에서 올라오는 유튜브 화면을 덮지 않는다. */
const CLEARANCE = 80;

/** 노래 칸이 화면 밖으로 나가면 나타나는 작은 조작 바. */
export function MiniBar() {
  const { scrollerRef, slot } = useMusic();
  const { status, song } = useMusicState();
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
    const box = slot!.closest("section")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    // 이 바가 사라지면 초점도 사라지므로 노래 칸으로 옮긴다.
    box.focus({ preventScroll: true });
  }

  return (
    <aside className="song-mini" aria-label="작은 조작 바">
      <span className="song-mini-note">
        <NoteIcon />
      </span>
      <button type="button" className="song-mini-title" onClick={goBack}>
        <b>{song.title || "오늘의 노래"}</b>
        {song.artist && <span>{song.artist}</span>}
      </button>
      {status === "playing" && <Equalizer />}
      <PlayButton />
    </aside>
  );
}

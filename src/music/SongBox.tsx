"use client";

import { useLayoutEffect } from "react";
import type { Song } from "../lib/types";
import { useMusic, useMusicState } from "./MusicProvider";
import { SongBar } from "./SongBar";

/** 제목을 비워 둔 노래의 이름 */
export const UNTITLED = "오늘의 노래";

/**
 * 글의 "오늘의 노래"와, 그 바로 뒤에 유튜브 화면을 위해 비워 둔 자리.
 * 화면에 나타나면 노래가 켜지고, 사라지면 꺼진다.
 */
export function SongBox({ song }: { song: Song }) {
  const { music, setSlot } = useMusic();
  const { status } = useMusicState();
  const { videoId, title, artist, start, end } = song;

  // 열린 글을 서버에서 다시 받으면 song은 새 객체로 온다. 노래와 구간이 같으면 다시 틀지 않는다.
  useLayoutEffect(() => {
    music.open(song);
    return () => music.close();
  }, [music, videoId, start, end]);
  // 작은 조작 바의 글자는 music이 가진 노래에서 온다.
  useLayoutEffect(() => music.rename(title, artist), [music, title, artist]);

  if (status === "error") {
    const at = start ? `&t=${start}s` : "";
    return (
      <section className="song" aria-label="오늘의 노래">
        <p className="tune">
          <b>{title || UNTITLED}</b>
        </p>
        <a href={`https://www.youtube.com/watch?v=${videoId}${at}`} target="_blank" rel="noopener">
          유튜브에서 듣기
        </a>
      </section>
    );
  }

  return (
    <>
      <section className="song" aria-label="오늘의 노래" tabIndex={-1}>
        <p className="tune">
          <b>{title || UNTITLED}</b>
          {artist && <span>{artist}</span>}
        </p>
        <div className="run">
          <PlayButton />
          <SongBar />
        </div>
      </section>
      <div ref={setSlot} className="vid" />
    </>
  );
}

/** 이름은 누르면 할 일을 말한다. 브라우저가 소리를 막았으면 글자로 크게 보인다. */
export function PlayButton() {
  const { music } = useMusic();
  const { status } = useMusicState();
  const blocked = status === "blocked";
  const play = blocked || status === "paused";
  return (
    <button type="button" className="key" data-wide={blocked || undefined} aria-label={blocked ? undefined : play ? "재생" : "일시정지"} onClick={music.toggle}>
      <svg viewBox="0 0 20 20" aria-hidden="true">
        {play ? <path d="M3 1l16 9-16 9z" fill="currentColor" stroke="none" /> : <path d="M5 1v18M15 1v18" />}
      </svg>
      {blocked && "노래 켜기"}
    </button>
  );
}

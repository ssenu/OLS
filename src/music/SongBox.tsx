"use client";

import { useLayoutEffect, type ReactNode } from "react";
import type { Song } from "../lib/types";
import { useMusic, useMusicState } from "./MusicProvider";

/** 글의 "오늘의 노래" 칸. 화면에 나타나면 노래가 켜지고, 사라지면 꺼진다. */
export function SongBox({ song }: { song: Song }) {
  const { music, setSlot } = useMusic();
  const { status, muted } = useMusicState();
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
      <section className="song-box" data-error aria-label="오늘의 노래">
        <b>{title}</b>
        <a href={`https://www.youtube.com/watch?v=${videoId}${at}`} target="_blank" rel="noopener">
          유튜브에서 듣기
        </a>
      </section>
    );
  }

  return (
    <section className="song-box" aria-label="오늘의 노래" tabIndex={-1}>
      <div ref={setSlot} className="song-slot" />
      <div className="song-info">
        <small>
          <NoteIcon /> 오늘의 노래 {status === "playing" && <Equalizer />}
        </small>
        <b>{title}</b>
        <span>{artist}</span>
        <div className="song-controls">
          <PlayButton />
          <button type="button" className="song-button" aria-label={muted ? "소리 켜기" : "소리 끄기"} onClick={music.toggleMute}>
            <Icon>
              <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" />
              {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.8a7.4 7.4 0 0 1 0 10.4" />}
            </Icon>
          </button>
        </div>
      </div>
    </section>
  );
}

/** 이름은 누르면 할 일을 말한다. 브라우저가 소리를 막았으면 글자로 크게 보인다. */
export function PlayButton() {
  const { music } = useMusic();
  const { status } = useMusicState();
  const blocked = status === "blocked";
  const play = blocked || status === "paused";
  return (
    <button
      type="button"
      className="song-button"
      data-wide={blocked || undefined}
      aria-label={blocked ? undefined : play ? "재생" : "일시정지"}
      onClick={music.toggle}
    >
      <Icon>{play ? <path d="M8 5.5v13l10.5-6.5Z" fill="currentColor" /> : <path d="M8.5 6v12M15.5 6v12" strokeWidth="3.4" />}</Icon>
      {blocked && "노래 켜기"}
    </button>
  );
}

export const Equalizer = () => (
  <span className="song-eq" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

export const NoteIcon = () => (
  <Icon>
    <path d="M9 18V6l10-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </Icon>
);

const Icon = ({ children }: { children: ReactNode }) => (
  <svg className="ols-wx" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

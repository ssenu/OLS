import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, useSyncExternalStore, type Ref } from "react";
import type { Song } from "../lib/types";
import { createMusic } from "../music/music";
import { createYouTubePlayer } from "../music/yt-adapter";

export type PreviewHandle = {
  /** 지금 재생 위치(초) */
  now(): number;
};

type Props = {
  song: Song;
  /** 정한 구간을 틀 수 있다. */
  partReady: boolean;
  /** 틀 수 없는 영상이거나, 플레이어를 만들지 못했다(그러면 code가 없다). */
  onFail: (code?: number) => void;
  ref?: Ref<PreviewHandle>;
};

const whole = (song: Song): Song => ({ ...song, start: null, end: null });

/** 노래를 처음부터 끝까지 듣거나, 정한 구간을 글에서처럼 듣는다. 플레이어 위에는 아무것도 얹지 않는다. */
export function SongPreview({ song, partReady, onFail, ref }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [{ player, music }] = useState(() => {
    const player = createYouTubePlayer(() => host.current!);
    return { player, music: createMusic(player, { preview: true }) };
  });
  const { status } = useSyncExternalStore(music.subscribe, music.getState, music.getState);
  const [part, setPart] = useState(false);
  const fail = useEffectEvent(onFail);
  const openWhole = useEffectEvent(() => music.open(whole(song)));

  useEffect(() => {
    const stop = player.onEvent((event, code) => event === "error" && fail(code));
    const onVisibility = () => music.setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    openWhole();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      music.close();
      player.destroy();
    };
  }, [player, music]);

  // 구간을 듣는 중에 고치면 바로 따른다.
  useEffect(() => {
    if (part && partReady) music.retime(song.start, song.end);
  }, [music, part, partReady, song.start, song.end]);

  useImperativeHandle(ref, () => ({ now: () => Math.floor(player.currentTime()) }), [player]);

  const on = status === "loading" || status === "playing";

  function playWhole() {
    if (on && !part) return music.toggle();
    setPart(false);
    music.retime(null, null);
    if (!on) music.toggle();
  }

  function playPart() {
    if (on && part) return music.toggle();
    setPart(true);
    music.restart(song);
  }

  return (
    <>
      <div ref={host} className="write-player" />
      <div className="info-line info-listen">
        <button type="button" onClick={playWhole}>
          {on && !part ? "일시정지" : "전체 듣기"}
        </button>
        <button type="button" disabled={!partReady} onClick={playPart}>
          {on && part ? "일시정지" : "구간 들어보기"}
        </button>
      </div>
      {status === "blocked" && <p className="info-note">소리가 안 나면 위의 유튜브 화면에서 재생을 눌러 주세요</p>}
    </>
  );
}

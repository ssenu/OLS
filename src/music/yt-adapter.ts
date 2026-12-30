import type { PlayerAdapter, PlayerEvent } from "./music";

// 유튜브 IFrame Player API를 PlayerAdapter로 감싼다.

const API_URL = "https://www.youtube.com/iframe_api";
/** 스크립트는 왔는데 플레이어가 준비되지 않을 때(막는 확장 프로그램 등) 포기하는 시간 */
const READY_TIMEOUT_MS = 20_000;
/** 유튜브가 허용하는 가장 작은 크기 */
const SIZE = 200;

/** 이 파일이 쓰는 것만 적은 YT.Player. onReady 전에는 메서드가 없다. */
type YTPlayer = {
  loadVideoById(videoId: string, start: number): void;
  cueVideoById(videoId: string, start: number): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  /** 영상의 정보가 오기 전에는 0 */
  getDuration(): number;
  destroy(): void;
};

type YTApi = {
  Player: new (
    target: HTMLElement,
    options: {
      width: number;
      height: number;
      playerVars: { playsinline: 1 };
      events: {
        onReady(event: { target: YTPlayer }): void;
        onStateChange(event: { data: number }): void;
        onAutoplayBlocked(): void;
        onError(event: { data: number }): void;
      };
    },
  ) => unknown;
};

declare global {
  interface Window {
    YT?: YTApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

/** YT.PlayerState 가운데 알릴 것. 시작 전(-1)과 불러오는 중(3)은 알리지 않는다. */
const EVENTS: Partial<Record<number, PlayerEvent>> = { 0: "ended", 1: "playing", 2: "paused" };

let api: Promise<YTApi> | undefined;

/** 스크립트를 한 번만 받는다. 실패하면 다음에 부를 때 다시 받는다. */
function loadApi(): Promise<YTApi> {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement("script");
    script.src = API_URL;
    script.onerror = () => {
      script.remove();
      api = undefined;
      reject(new Error("유튜브 스크립트를 받지 못했어요."));
    };
    document.head.append(script);
  });
  return api;
}

export type YouTubePlayer = PlayerAdapter & {
  /** 스크립트를 받고 플레이어를 만들어 둔다. 재생은 하지 않는다. load()는 이것을 알아서 부른다. */
  prepare(): void;
  /** 플레이어를 없앤다. 소리도 바로 멈춘다. 다시 load()를 부르면 새로 만든다. */
  destroy(): void;
};

/** host 안에 플레이어를 하나 만든다. host는 prepare()나 load()를 처음 부를 때 화면에 있어야 한다. */
export function createYouTubePlayer(host: () => HTMLElement): YouTubePlayer {
  const listeners = new Set<(event: PlayerEvent, code?: number) => void>();
  const emit = (event: PlayerEvent, code?: number) => {
    for (const listener of [...listeners]) listener(event, code);
  };

  /** 준비된 뒤에만 있다. */
  let player: YTPlayer | null = null;
  /** 만들고 있거나 만든 플레이어마다 하나. 없앤 플레이어가 뒤늦게 보낸 소식을 가려낸다. */
  let current: object | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  /** 준비되기 전에 부른 것 가운데 아직 뜻이 있는 것. 종류마다 마지막 하나만 남긴다. */
  let held: { video?: { id: string; start: number; autoplay: boolean }; volume?: number; muted?: boolean } = {};

  function giveUp() {
    clearTimeout(readyTimer);
    if (!held.video) return;
    held.video = undefined;
    emit("error");
  }

  function onReady(ready: YTPlayer) {
    clearTimeout(readyTimer);
    player = ready;
    const { video, volume, muted } = held;
    held = {};
    if (muted !== undefined) adapter.setMuted(muted);
    if (volume !== undefined) adapter.setVolume(volume);
    if (video) adapter.load(video.id, video.start, video.autoplay);
  }

  async function prepare() {
    if (current) return;
    const mine = {};
    const wanted = () => current === mine;
    current = mine;
    try {
      const { Player } = await loadApi();
      if (!wanted()) return;
      // 플레이어는 이 요소를 iframe으로 바꿔 놓는다.
      const target = document.createElement("div");
      host().append(target);
      new Player(target, {
        width: SIZE,
        height: SIZE,
        playerVars: { playsinline: 1 },
        events: {
          onReady: (event) => (wanted() ? onReady(event.target) : event.target.destroy()),
          onStateChange: ({ data }) => {
            const event = EVENTS[data];
            if (event && wanted()) emit(event);
          },
          onAutoplayBlocked: () => wanted() && emit("blocked"),
          onError: ({ data }) => wanted() && emit("error", data),
        },
      });
    } catch {
      if (!wanted()) return;
      current = null;
      giveUp();
    }
  }

  const adapter: YouTubePlayer = {
    prepare,

    destroy() {
      clearTimeout(readyTimer);
      current = null;
      held = {};
      player?.destroy();
      player = null;
    },

    load(id, start, autoplay) {
      if (player) return autoplay ? player.loadVideoById(id, start) : player.cueVideoById(id, start);
      held.video = { id, start, autoplay };
      clearTimeout(readyTimer);
      readyTimer = setTimeout(giveUp, READY_TIMEOUT_MS);
      prepare();
    },
    play() {
      if (player) player.playVideo();
      else if (held.video) held.video.autoplay = true;
    },
    pause() {
      if (player) player.pauseVideo();
      else if (held.video) held.video.autoplay = false;
    },
    seek(seconds) {
      if (player) player.seekTo(seconds, true);
      else if (held.video) held.video.start = seconds;
    },
    setVolume(volume) {
      if (player) player.setVolume(volume);
      else held.volume = volume;
    },
    setMuted(on) {
      if (!player) held.muted = on;
      else if (on) player.mute();
      else player.unMute();
    },
    currentTime: () => player?.getCurrentTime() ?? held.video?.start ?? 0,
    duration: () => player?.getDuration() ?? 0,
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return adapter;
}

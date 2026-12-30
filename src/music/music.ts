import type { Song } from "../lib/types";

// 노래를 언제 켜고 끄고, 소리를 어떻게 키우고 줄일지 정한다. React도 유튜브도 모른다.

export const FADE_IN_MS = 3000;
export const FADE_OUT_MS = 1500;
export const TARGET_VOLUME = 60;
/** 이 시간 안에 소리가 나지 않으면 브라우저가 막은 것으로 본다. */
export const BLOCK_TIMEOUT_MS = 4000;

/**
 * 켤 때의 음량. 거의 들리지 않는다.
 * 0이면 Chrome이 소리 없는 영상으로 보고 막지 않다가, 소리가 커지는 순간 멈춘다. 그러면 막혔다는 소식도 오지 않는다.
 */
const START_VOLUME = 1;
/** 저절로 켜진 노래가 이 안에 멈추면 방문자가 아니라 브라우저가 멈춘 것으로 본다. */
const BARRED_MS = 1000;

/** 재생 위치를 확인하는 간격 */
const POLL_MS = 200;
/** 소리를 키우거나 줄일 때 음량을 바꾸는 간격 */
const STEP_MS = 50;
/** 자리를 옮긴 뒤 이만큼은 예전 위치가 보일 수 있다. */
const SEEK_SETTLE_MS = 1000;
/** 옮긴 자리에서 이만큼(초) 안이면 옮겨 간 것으로 본다. */
const NEAR = 1.5;
/** 끝으로 옮겨도 이만큼(초) 앞이다. 끝에 놓으면 옮기자마자 처음으로 돌아간다. */
const BEFORE_END = 0.5;
/** 폰은 화면을 끌 때 영상부터 멈추기도 한다. 멈추고 이 안에 화면이 가려지면 방문자가 멈춘 것이 아니다. */
const HIDE_RACE_MS = 500;

const STORAGE_KEY = "ols-music";

export type PlayerEvent = "playing" | "paused" | "ended" | "blocked" | "error";

export interface PlayerAdapter {
  load(videoId: string, start: number, autoplay: boolean): void;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** 0에서 100까지 */
  setVolume(volume: number): void;
  setMuted(on: boolean): void;
  /** 재생 위치(초). 광고가 나오는 동안에는 움직이지 않는다. */
  currentTime(): number;
  /** 곡의 길이(초). 아직 모르면 0 */
  duration(): number;
  /** code: "error"일 때 플레이어가 알려준 번호. 플레이어를 만들지 못했으면 없다. */
  onEvent(listener: (event: PlayerEvent, code?: number) => void): () => void;
}

export type MusicState = {
  status: "idle" | "loading" | "playing" | "paused" | "blocked" | "error";
  /** 열린 글의 노래 */
  song: Song | null;
};

/** 들려줄 구간의 처음부터 몇 초인지와, 그 구간의 길이. 길이를 모르면 length가 0이다. */
export type Progress = { at: number; length: number };
const NOWHERE: Progress = { at: 0, length: 0 };

export type Music = {
  /** 앞 노래가 있으면 줄인 뒤에 새 노래를 켠다. null이면 close()와 같다. */
  open(song: Song | null): void;
  close(): void;
  /** 재생과 일시정지. 막혔을 때는 재생. */
  toggle(): void;
  /** 구간의 처음부터 seconds초인 곳으로 옮긴다. 멈춰 있으면 멈춘 채로 옮긴다. */
  seekTo(seconds: number): void;
  setPageHidden(hidden: boolean): void;
  /** 멈춰 있었어도 이 노래를 시작 지점부터 켠다. 나머지는 open과 같다. */
  restart(song: Song): void;
  /** 열린 노래의 제목과 가수만 바꾼다. 노래는 끊기지 않는다. */
  rename(title: string, artist: string): void;
  /** 열린 노래의 구간만 바꾼다. 노래는 끊기지 않고, 지금부터 새 구간을 따른다. */
  retime(start: number | null, end: number | null): void;
  /** 바뀌기 전까지는 같은 객체를 준다. */
  getState(): MusicState;
  /** 이것도 바뀌기 전까지는 같은 객체이고, 바뀌면 subscribe로 알린다. */
  getProgress(): Progress;
  subscribe(listener: () => void): () => void;
};

/** 방문자가 일시정지해 두었는지. 그 방문 동안 다음 글에서도 지킨다. */
function recall(): boolean {
  let saved: { paused?: unknown } | null = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    // 저장소를 못 쓰는 브라우저에서는 이 화면에서만 기억한다.
  }
  return saved?.paused === true;
}

/**
 * preview: 글쓰기 화면의 미리듣기. 방문자의 선택을 읽지도 남기지도 않는다. 여기서 멈춘 것 때문에 글이 조용히 열리면 안 된다.
 * 붙여넣은 노래가 저절로 켜지지 않게 멈춘 채로 시작한다.
 */
export function createMusic(player: PlayerAdapter, { preview = false } = {}): Music {
  /** 방문자가 멈춰 두었다. */
  let paused = preview || recall();
  let state: MusicState = { status: "idle", song: null };
  let progress = NOWHERE;
  const listeners = new Set<() => void>();

  let pageHidden = false;
  /** 앞 노래가 줄어드는 중. 다 줄면 그때 열려 있는 글의 노래를 부른다. */
  let leaving = false;
  /** 유튜브가 기억하는 음소거를 풀었는지. 한 번만 풀어서, 유튜브 화면에서 끈 소리를 다시 켜지 않는다. */
  let unmuted = false;
  /** 부른 노래가 한 번이라도 재생됐는지. 그 전에는 플레이어가 앞 노래의 위치와 길이를 말할 수 있다. */
  let started = false;
  /** 곡 전체의 길이(초). 모르면 0 */
  let total = 0;
  /** 플레이어를 마지막으로 보낸 자리와 그때 */
  let aim = 0;
  let aimedAt = -Infinity;

  let volume = 0;
  /** 소리가 향하는(또는 이미 닿은) 음량. 멈춰 있으면 null. */
  let goal: number | null = null;
  let fadeTimer: ReturnType<typeof setInterval> | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let blockTimer: ReturnType<typeof setTimeout> | undefined;

  let pausedOutsideAt = -Infinity;
  /** 저절로 켜진 노래가 처음 재생된 때. 아직이면 null, 방문자가 켜거나 끈 노래면 -Infinity. */
  let startedAt: number | null = null;
  /** 멈춰 있는데 곡의 끝에 가 있다. 그대로 켜면 정한 시작 지점이 아니라 0초부터 나온다. */
  let atEnd = false;

  function set(change: Partial<MusicState>) {
    const next = { ...state, ...change };
    const same = next.status === state.status && next.song === state.song;
    if (!same) state = next;
    const now = measure();
    const still = now.at === progress.at && now.length === progress.length;
    if (!still) progress = now;
    if (same && still) return;
    for (const listener of [...listeners]) listener();
  }

  /** 재생 위치(초). 자리를 옮긴 직후에 예전 위치가 보이면 옮긴 자리로 본다. */
  function where(): number {
    const now = player.currentTime();
    const settling = performance.now() - aimedAt < SEEK_SETTLE_MS && Math.abs(now - aim) > NEAR;
    return !started || settling ? aim : now;
  }

  function measure(): Progress {
    const { song } = state;
    if (!song) return NOWHERE;
    if (started) total = player.duration() || total;
    const start = song.start ?? 0;
    const length = Math.max(0, (song.end ?? total) - start);
    return { at: Math.max(0, Math.min(where() - start, length)), length };
  }

  function remember(choice: boolean) {
    paused = choice;
    if (preview) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ paused }));
    } catch {
      // recall과 같다.
    }
  }

  function halt() {
    clearInterval(fadeTimer);
    clearInterval(pollTimer);
    clearTimeout(blockTimer);
    goal = null;
  }

  function fade(to: number, ms: number, done?: () => void) {
    const from = volume;
    const began = performance.now();
    const step = () => {
      const progress = Math.min(1, (performance.now() - began) / ms);
      volume = from + (to - from) * progress;
      player.setVolume(Math.round(volume));
      if (progress < 1) return;
      clearInterval(fadeTimer);
      done?.();
    };
    clearInterval(fadeTimer);
    goal = to;
    fadeTimer = setInterval(step, STEP_MS);
    step();
  }

  /** 재생 위치를 보고 소리를 키우거나 줄이거나 시작 지점으로 돌아간다. */
  function follow() {
    set({});
    const { end } = state.song!;
    const left = end === null ? Infinity : (end - where()) * 1000;
    if (left <= 0) return rewind();
    const to = left <= FADE_OUT_MS ? 0 : TARGET_VOLUME;
    if (goal === to) return;
    if (to === 0) fade(0, left);
    // 멈췄다가 다시 켠 것이면 그때의 음량에서 마저 커진다. 다 커져 있었으면 건드리지 않는다.
    else if (volume < TARGET_VOLUME) fade(TARGET_VOLUME, FADE_IN_MS * (1 - volume / TARGET_VOLUME));
    else goal = TARGET_VOLUME;
  }

  function quiet() {
    volume = START_VOLUME;
    player.setVolume(volume);
  }

  /** 다음에 볼 자리를 적어 둔다. 플레이어는 조금 뒤에 따라온다. */
  function head(to: number) {
    atEnd = false;
    aim = to;
    aimedAt = performance.now();
  }

  function seekToStart() {
    head(state.song!.start ?? 0);
    // 끝난 곡은 옮기는 순간 재생되므로 소리부터 줄인다.
    quiet();
    player.seek(aim);
  }

  function rewind() {
    seekToStart();
    fade(TARGET_VOLUME, FADE_IN_MS);
  }

  /** 곧 소리가 날 것이다. 나지 않으면 막힌 것이다. */
  function expectSound() {
    clearTimeout(blockTimer);
    blockTimer = setTimeout(() => set({ status: "blocked" }), BLOCK_TIMEOUT_MS);
    set({ status: "loading" });
  }

  /** 앞 노래가 조용해졌다. 열린 글의 노래를 부르고, 열린 글이 없으면 멈춘다. */
  function arrive() {
    halt();
    leaving = false;
    atEnd = false;
    startedAt = paused ? -Infinity : null;
    const { song } = state;
    if (!song) return player.pause();

    const autoplay = !paused && !pageHidden;
    if (autoplay) expectSound();
    else set({ status: "paused" });
    if (!unmuted) player.setMuted(false);
    unmuted = true;
    // 재생이 시작됐다는 소식은 소리보다 늦게 올 수 있어서 미리 줄여 둔다.
    quiet();
    // 앞 노래가 줄어드는 동안 구간이 바뀌었을 수 있다.
    head(song.start ?? 0);
    player.load(song.videoId, aim, autoplay);
  }

  function change(song: Song | null) {
    if (!song && !state.song) return;
    const audible = state.status === "playing";
    started = false;
    total = 0;
    aim = song?.start ?? 0;
    set({ song, status: !song ? "idle" : paused ? "paused" : "loading" });
    // 이미 줄어드는 중이면 무엇을 부를지만 바뀐다.
    if (leaving) return;
    halt();
    if (!audible) return arrive();
    leaving = true;
    fade(0, FADE_OUT_MS, arrive);
  }

  function resume() {
    expectSound();
    if (atEnd) seekToStart();
    else if (volume < START_VOLUME) quiet();
    player.play();
  }

  function onPlaying() {
    if (leaving || state.status === "playing") return;
    // 닫은 뒤에, 또는 가려진 동안에 뒤늦게 시작했다.
    if (!state.song || state.status === "error") return player.pause();
    started = true;
    if (pageHidden) {
      player.pause();
      return set({ status: "paused" });
    }
    if (paused) remember(false);
    clearTimeout(blockTimer);
    startedAt ??= performance.now();
    // 유튜브 화면의 다시 재생을 눌렀다. 끝에서 다른 곳으로 끌어 온 것이면 거기서 켠다.
    if (atEnd && player.currentTime() < (state.song.start ?? 0)) seekToStart();
    atEnd = false;
    set({ status: "playing" });
    pollTimer = setInterval(follow, POLL_MS);
    follow();
  }

  /** 우리가 멈춘 것은 이 소식이 오기 전에 상태가 바뀌어 있다. 남는 것은 방문자가 유튜브 화면에서 멈췄거나, 브라우저가 멈춘 것이다. */
  function onPaused() {
    if (pageHidden || (!leaving && state.status !== "playing")) return;
    const barred = startedAt !== null && performance.now() - startedAt < BARRED_MS;
    if (state.song && !barred) {
      remember(true);
      pausedOutsideAt = performance.now();
    }
    if (leaving) return arrive();
    halt();
    set({ status: barred ? "blocked" : "paused" });
  }

  function onEnded() {
    if (leaving) return arrive();
    if (state.status !== "playing") {
      atEnd = true;
      return;
    }
    rewind();
    player.play();
  }

  function onBlocked() {
    if (leaving || state.status !== "loading") return;
    clearTimeout(blockTimer);
    set({ status: "blocked" });
  }

  function onError() {
    if (leaving) return arrive();
    if (!state.song) return;
    halt();
    set({ status: "error" });
  }

  const handlers: Record<PlayerEvent, () => void> = { playing: onPlaying, paused: onPaused, ended: onEnded, blocked: onBlocked, error: onError };
  player.onEvent((event) => handlers[event]());

  return {
    open: change,
    close: () => change(null),

    toggle() {
      const { status } = state;
      startedAt = -Infinity;
      if (status === "playing" || status === "loading") {
        remember(true);
        if (leaving) return arrive();
        halt();
        player.pause();
        set({ status: "paused" });
      } else if (status === "paused" || status === "blocked") {
        remember(false);
        resume();
      }
    },

    seekTo(seconds) {
      const { song, status } = state;
      if (!song || leaving || progress.length === 0) return;
      const ended = atEnd;
      head((song.start ?? 0) + Math.max(0, Math.min(seconds, progress.length - BEFORE_END)));
      if ((started && !ended) || status === "loading") player.seek(aim);
      else {
        // 유튜브는 켜진 적이 없거나 끝난 영상을 옮기면 켜 버린다. 그 자리로 다시 준비만 해 둔다.
        started = false;
        player.load(song.videoId, aim, false);
      }
      if (status === "playing") follow();
      else set({});
    },

    setPageHidden(hidden) {
      if (hidden === pageHidden) return;
      pageHidden = hidden;
      const { status } = state;
      if (!hidden) {
        if (status === "paused" && !paused) resume();
        return;
      }
      if (performance.now() - pausedOutsideAt < HIDE_RACE_MS) remember(false);
      if (leaving) return arrive();
      if (status !== "playing" && status !== "loading" && status !== "blocked") return;
      halt();
      player.pause();
      // 막힌 것은 돌아와도 방문자가 눌러야 한다.
      if (status !== "blocked") set({ status: "paused" });
    },

    restart(song) {
      remember(false);
      change(song);
    },

    rename(title, artist) {
      const { song } = state;
      if (song && (song.title !== title || song.artist !== artist)) set({ song: { ...song, title, artist } });
    },

    retime(start, end) {
      const { song } = state;
      if (song && (song.start !== start || song.end !== end)) set({ song: { ...song, start, end } });
    },

    getState: () => state,
    getProgress: () => progress,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

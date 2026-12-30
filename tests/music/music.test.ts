import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Song } from "../../src/lib/types";
import { BLOCK_TIMEOUT_MS, createMusic, FADE_IN_MS, FADE_OUT_MS, TARGET_VOLUME, type Music, type PlayerEvent } from "../../src/music/music";

/** 부른 것을 적어 두기만 하는 플레이어. 이벤트와 재생 위치는 시험이 정한다. */
function fakePlayer() {
  const listeners = new Set<(event: PlayerEvent) => void>();
  return {
    time: 0,
    /** 곡의 길이(초). 0이면 아직 모른다. */
    length: 253,
    load: vi.fn<(videoId: string, start: number, autoplay: boolean) => void>(),
    play: vi.fn(),
    pause: vi.fn(),
    seek: vi.fn<(seconds: number) => void>(),
    setVolume: vi.fn<(volume: number) => void>(),
    setMuted: vi.fn<(on: boolean) => void>(),
    currentTime() {
      return this.time;
    },
    duration() {
      return this.length;
    },
    onEvent(listener: (event: PlayerEvent) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit(event: PlayerEvent) {
      for (const listener of listeners) listener(event);
    },
  };
}

const song: Song = { videoId: "vid", title: "밤편지", artist: "아이유", start: null, end: null };
const [A, B, C] = ["A", "B", "C"].map((videoId) => ({ ...song, videoId })) as [Song, Song, Song];

let p: ReturnType<typeof fakePlayer>;
let m: Music;

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  p = fakePlayer();
  m = createMusic(p);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = (ms: number) => vi.advanceTimersByTime(ms);
const vol = () => p.setVolume.mock.lastCall?.[0];
const status = () => m.getState().status;
const loaded = () => p.load.mock.calls.map(([videoId]) => videoId);

/** 노래를 열고 다 커질 때까지 기다린다. */
function playing(change: Partial<Song> = {}) {
  const opened = { ...song, ...change };
  p.time = opened.start ?? 0;
  m.open(opened);
  p.emit("playing");
  tick(FADE_IN_MS);
  expect(vol()).toBe(TARGET_VOLUME);
}

test("만들기만 해서는 플레이어를 건드리지 않는다", () => {
  m.close();
  m.setPageHidden(true);
  m.setPageHidden(false);
  tick(10_000);
  for (const method of [p.load, p.play, p.pause, p.seek, p.setVolume, p.setMuted]) expect(method).not.toHaveBeenCalled();
  expect(m.getState()).toEqual({ status: "idle", song: null });
  expect(m.getProgress()).toEqual({ at: 0, length: 0 });
});

describe("커지고 작아지기", () => {
  test("재생이 시작되면 3초에 걸쳐 들릴 듯 말 듯한 소리에서 60으로", () => {
    m.open(song);
    expect(status()).toBe("loading");
    // 시작하기 전에 줄여 두지 않으면 첫 순간이 크게 들린다. 0이면 브라우저가 소리 없는 영상으로 보고 막지 않다가, 커질 때 멈춘다.
    expect(vol()).toBe(1);
    expect(p.setVolume.mock.invocationCallOrder[0]).toBeLessThan(p.load.mock.invocationCallOrder[0]!);
    p.emit("playing");
    expect(status()).toBe("playing");
    expect(vol()).toBe(1);
    tick(1500);
    expect(vol()).toBeCloseTo(30, -1);
    tick(1500);
    expect(vol()).toBe(60);
  });

  test("커지는 동안 다시 온 playing은 처음부터 다시 키우지 않는다", () => {
    m.open(song);
    p.emit("playing");
    tick(1500);
    p.emit("playing");
    expect(vol()).toBeCloseTo(30, -1);
    tick(1500);
    expect(vol()).toBe(60);
  });

  test("다 커진 뒤에는 음량을 건드리지 않는다", () => {
    playing({ start: 65, end: 108 });
    p.setVolume.mockClear();
    p.time = 80;
    tick(20_000);
    p.emit("playing");
    tick(5000);
    expect(p.setVolume).not.toHaveBeenCalled();
  });

  test("닫으면 1.5초에 걸쳐 0이 되고 멈춘다", () => {
    playing();
    m.close();
    expect(m.getState()).toMatchObject({ status: "idle", song: null });
    tick(750);
    expect(vol()).toBeCloseTo(30, -1);
    tick(650);
    expect(p.pause).not.toHaveBeenCalled();
    tick(100);
    expect(vol()).toBe(0);
    expect(p.pause).toHaveBeenCalledTimes(1);
  });

  test("커지는 중에 닫으면 그 크기에서부터 작아진다", () => {
    m.open(song);
    p.emit("playing");
    tick(1500);
    p.setVolume.mockClear();
    m.close();
    tick(FADE_OUT_MS);
    const volumes = p.setVolume.mock.calls.map(([volume]) => volume);
    expect(Math.max(...volumes)).toBeLessThanOrEqual(31);
    expect(volumes).toEqual([...volumes].sort((a, b) => b - a));
    expect(vol()).toBe(0);
    expect(p.pause).toHaveBeenCalledTimes(1);
  });

  test("시작하기 전에 닫으면 바로 멈춘다", () => {
    m.open(song);
    m.close();
    expect(p.pause).toHaveBeenCalledTimes(1);
    expect(status()).toBe("idle");
    tick(BLOCK_TIMEOUT_MS * 2);
    expect(status()).toBe("idle");
  });

  test("open(null)은 close()와 같다", () => {
    playing();
    m.open(null);
    expect(m.getState()).toMatchObject({ status: "idle", song: null });
    tick(1400);
    expect(p.pause).not.toHaveBeenCalled();
    tick(100);
    expect(p.pause).toHaveBeenCalledTimes(1);
  });
});

describe("구간", () => {
  test("정한 지점에서 시작한다", () => {
    m.open({ ...song, start: 65, end: 108 });
    expect(p.load).toHaveBeenCalledWith("vid", 65, true);
  });

  test("끝 1.5초 전부터 작아지고, 끝에서 시작으로 돌아가 다시 커진다", () => {
    playing({ start: 65, end: 108 });
    p.time = 106.5;
    tick(400);
    expect(vol()).toBeLessThan(60);
    p.time = 108;
    tick(200);
    expect(p.seek).toHaveBeenCalledWith(65);
    p.time = 65;
    tick(3000);
    expect(vol()).toBe(60);
    expect(status()).toBe("playing");
    expect(p.seek).toHaveBeenCalledTimes(1);
  });

  test("끝에 닿을 때 소리는 0이다", () => {
    playing({ start: 65, end: 108 });
    for (p.time = 106; p.time < 108; p.time += 0.1) tick(100);
    expect(p.setVolume.mock.calls.at(-2)![0]).toBeLessThan(10);
    tick(200);
    expect(p.seek).toHaveBeenCalledWith(65);
  });

  test("자리를 옮긴 직후에 예전 위치가 보여도 한 번만 돌아간다", () => {
    playing({ start: 65, end: 108 });
    p.time = 108;
    tick(600);
    expect(p.seek).toHaveBeenCalledTimes(1);
    p.time = 65;
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("시간이 아니라 곡의 위치로 판단한다. 광고로 위치가 멈춰 있으면 돌아가지 않는다", () => {
    playing({ start: 65, end: 108 });
    tick(120_000);
    expect(p.seek).not.toHaveBeenCalled();
    expect(vol()).toBe(60);
  });

  test("작아지는 동안 방문자가 앞으로 되돌리면 다시 커진다", () => {
    playing({ start: 65, end: 108 });
    p.time = 107;
    tick(600);
    expect(vol()).toBeLessThan(60);
    p.time = 80;
    tick(FADE_IN_MS + 200);
    expect(vol()).toBe(60);
    expect(p.seek).not.toHaveBeenCalled();
  });

  test("끝을 안 정하면 곡이 끝날 때 시작으로", () => {
    playing({ start: 65, end: null });
    p.emit("ended");
    expect(p.seek).toHaveBeenCalledWith(65);
    expect(p.play).toHaveBeenCalled();
    expect(vol()).toBe(1);
    p.emit("playing");
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("멈춰 둔 채 끝까지 끌어다 놓았으면, 켤 때 시작 지점부터", () => {
    playing({ start: 65, end: null });
    m.toggle();
    p.emit("paused");
    p.time = 240;
    p.emit("ended");
    expect(status()).toBe("paused");
    expect(p.seek).not.toHaveBeenCalled();

    m.toggle();
    expect(p.seek).toHaveBeenCalledWith(65);
    // 유튜브는 끝난 곡을 옮기면 바로 재생하므로, 소리부터 줄여 둔다.
    expect(vol()).toBe(1);
    expect(p.setVolume.mock.invocationCallOrder.at(-1)).toBeLessThan(p.seek.mock.invocationCallOrder[0]!);
    expect(p.seek.mock.invocationCallOrder[0]).toBeLessThan(p.play.mock.invocationCallOrder[0]!);
    p.time = 65;
    p.emit("playing");
    tick(3000);
    expect(vol()).toBe(60);

    // 다음에 멈췄다 켜는 것은 평소대로 그 자리에서.
    m.toggle();
    m.toggle();
    expect(p.seek).toHaveBeenCalledTimes(1);

    // 끝에 둔 채 글을 넘겼으면 다음 곡과는 상관없다.
    m.toggle();
    p.emit("ended");
    m.open(B);
    m.toggle();
    expect(p.seek).toHaveBeenCalledTimes(1);
  });

  test("끝에서 유튜브의 다시 재생을 눌러도 시작 지점부터. 가운데로 끌어 온 것은 그대로", () => {
    playing({ start: 65, end: null });
    p.emit("paused");
    p.emit("ended");
    p.time = 0;
    p.emit("playing");
    expect(status()).toBe("playing");
    expect(p.seek).toHaveBeenCalledWith(65);
    p.time = 65;
    tick(3000);
    expect(vol()).toBe(60);

    p.emit("paused");
    p.emit("ended");
    p.time = 120;
    p.emit("playing");
    tick(1000);
    m.toggle();
    m.toggle();
    expect(p.seek).toHaveBeenCalledTimes(1);
  });

  test("끝나는 순간 화면이 가려졌으면, 돌아왔을 때 시작 지점부터", () => {
    playing({ start: 65, end: null });
    m.setPageHidden(true);
    p.emit("ended");
    m.setPageHidden(false);
    expect(p.seek).toHaveBeenCalledWith(65);
    expect(p.play).toHaveBeenCalledTimes(1);
  });

  test("구간이 돌아가는 중에 닫아도 1.5초 뒤에 멈춘다", () => {
    playing({ start: 65, end: 108 });
    p.time = 107;
    tick(400);
    m.close();
    p.time = 110;
    tick(FADE_OUT_MS);
    expect(vol()).toBe(0);
    expect(p.pause).toHaveBeenCalledTimes(1);
    expect(p.seek).not.toHaveBeenCalled();
  });
});

describe("글 넘기기", () => {
  test("글을 넘기면 줄어든 뒤 새 곡", () => {
    playing(A);
    m.open(B);
    expect(m.getState()).toMatchObject({ status: "loading", song: B });
    expect(p.load).toHaveBeenCalledTimes(1);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);
    // 다 줄어든 뒤에, 다시 들릴 듯 말 듯한 소리로 부른다.
    expect(p.setVolume.mock.calls.slice(-2)).toEqual([[0], [1]]);
    p.emit("playing");
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("닫고 바로 여는 것도 넘기는 것과 같다", () => {
    playing(A);
    m.close();
    m.open(B);
    tick(1400);
    expect(loaded()).toEqual(["A"]);
    tick(100);
    expect(loaded()).toEqual(["A", "B"]);
    tick(1000);
    expect(status()).toBe("loading");
    expect(p.pause).not.toHaveBeenCalled();
  });

  test("닫는 동안 같은 글을 다시 열면, 다 작아진 뒤 처음부터", () => {
    playing(A);
    m.close();
    tick(500);
    m.open(A);
    tick(1000);
    expect(p.load.mock.calls).toEqual([["A", 0, true], ["A", 0, true]]);
  });

  test("빠르게 여닫아도 마지막 것만 남는다", () => {
    m.open(A);
    m.close();
    m.open(B);
    m.close();
    tick(5000);
    p.pause.mockClear();
    p.emit("playing");
    tick(100);
    expect(p.pause).toHaveBeenCalled();
    expect(m.getState().status).toBe("idle");
  });

  test("넘기기를 연타하면 가운데 곡은 부르지 않는다", () => {
    playing(A);
    m.open(B);
    tick(200);
    m.open(C);
    tick(5000);
    expect(loaded()).toEqual(["A", "C"]);
  });

  test("새 곡을 부른 직후에 늦게 온 앞 곡의 paused는 방문자의 선택이 아니다", () => {
    playing(A);
    m.open(B);
    tick(1500);
    p.emit("paused");
    expect(status()).toBe("loading");
    p.emit("playing");
    expect(status()).toBe("playing");
  });

  test("줄어드는 동안 앞 곡이 끝나면 기다리지 않는다", () => {
    playing(A);
    m.open(B);
    tick(300);
    p.emit("ended");
    expect(loaded()).toEqual(["A", "B"]);
    expect(p.seek).not.toHaveBeenCalled();
    tick(FADE_OUT_MS);
    expect(p.load).toHaveBeenCalledTimes(2);
  });
});

describe("방문자의 선택", () => {
  test("일시정지는 바로 멈추고, 다시 켜면 그 음량 그대로", () => {
    playing();
    p.setVolume.mockClear();
    m.toggle();
    expect(p.pause).toHaveBeenCalledTimes(1);
    expect(status()).toBe("paused");
    p.emit("paused");
    m.toggle();
    expect(p.play).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(status()).toBe("playing");
    tick(5000);
    expect(p.setVolume).not.toHaveBeenCalled();
  });

  test("커지는 중에 멈췄다가 켜면 그 음량에서 마저 커진다", () => {
    m.open(song);
    p.emit("playing");
    tick(1500);
    m.toggle();
    p.setVolume.mockClear();
    tick(5000);
    expect(p.setVolume).not.toHaveBeenCalled();
    m.toggle();
    p.emit("playing");
    expect(p.setVolume.mock.calls[0]![0]).toBeCloseTo(30, -1);
    tick(1500);
    expect(vol()).toBe(60);
  });

  test("일시정지한 방문자는 다음 글에서도 멈춘 채", () => {
    playing(A);
    m.toggle();
    m.open(B);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
    expect(status()).toBe("paused");
    tick(10_000);
    expect(status()).toBe("paused");

    m.toggle();
    expect(p.play).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(vol()).toBe(1);
    tick(3000);
    expect(vol()).toBe(60);
    // 다시 켰으니 그다음 글은 저절로 켜진다.
    m.open(C);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("C", 0, true);
  });

  test("시작하기 전에 누른 일시정지도 지킨다", () => {
    m.open(A);
    m.toggle();
    expect(p.pause).toHaveBeenCalledTimes(1);
    expect(status()).toBe("paused");
    tick(10_000);
    expect(status()).toBe("paused");
  });

  test("넘기는 중에 누르면 바로 조용해지고, 새 곡은 멈춘 채", () => {
    playing(A);
    m.open(B);
    tick(500);
    m.toggle();
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
    expect(status()).toBe("paused");
    tick(5000);
    expect(p.load).toHaveBeenCalledTimes(2);
  });

  test("유튜브 화면에서 멈춘 것도 단추와 같다. 거기서 다시 켜면 풀린다", () => {
    playing(A);
    p.emit("paused");
    expect(status()).toBe("paused");
    m.open(B);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);

    // 멈춘 채 준비된 새 곡을 유튜브 화면에서 켠다.
    p.emit("playing");
    expect(status()).toBe("playing");
    tick(3000);
    expect(vol()).toBe(60);
    m.open(C);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("C", 0, true);
  });

  test("넘기는 중에 유튜브 화면에서 멈춰도 새 곡은 멈춘 채", () => {
    playing(A);
    m.open(B);
    tick(300);
    p.emit("paused");
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
    expect(status()).toBe("paused");
  });

  test("닫아서 멈춘 것은 선택이 아니다", () => {
    playing(A);
    m.close();
    tick(1500);
    p.emit("paused");
    m.open(B);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);
  });

  test("새로고침해도 이어진다", () => {
    playing(A);
    m.toggle();

    p = fakePlayer();
    m = createMusic(p);
    m.open(B);
    expect(p.load).toHaveBeenCalledWith("B", 0, false);
    expect(status()).toBe("paused");
  });

  test("전에 음소거해 둔 기록은 무시하고, 일시정지 기록은 지킨다", () => {
    sessionStorage.setItem("ols-music", '{"paused":false,"muted":true}');
    m = createMusic(p);
    m.open(song);
    expect(p.setMuted).toHaveBeenCalledWith(false);
    expect(p.setMuted).not.toHaveBeenCalledWith(true);
    expect(p.load).toHaveBeenLastCalledWith("vid", 0, true);

    sessionStorage.setItem("ols-music", '{"paused":true,"muted":true}');
    p = fakePlayer();
    m = createMusic(p);
    m.open(song);
    expect(p.setMuted.mock.calls).toEqual([[false]]);
    expect(p.load).toHaveBeenLastCalledWith("vid", 0, false);
    // 유튜브 화면에서 끈 소리는 다음 글에서도 건드리지 않는다.
    m.open(B);
    expect(p.setMuted).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["읽고 쓸 때 던짐", () => vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse })],
    ["꺼낼 때부터 던짐", () => vi.spyOn(globalThis, "sessionStorage", "get").mockImplementation(refuse)],
    ["다른 값이 들어 있음", () => sessionStorage.setItem("ols-music", "{oops")],
  ])("sessionStorage를 못 써도 된다: %s", (_, breakStorage) => {
    breakStorage();
    try {
      m = createMusic(p);
      playing(A);
      m.toggle();
      m.open(B);
      expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
    } finally {
      vi.restoreAllMocks();
    }
  });
  function refuse(): never {
    throw new DOMException("접근할 수 없음", "SecurityError");
  }
});

describe("다른 탭, 화면 끄기", () => {
  test("다른 탭으로 가면 멈추고, 돌아오면 이어진다. 직접 멈췄으면 그대로", () => {
    playing(A);
    p.setVolume.mockClear();
    m.setPageHidden(true);
    expect(p.pause).toHaveBeenCalledTimes(1);
    p.emit("paused");
    tick(60_000);
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(status()).toBe("playing");
    expect(p.setVolume).not.toHaveBeenCalled();
    // 화면이 가려져서 멈춘 것은 선택이 아니다.
    m.open(B);
    tick(1500);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);

    p.emit("playing");
    m.toggle();
    p.play.mockClear();
    m.setPageHidden(true);
    m.setPageHidden(false);
    tick(5000);
    expect(p.play).not.toHaveBeenCalled();
    expect(status()).toBe("paused");
  });

  test("커지는 중에 가려졌다가 돌아오면 마저 커진다", () => {
    m.open(A);
    p.emit("playing");
    tick(1500);
    m.setPageHidden(true);
    p.setVolume.mockClear();
    tick(5000);
    expect(p.setVolume).not.toHaveBeenCalled();
    m.setPageHidden(false);
    p.emit("playing");
    tick(1500);
    expect(vol()).toBe(60);
  });

  test("닫아서 작아지는 중에 가려지면 바로 멈추고, 돌아와도 켜지지 않는다", () => {
    playing(A);
    m.close();
    tick(500);
    m.setPageHidden(true);
    expect(p.pause).toHaveBeenCalledTimes(1);
    m.setPageHidden(false);
    tick(5000);
    expect(p.play).not.toHaveBeenCalled();
    expect(p.load).toHaveBeenCalledTimes(1);
    expect(status()).toBe("idle");
  });

  test("넘기는 중에 가려지면 새 곡은 돌아왔을 때 켜진다", () => {
    playing(A);
    m.open(B);
    tick(500);
    m.setPageHidden(true);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
    tick(5000);
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);
    expect(status()).toBe("loading");
    p.emit("playing");
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("불러오는 중에 가려지면 늦게 시작해도 멈추고, 돌아오면 켜진다", () => {
    m.open(A);
    m.setPageHidden(true);
    expect(p.pause).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(p.pause).toHaveBeenCalledTimes(2);
    tick(10_000);
    expect(status()).not.toBe("blocked");
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(vol()).toBe(1);
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("가려진 탭에서 열린 글은 보일 때 켜진다. 누른 것이 없으니 이때도 0에서 시작하지 않는다", () => {
    m.setPageHidden(true);
    m.open(A);
    expect(p.load).toHaveBeenCalledWith("A", 0, false);
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);
    expect(vol()).toBe(1);
    p.emit("blocked");
    expect(status()).toBe("blocked");
  });

  test("구간 끝에서 소리가 0일 때 가려졌어도, 돌아와서 0으로 켜지 않는다", () => {
    playing({ start: 65, end: 108 });
    p.time = 107.9;
    tick(400);
    expect(vol()).toBe(0);
    m.setPageHidden(true);
    m.setPageHidden(false);
    expect(vol()).toBe(1);
    expect(p.setVolume.mock.invocationCallOrder.at(-1)).toBeLessThan(p.play.mock.invocationCallOrder[0]!);
  });

  test("폰이 화면을 끄며 먼저 멈춘 것은 방문자의 선택이 아니다", () => {
    playing(A);
    p.emit("paused");
    tick(100);
    m.setPageHidden(true);
    tick(60_000);
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);

    // 멈추고 한참 뒤에 탭을 옮겼으면 방문자가 멈춘 것이다.
    p.emit("playing");
    p.emit("paused");
    tick(3000);
    m.setPageHidden(true);
    m.setPageHidden(false);
    expect(p.play).toHaveBeenCalledTimes(1);
    expect(status()).toBe("paused");
  });

  test("막힌 채 다녀와도 막힌 그대로, 가려진 동안에는 켜지지 않는다", () => {
    m.open(A);
    p.emit("blocked");
    m.setPageHidden(true);
    p.emit("playing");
    expect(p.pause).toHaveBeenCalled();
    m.setPageHidden(false);
    p.play.mockClear();

    m.open(B);
    p.emit("blocked");
    m.setPageHidden(true);
    m.setPageHidden(false);
    expect(p.play).not.toHaveBeenCalled();
    expect(status()).toBe("blocked");
  });
});

describe("막힘과 오류", () => {
  test("막히면 blocked, 누르면 재생", () => {
    m.open(A);
    p.emit("blocked");
    expect(m.getState().status).toBe("blocked");
    m.toggle();
    expect(p.play).toHaveBeenCalled();
    p.emit("playing");
    expect(status()).toBe("playing");
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("4초 안에 시작하지 않으면 blocked", () => {
    m.open(A);
    tick(3900);
    expect(status()).toBe("loading");
    tick(100);
    expect(status()).toBe("blocked");
    // 눌러도 시작하지 않으면 다시 막힌 것으로 보인다.
    m.toggle();
    expect(status()).toBe("loading");
    tick(4000);
    expect(status()).toBe("blocked");
  });

  test("막힌 것으로 본 뒤에 시작해도 평소처럼 커진다", () => {
    m.open(A);
    tick(6000);
    expect(status()).toBe("blocked");
    p.emit("playing");
    expect(status()).toBe("playing");
    expect(vol()).toBe(1);
    tick(3000);
    expect(vol()).toBe(60);
    tick(10_000);
    expect(status()).toBe("playing");
  });

  // 브라우저가 소리 없이 시작하게 해 준 뒤, 소리가 커지자마자 멈추는 일이 있다.
  test("저절로 켜지자마자 멈추면 막힌 것이고, 방문자의 선택으로 남기지 않는다", () => {
    m.open(A);
    p.emit("playing");
    tick(50);
    p.emit("paused");
    expect(status()).toBe("blocked");
    p.setVolume.mockClear();
    tick(5000);
    expect(p.setVolume).not.toHaveBeenCalled();

    // 다음 글로 넘기며 누른 것이 있으니 이제는 저절로 켜진다.
    m.open(B);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);

    // 새로고침해도 멈춘 채로 시작하지 않는다.
    p = fakePlayer();
    m = createMusic(p);
    m.open(A);
    expect(p.load).toHaveBeenCalledWith("A", 0, true);
    p.emit("playing");
    p.emit("paused");
    m.toggle();
    expect(p.play).toHaveBeenCalledTimes(1);
    p.emit("playing");
    expect(status()).toBe("playing");
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("가려진 탭에서 열렸다가 보일 때 켜진 것도 같다", () => {
    m.setPageHidden(true);
    m.open(A);
    tick(60_000);
    m.setPageHidden(false);
    p.emit("playing");
    tick(100);
    p.emit("paused");
    expect(status()).toBe("blocked");
    m.open(B);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);
  });

  test("켜지고 1초가 지나서 멈춘 것은 방문자의 선택이다", () => {
    m.open(A);
    p.emit("playing");
    tick(900);
    // 잠깐 끊겼다 이어져도 처음 켜진 때부터 센다.
    p.emit("playing");
    tick(100);
    p.emit("paused");
    expect(status()).toBe("paused");
    m.open(B);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, false);
  });

  test("방문자가 눌러서 켠 것은 바로 멈춰도 방문자의 선택이다", () => {
    m.open(A);
    p.emit("blocked");
    m.toggle();
    p.emit("playing");
    tick(100);
    p.emit("paused");
    expect(status()).toBe("paused");

    // 멈춘 채 준비된 다음 곡을 유튜브 화면에서 켰다가 바로 멈춘 것도 같다.
    m.open(B);
    p.emit("playing");
    tick(100);
    p.emit("paused");
    expect(status()).toBe("paused");
    m.open(C);
    expect(p.load).toHaveBeenLastCalledWith("C", 0, false);
  });

  test("저절로 켜진 것을 단추로 멈췄다 켠 뒤에는, 1초 안에 멈춰도 방문자의 선택이다", () => {
    m.open(A);
    p.emit("playing");
    tick(100);
    m.toggle();
    m.toggle();
    p.emit("playing");
    tick(100);
    p.emit("paused");
    expect(status()).toBe("paused");
  });

  test("켜지자마자 글을 넘기는 사이에 멈춰도 다음 곡은 켜진다", () => {
    m.open(A);
    p.emit("playing");
    tick(100);
    m.open(B);
    p.emit("paused");
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);
    expect(status()).toBe("loading");
  });

  test("막힌 글을 닫으면 바로 멈춘다", () => {
    m.open(A);
    p.emit("blocked");
    m.close();
    expect(p.pause).toHaveBeenCalledTimes(1);
    expect(status()).toBe("idle");
  });

  test("오류면 error이고 다시 시도하지 않는다", () => {
    m.open(A);
    p.emit("error");
    expect(m.getState()).toMatchObject({ status: "error", song: A });
    m.toggle();
    m.setPageHidden(true);
    m.setPageHidden(false);
    tick(20_000);
    expect(status()).toBe("error");
    expect(p.load).toHaveBeenCalledTimes(1);
    expect(p.play).not.toHaveBeenCalled();

    m.open(B);
    expect(p.load).toHaveBeenLastCalledWith("B", 0, true);
    p.emit("playing");
    expect(status()).toBe("playing");
  });

  test("재생하다 난 오류도 같고, 소리는 남지 않는다", () => {
    playing(A);
    p.emit("error");
    expect(status()).toBe("error");
    p.emit("playing");
    expect(p.pause).toHaveBeenCalled();
    expect(status()).toBe("error");
  });
});

describe("재생 위치", () => {
  test("위치는 구간의 처음부터 잰다", () => {
    playing({ start: 65, end: 108 });
    p.time = 75;
    tick(200);
    expect(m.getProgress()).toEqual({ at: 10, length: 43 });
  });

  test("끝을 안 정했으면 곡의 끝까지", () => {
    playing({ start: 65, end: null });
    tick(200);
    expect(m.getProgress().length).toBe(188);
  });

  test("시작하기 전에는 처음이고, 앞 노래의 위치와 길이가 보이지 않는다", () => {
    m.open({ ...song, start: 65, end: 108 });
    expect(m.getProgress()).toEqual({ at: 0, length: 43 });
    p.emit("playing");
    p.time = 90;
    tick(2000);
    m.open(B);
    expect(m.getProgress()).toEqual({ at: 0, length: 0 });
    tick(FADE_OUT_MS);
    expect(m.getProgress()).toEqual({ at: 0, length: 0 });
    p.length = 200;
    p.time = 1;
    p.emit("playing");
    expect(m.getProgress()).toEqual({ at: 1, length: 200 });
    m.close();
    expect(m.getProgress()).toEqual({ at: 0, length: 0 });
  });

  test("길이를 모르면 0이고 옮기지 않는다", () => {
    p.length = 0;
    playing({ start: null, end: null });
    p.time = 12;
    tick(200);
    expect(m.getProgress().length).toBe(0);
    m.seekTo(30);
    expect(p.seek).not.toHaveBeenCalled();
    // 늦게라도 알게 되면 그때부터
    p.length = 100;
    tick(200);
    expect(m.getProgress()).toEqual({ at: 12, length: 100 });
  });

  test("옮기기는 구간 안에서만", () => {
    playing({ start: 65, end: 108 });
    m.seekTo(-5);
    expect(p.seek).toHaveBeenLastCalledWith(65);
    m.seekTo(999);
    expect(p.seek.mock.lastCall![0]).toBeLessThan(108);
    expect(p.seek.mock.lastCall![0]).toBeGreaterThan(107);
    m.seekTo(20);
    expect(p.seek).toHaveBeenLastCalledWith(85);
    // 플레이어가 아직 예전 위치를 말해도 막대는 바로 옮긴 자리에 있다.
    expect(m.getProgress().at).toBe(20);
    tick(400);
    expect(m.getProgress().at).toBe(20);
    p.time = 85.6;
    tick(200);
    expect(m.getProgress().at).toBeCloseTo(20.6);
  });

  test("끝 바로 앞으로 옮기면 곧 처음으로 돌아가 다시 커진다", () => {
    playing({ start: 65, end: 108 });
    m.seekTo(43);
    p.time = 107.5;
    tick(200);
    p.time = 108;
    tick(200);
    expect(p.seek).toHaveBeenLastCalledWith(65);
    p.time = 65;
    tick(FADE_IN_MS);
    expect(vol()).toBe(60);
  });

  test("끝에서 작아지던 중에 앞으로 옮기면 다시 커진다", () => {
    playing({ start: 65, end: 108 });
    p.time = 107;
    tick(400);
    expect(vol()).toBeLessThan(60);
    m.seekTo(5);
    p.time = 70;
    tick(3000);
    expect(vol()).toBe(60);
  });

  test("일시정지한 채로 옮기면 멈춘 채로 그 자리", () => {
    playing();
    m.toggle();
    m.seekTo(20);
    expect(p.seek).toHaveBeenLastCalledWith(20);
    expect(p.play).not.toHaveBeenCalled();
    expect(status()).toBe("paused");
    expect(m.getProgress().at).toBe(20);
    m.toggle();
    expect(p.play).toHaveBeenCalledTimes(1);
  });

  // 유튜브는 켜진 적이 없거나 끝난 영상을 옮기면 켜 버린다. 그래서 그 자리로 다시 준비해 둔다.
  test("켜진 적 없는 노래를 옮겨도 켜지지 않고, 켜면 그 자리부터", () => {
    playing(A);
    m.toggle();
    m.open({ ...B, start: 65, end: 108 });
    m.seekTo(10);
    expect(p.seek).not.toHaveBeenCalled();
    expect(p.load).toHaveBeenLastCalledWith("B", 75, false);
    expect(status()).toBe("paused");
    expect(m.getProgress()).toEqual({ at: 10, length: 43 });
    m.toggle();
    p.time = 75;
    p.emit("playing");
    expect(p.seek).not.toHaveBeenCalled();
    expect(m.getProgress().at).toBe(10);
  });

  test("끝난 채 멈춰 있을 때 옮겨도 켜지지 않고, 길이도 그대로다", () => {
    playing();
    m.toggle();
    p.time = 253;
    p.emit("ended");
    m.seekTo(30);
    expect(p.seek).not.toHaveBeenCalled();
    expect(p.load).toHaveBeenLastCalledWith("vid", 30, false);
    expect(m.getProgress()).toEqual({ at: 30, length: 253 });
    m.toggle();
    p.time = 30;
    p.emit("playing");
    expect(p.seek).not.toHaveBeenCalled();
  });

  test("위치가 바뀌면 알리되 getState()는 같은 객체이고, 그대로면 알리지 않는다", () => {
    playing();
    const [state, listener] = [m.getState(), vi.fn()];
    m.subscribe(listener);
    p.time = 5;
    tick(200);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(m.getState()).toBe(state);
    const progress = m.getProgress();
    tick(1000);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(m.getProgress()).toBe(progress);
  });
});

test("바뀔 때만 알리고, 바뀌지 않으면 같은 상태를 준다", () => {
  const seen: string[] = [];
  const stop = m.subscribe(() => seen.push(status()));
  m.open(A);
  p.emit("playing");
  const before = m.getState();
  tick(5000);
  p.emit("playing");
  expect(m.getState()).toBe(before);
  m.close();
  expect(seen).toEqual(["loading", "playing", "idle"]);
  stop();
  m.open(B);
  expect(seen).toHaveLength(3);
});

test("제목과 가수만 바꾸면 노래는 그대로 이어진다", () => {
  playing();
  p.load.mockClear();
  const listener = vi.fn();
  m.subscribe(listener);
  m.rename("고친 제목", "고친 가수");
  expect(m.getState().song).toEqual({ ...song, title: "고친 제목", artist: "고친 가수" });
  expect(status()).toBe("playing");
  // 같은 글자면 알리지 않는다.
  m.rename("고친 제목", "고친 가수");
  expect(listener).toHaveBeenCalledTimes(1);
  tick(5000);
  expect(p.load).not.toHaveBeenCalled();
  expect(vol()).toBe(60);

  m.close();
  m.rename("닫힌 뒤", "");
  expect(m.getState().song).toBeNull();
});

describe("글쓰기 화면의 미리듣기", () => {
  const whole = { ...song, start: null, end: null };
  function preview() {
    p = fakePlayer();
    m = createMusic(p, { preview: true });
    m.open(whole);
  }

  test("방문자의 선택을 읽지도 쓰지도 않고, 누르기 전에는 켜지 않는다", () => {
    playing(A);
    m.toggle();
    const kept = sessionStorage.getItem("ols-music");

    preview();
    expect(p.setMuted).toHaveBeenLastCalledWith(false);
    expect(p.load.mock.calls).toEqual([["vid", 0, false]]);
    expect(status()).toBe("paused");
    m.toggle();
    p.emit("playing");
    expect(status()).toBe("playing");
    m.toggle();
    expect(status()).toBe("paused");
    expect(sessionStorage.getItem("ols-music")).toBe(kept);

    // 여기서 멈춘 것이 다음에 열리는 글에 남지 않는다.
    sessionStorage.clear();
    p.emit("playing");
    p.emit("paused");
    expect(sessionStorage.getItem("ols-music")).toBeNull();
  });

  test("유튜브 화면에서 바로 켜도 이어진다", () => {
    preview();
    p.emit("playing");
    expect(status()).toBe("playing");
    expect(p.pause).not.toHaveBeenCalled();
  });

  test("restart: 멈춰 있었어도 정한 구간을 처음부터 켠다", () => {
    preview();
    m.restart({ ...song, start: 65, end: 108 });
    expect(p.load).toHaveBeenLastCalledWith("vid", 65, true);
    p.emit("playing");
    tick(FADE_IN_MS);
    expect(vol()).toBe(TARGET_VOLUME);
    // 켜져 있었으면 줄인 뒤에 처음부터
    m.restart({ ...song, start: 70, end: 108 });
    tick(FADE_OUT_MS);
    expect(p.load).toHaveBeenLastCalledWith("vid", 70, true);
  });

  test("retime: 듣는 중에 구간을 바꾸면 노래는 이어지고 새 구간을 따른다", () => {
    playing({ start: 65, end: 108 });
    p.load.mockClear();
    // 구간을 풀면 끝 지점을 지나서도 이어진다. 줄어들던 소리도 다시 커진다.
    p.time = 107;
    tick(600);
    expect(vol()).toBeLessThan(TARGET_VOLUME);
    m.retime(null, null);
    p.time = 120;
    tick(FADE_IN_MS);
    expect(vol()).toBe(TARGET_VOLUME);
    expect(p.seek).not.toHaveBeenCalled();
    // 지금 자리를 끝으로 정하면 바로 시작으로 돌아간다.
    m.retime(100, 120);
    tick(300);
    expect(p.seek).toHaveBeenLastCalledWith(100);
    expect(p.load).not.toHaveBeenCalled();
    expect(status()).toBe("playing");

    m.close();
    m.retime(1, 20);
    expect(m.getState().song).toBeNull();
  });
});

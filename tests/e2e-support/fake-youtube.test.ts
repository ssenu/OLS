// e2e/fake-youtube.js가 진짜 IFrame API가 안 되는 순서를 받아주지 않는지 확인한다.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";

const source = readFileSync(new URL("../../e2e/fake-youtube.js", import.meta.url), "utf8");

/** 스크립트를 가짜 window에서 돌리고 플레이어를 하나 만든다. 미뤄 둔 일은 flush()에서 실행된다. tap()은 방문자가 화면을 누른 것. */
function load(before: { blockAutoplay?: boolean } | undefined = undefined) {
  const queue: (() => void)[] = [];
  const element = () => ({ id: "p", className: "", style: {}, replaceWith() {}, remove() {} });
  const listeners: ((event: { isTrusted: boolean }) => void)[] = [];
  const window: any = { __yt: before, addEventListener: (_: string, listener: (typeof listeners)[number]) => listeners.push(listener) };
  const tap = (isTrusted = true) => listeners.forEach((listener) => listener({ isTrusted }));
  runInNewContext(source, {
    window,
    document: { getElementById: element, createElement: element },
    setTimeout: (fn: () => void) => queue.push(fn),
  });
  const flush = () => {
    while (queue.length) queue.shift()!();
  };
  const events: [string, unknown][] = [];
  const names = ["onReady", "onStateChange", "onError", "onAutoplayBlocked"];
  const player = new window.YT.Player("p", {
    events: Object.fromEntries(names.map((name) => [name, (e: { data: unknown }) => events.push([name, e.data])])),
  });
  return { yt: window.__yt, State: window.YT.PlayerState, player, events, flush, tap };
}

const calls: [string, unknown[]][] = [
  ["loadVideoById", ["vid", 0]],
  ["cueVideoById", ["vid", 0]],
  ["playVideo", []],
  ["pauseVideo", []],
  ["stopVideo", []],
  ["seekTo", [10, true]],
  ["setVolume", [50]],
  ["mute", []],
  ["unMute", []],
  ["getVolume", []],
  ["isMuted", []],
  ["getCurrentTime", []],
  ["getDuration", []],
  ["getPlayerState", []],
];

describe("준비되기 전", () => {
  test.each(calls)("%s는 없는 메서드처럼 TypeError를 내고 기록한다", (method, args) => {
    const { yt, player, flush } = load();
    let error: Error | undefined;
    try {
      player[method](...args);
    } catch (e) {
      error = e as Error;
    }
    expect(error?.name).toBe("TypeError");
    expect(error?.message).toContain(`${method} is not a function`);
    expect(yt.errors).toEqual([error!.message]);
    expect(yt.calls).toEqual([]);
    flush();
    expect(() => player[method](...args)).not.toThrow();
  });
});

describe("없앤 뒤", () => {
  test("미뤄 둔 이벤트가 오지 않는다", () => {
    const { player, events, flush } = load();
    player.destroy();
    flush();
    player.emit("onError", 101);
    expect(events).toEqual([]);

    const ready = load();
    ready.flush();
    ready.player.loadVideoById("vid");
    ready.player.destroy();
    ready.flush();
    expect(ready.events.map(([name]) => name)).toEqual(["onReady"]);
  });

  test("호출은 TypeError를 내고 기록한다", () => {
    const { yt, player, flush } = load();
    flush();
    player.destroy();
    expect(() => player.playVideo()).toThrow("playVideo is not a function");
    expect(yt.errors).toHaveLength(1);
    expect(yt.calls.map((c: { method: string }) => c.method)).toEqual(["destroy"]);
  });
});

describe("미뤄 둔 이벤트", () => {
  test("늦게 도착해도 상태를 되돌리지 않는다", () => {
    const { State, player, events, flush } = load();
    flush();
    const seen: number[] = [];
    player.options.events.onStateChange = () => seen.push(player.getPlayerState());
    player.loadVideoById("vid");
    player.pauseVideo();
    expect(player.getPlayerState()).toBe(State.PAUSED);
    flush();
    expect(seen).toEqual([State.PAUSED, State.PAUSED]);
    expect(events.map(([name]) => name)).toEqual(["onReady"]);
  });

  test("시험에서 보낸 상태는 그대로 반영한다", () => {
    const { State, player, flush } = load();
    flush();
    player.emit("onStateChange", State.ENDED);
    expect(player.getPlayerState()).toBe(State.ENDED);
  });
});

describe("자동 재생 막힘", () => {
  /** 막힌 채 준비된 플레이어 */
  function blocked() {
    const loaded = load({ blockAutoplay: true });
    loaded.flush();
    loaded.events.length = 0;
    return loaded;
  }

  test("소리가 있는 채로 부르면 onAutoplayBlocked만 오고 시작하지 않는다. playVideo()도 같다", () => {
    const { State, player, events, flush } = blocked();
    player.setVolume(1);
    player.loadVideoById("vid", 65);
    flush();
    expect(events).toEqual([["onAutoplayBlocked", undefined]]);
    expect(player.getPlayerState()).toBe(State.UNSTARTED);
    expect(player.getCurrentTime()).toBe(65);

    player.cueVideoById("vid", 65);
    player.playVideo();
    flush();
    expect(events.map(([name, data]) => data ?? name)).toEqual(["onAutoplayBlocked", State.CUED, "onAutoplayBlocked"]);
  });

  test.each([
    ["음량 0", (player: any) => player.setVolume(0), (player: any) => player.setVolume(1)],
    ["음소거", (player: any) => player.mute(), (player: any) => player.unMute()],
  ])("소리 없이 부르면(%s) 시작하지만, 소리가 나는 순간 멈춘다", (_, silence, sound) => {
    const { State, player, events, flush } = blocked();
    silence(player);
    player.loadVideoById("vid");
    flush();
    expect(events).toEqual([["onStateChange", State.PLAYING]]);
    sound(player);
    flush();
    expect(events.slice(1)).toEqual([["onStateChange", State.PAUSED]]);
    expect(player.getPlayerState()).toBe(State.PAUSED);
    // 이미 멈췄으니 더 커져도 다시 알리지 않는다.
    player.setVolume(50);
    flush();
    expect(events).toHaveLength(2);
  });

  test("음소거인 채로 음량만 커지는 것은 소리가 아니다", () => {
    const { State, player, events, flush } = blocked();
    player.mute();
    player.setVolume(0);
    player.loadVideoById("vid");
    player.setVolume(60);
    flush();
    expect(events).toEqual([["onStateChange", State.PLAYING]]);
  });

  test("방문자가 화면을 한 번 누른 뒤로는 막지 않는다. 스크립트가 만든 이벤트는 누른 것이 아니다", () => {
    const { State, player, events, flush, tap } = blocked();
    tap(false);
    player.playVideo();
    flush();
    expect(events).toEqual([["onAutoplayBlocked", undefined]]);

    tap();
    player.playVideo();
    flush();
    expect(events.at(-1)).toEqual(["onStateChange", State.PLAYING]);
    player.loadVideoById("next");
    player.setVolume(60);
    flush();
    expect(events.at(-1)).toEqual(["onStateChange", State.PLAYING]);
  });

  test("막지 않으면 누르지 않아도 재생한다", () => {
    const { State, player, events, flush } = load();
    flush();
    player.loadVideoById("vid");
    flush();
    expect(events.at(-1)).toEqual(["onStateChange", State.PLAYING]);
  });
});

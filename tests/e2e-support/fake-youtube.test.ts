// e2e/fake-youtube.js가 진짜 IFrame API가 안 되는 순서를 받아주지 않는지 확인한다.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, test } from "vitest";

const source = readFileSync(new URL("../../e2e/fake-youtube.js", import.meta.url), "utf8");

/** 스크립트를 가짜 window에서 돌리고 플레이어를 하나 만든다. 미뤄 둔 일은 flush()에서 실행된다. */
function load(before: { blockAutoplay?: boolean } | undefined = undefined) {
  const queue: (() => void)[] = [];
  const element = () => ({ id: "p", className: "", style: {}, replaceWith() {}, remove() {} });
  const window: any = { __yt: before };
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
  return { yt: window.__yt, State: window.YT.PlayerState, player, events, flush };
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
  test("켜면 onAutoplayBlocked만 오고 시작하지 않는다. playVideo()는 누른 것으로 쳐서 재생한다", () => {
    const { yt, State, player, events, flush } = load();
    flush();
    yt.blockAutoplay = true;
    player.loadVideoById("vid", 65);
    flush();
    expect(events.map(([name]) => name)).toEqual(["onReady", "onAutoplayBlocked"]);
    expect(player.getPlayerState()).toBe(State.UNSTARTED);
    expect(player.getCurrentTime()).toBe(65);

    player.playVideo();
    flush();
    expect(events.at(-1)).toEqual(["onStateChange", State.PLAYING]);
  });

  test("스크립트를 받기 전에 켜 둔 것도 지켜진다", () => {
    const { yt, player, events, flush } = load({ blockAutoplay: true });
    flush();
    expect(yt.blockAutoplay).toBe(true);
    player.loadVideoById("vid");
    flush();
    expect(events.map(([name]) => name)).toEqual(["onReady", "onAutoplayBlocked"]);
  });
});

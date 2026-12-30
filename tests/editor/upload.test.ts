import { afterEach, describe, expect, test, vi } from "vitest";
import { createUploader, UploadError, type SentPhoto } from "../../src/editor/upload";

const file = (name: string) => new File([name], name);
const photo = (id: string): SentPhoto => ({ id, width: 4, height: 3 });
/** 기다리던 약속들이 모두 이어질 때까지 */
const settle = () => new Promise((done) => setImmediate(done));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 시험이 끝낼 때까지 끝나지 않는 전송 */
function setup() {
  type Sending = { name: string; progress(sent: number): void; done(id?: string): Promise<unknown>; fail(error: unknown): Promise<unknown>; signal: AbortSignal };
  const sent: Sending[] = [];
  const uploader = createUploader({
    concurrency: 2,
    send: (sending, onProgress, signal) =>
      new Promise((resolve, reject) => {
        sent.push({
          name: sending.name,
          progress: onProgress,
          done: (id = sending.name) => (resolve(photo(id)), settle()),
          fail: (error) => (reject(error), settle()),
          signal,
        });
      }),
  });
  const names = () => sent.map(({ name }) => name);
  const states = () => [...uploader.uploads().values()].map(({ file, status }) => `${file.name} ${status}`);
  return { uploader, sent, names, states };
}

test("사진은 두 장씩, 고른 순서대로 자리를 잡는다", async () => {
  const { uploader, sent, names, states } = setup();
  const keys = uploader.add(["1", "2", "3", "4"].map(file));

  expect(new Set(keys).size).toBe(4);
  expect([...uploader.uploads().keys()]).toEqual(keys);
  expect(names()).toEqual(["1", "2"]);
  expect(states()).toEqual(["1 sending", "2 sending", "3 waiting", "4 waiting"]);

  // 둘째가 먼저 끝나도 자리는 그대로이고, 기다리던 셋째가 나간다.
  await sent[1]!.done();
  expect(names()).toEqual(["1", "2", "3"]);
  expect(states()).toEqual(["1 sending", "2 done", "3 sending", "4 waiting"]);
  expect(uploader.uploads().get(keys[1]!)!.photo).toEqual(photo("2"));

  uploader.add([file("5")]);
  await sent[0]!.done();
  await sent[2]!.done();
  expect(names()).toEqual(["1", "2", "3", "4", "5"]);
});

test("한 장이 실패해도 나머지는 올라가고, 그 장만 다시 시도한다", async () => {
  const { uploader, sent, names, states } = setup();
  const keys = uploader.add(["1", "2", "3"].map(file));
  const error = new UploadError("retry", "문제가 생겼어요");
  await sent[0]!.fail(error);
  await sent[1]!.done();
  await sent[2]!.done();
  expect(states()).toEqual(["1 failed", "2 done", "3 done"]);
  expect(uploader.uploads().get(keys[0]!)!.error).toBe(error);

  uploader.retry(keys[0]!);
  expect(names()).toEqual(["1", "2", "3", "1"]);
  expect(uploader.uploads().get(keys[0]!)).toMatchObject({ status: "sending", progress: 0, error: null });
  await sent[3]!.done("다시");
  expect(states()).toEqual(["1 done", "2 done", "3 done"]);
  expect(uploader.uploads().get(keys[0]!)!.photo).toEqual(photo("다시"));
});

test("실패하지 않은 사진은 다시 보내지 않는다", async () => {
  const { uploader, sent, names } = setup();
  const [key] = uploader.add([file("1")]);
  uploader.retry(key!);
  await sent[0]!.done();
  uploader.retry(key!);
  uploader.retry("없는 사진");
  expect(names()).toEqual(["1"]);
});

test("뜻밖의 오류도 다시 시도할 수 있는 실패가 된다", async () => {
  const { uploader, sent } = setup();
  const [key] = uploader.add([file("1")]);
  await sent[0]!.fail(new TypeError("boom"));
  const { error } = uploader.uploads().get(key!)!;
  expect(error).toMatchObject({ kind: "retry", message: "사진을 올리지 못했어요. 다시 시도해 주세요." });
});

describe("지운 사진", () => {
  test("보내는 중이면 멈추고, 다음 사진이 나간다", async () => {
    const { uploader, sent, names, states } = setup();
    const keys = uploader.add(["1", "2", "3"].map(file));
    uploader.remove(keys[0]!);
    expect(sent[0]!.signal.aborted).toBe(true);
    expect(sent[1]!.signal.aborted).toBe(false);
    await sent[0]!.fail(new DOMException("멈춤", "AbortError"));
    expect(names()).toEqual(["1", "2", "3"]);
    expect(states()).toEqual(["2 sending", "3 sending"]);
  });

  test("뒤늦게 끝나도 되살아나지 않고, 기다리던 사진은 보내지 않는다", async () => {
    const { uploader, sent, names, states } = setup();
    const keys = uploader.add(["1", "2", "3"].map(file));
    uploader.remove(keys[2]!);
    uploader.remove(keys[0]!);
    await sent[0]!.done();
    await sent[1]!.done();
    expect(names()).toEqual(["1", "2"]);
    expect(states()).toEqual(["2 done"]);
  });
});

test("바뀔 때마다 알리고, 그때마다 새 목록을 준다", async () => {
  const { uploader, sent } = setup();
  const seen: string[] = [];
  let before = uploader.uploads();
  const stop = uploader.subscribe(() => {
    expect(uploader.uploads()).not.toBe(before);
    before = uploader.uploads();
    seen.push([...before.values()].map(({ status, progress }) => `${status} ${progress}`).join());
  });
  uploader.add([file("1")]);
  sent[0]!.progress(0.5);
  await sent[0]!.done();
  stop();
  uploader.add([file("2")]);
  expect(seen).toEqual(["sending 0", "sending 0.5", "done 1"]);
  // 바뀐 것이 없으면 같은 목록이다.
  expect(uploader.uploads()).toBe(uploader.uploads());
});

describe("얼마나 보냈는지", () => {
  /** 사진 한 장을 보내기 시작하고, 그 뒤로 알린 것을 모은다. */
  function sendOne() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { uploader, sent } = setup();
    const [key] = uploader.add([file("1")]);
    const told: string[] = [];
    const state = () => {
      const { status, progress } = uploader.uploads().get(key!)!;
      return `${status} ${progress}`;
    };
    uploader.subscribe(() => told.push(state()));
    return { uploader, sent, told, state, key: key! };
  }

  test("쉴 새 없이 와도 0.1초에 한 번만 알리고, 마지막 것은 꼭 알린다", () => {
    const { sent, told } = sendOne();
    // 사파리는 1밀리초에 한 번보다 자주 알리기도 한다.
    for (let n = 1; n <= 500; n++) {
      sent[0]!.progress(n / 1000);
      vi.advanceTimersByTime(1);
    }
    expect(told[0]).toBe("sending 0.001");
    expect(told.length).toBeGreaterThanOrEqual(5);
    expect(told.length).toBeLessThanOrEqual(6);
    sent[0]!.progress(1);
    vi.advanceTimersByTime(100);
    expect(told.at(-1)).toBe("sending 1");
    // 새 소식이 없으면 조용하다.
    const count = told.length;
    vi.advanceTimersByTime(1000);
    expect(told).toHaveLength(count);
    // 쉬었다가 온 소식은 바로 알린다.
    sent[0]!.progress(0.7);
    expect(told.at(-1)).toBe("sending 0.7");
  });

  test("알리지 못하고 남은 소식이, 끝난 사진이나 다시 보내는 사진을 되돌리지 않는다", async () => {
    const { uploader, sent, told, state, key } = sendOne();
    sent[0]!.progress(0.1);
    sent[0]!.progress(0.2);
    await sent[0]!.fail(new UploadError("retry", "문제가 생겼어요"));
    uploader.retry(key);
    vi.advanceTimersByTime(1000);
    expect(state()).toBe("sending 0");
    sent[1]!.progress(0.3);
    sent[1]!.progress(0.4);
    await sent[1]!.done();
    vi.advanceTimersByTime(1000);
    expect(told).toEqual(["sending 0.1", "failed 0.1", "sending 0", "sending 0.3", "done 1"]);
  });
});

// 사파리에는 15.4부터 reportError가 있다.
test.each(["reportError", "console.error"])("듣는 쪽 하나가 오류를 내도, 나머지는 모두 듣고 사진은 계속 나간다: %s", async (name) => {
  const report = vi.fn();
  vi.stubGlobal("reportError", name === "reportError" ? report : undefined);
  if (name === "console.error") vi.spyOn(console, "error").mockImplementation(report);
  const { uploader, sent, names, states } = setup();
  const error = new Error("그리다가 난 오류");
  let heard = 0;
  uploader.subscribe(() => {
    throw error;
  });
  uploader.subscribe(() => void heard++);
  expect(uploader.add(["1", "2", "3"].map(file))).toHaveLength(3);
  expect(heard).toBe(1);
  expect(names()).toEqual(["1", "2"]);
  await sent[0]!.done();
  await sent[1]!.done();
  await sent[2]!.done();
  expect(states()).toEqual(["1 done", "2 done", "3 done"]);
  // 숨기지 않는다.
  expect(report).toHaveBeenCalledTimes(heard);
  expect(report).toHaveBeenCalledWith(error);
});

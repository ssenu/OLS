import { afterEach, describe, expect, test, vi } from "vitest";
import { sendPost } from "../../src/editor/publish";
import type { PostInput } from "../../src/lib/types";

const input: PostInput = { boardId: "b1", title: "제목", date: "2026-12-29", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: null };
const fresh = { id: "0aB1cD2eF3", expectedUpdatedAt: null };
const old = { id: "old1", expectedUpdatedAt: "처음" };

/** 서버가 이렇게 답한다. */
function answer(reply: () => Promise<Response> | Response) {
  const asked = vi.fn<(url: string, init: RequestInit) => void>();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked(url, init);
    return reply();
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

test("새 글은 이 브라우저가 정한 id와 함께 POST, 고치는 글은 고치기 시작한 때와 함께 PUT", async () => {
  let asked = answer(() => Response.json({ id: fresh.id }, { status: 201 }));
  expect(await sendPost(input, fresh)).toEqual({ kind: "done", id: fresh.id });
  expect(asked).toHaveBeenCalledWith("/api/posts", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual({ ...input, id: fresh.id });

  asked = answer(() => Response.json({ id: "old1", updatedAt: "나중" }));
  expect(await sendPost(input, old)).toEqual({ kind: "done", id: "old1" });
  expect(asked).toHaveBeenCalledWith("/api/posts/old1", expect.objectContaining({ method: "PUT" }));
  expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual({ ...input, expectedUpdatedAt: "처음" });
});

test.each([
  ["로그인이 풀림", 401, { error: "로그인해 주세요." }, { kind: "login" }],
  ["그 사이 바뀜", 409, { error: "그 사이 글이 바뀌었어요", updatedAt: "나중" }, { kind: "conflict", updatedAt: "나중" }],
  ["서버의 문장", 400, { error: "미래 날짜는 쓸 수 없어요" }, { kind: "failed", message: "미래 날짜는 쓸 수 없어요" }],
  ["서버의 오류", 500, { error: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." }, { kind: "failed", message: "문제가 생겼어요. 잠시 뒤에 다시 해 주세요." }],
])("%s", async (_, status, body, outcome) => {
  answer(() => Response.json(body, { status }));
  expect(await sendPost(input, old)).toEqual(outcome);
  expect(await sendPost(input, fresh)).toEqual(outcome);
});

test("고치던 글이 지워졌으면, 화면을 닫기 전에 복사하라고 한다", async () => {
  answer(() => Response.json({ error: "없는 글이에요" }, { status: 404 }));
  expect(await sendPost(input, old)).toEqual({ kind: "failed", message: "없는 글이에요. 이 화면을 닫기 전에 쓴 글을 복사해 두세요." });
});

const SAFE = "이미 올라갔을 수 있는데, 다시 눌러도 두 번 올라가지 않아요.";

describe("읽을 수 있는 답이 없으면, 이미 올라갔을 수 있고 다시 눌러도 된다고 알린다", () => {
  test("연결이 끊김", async () => {
    answer(() => Promise.reject(new TypeError("Failed to fetch")));
    for (const target of [fresh, old]) expect(await sendPost(input, target)).toEqual({ kind: "failed", message: `연결이 끊겼어요. 인터넷을 확인해 주세요. ${SAFE}` });
  });

  test.each([
    ["앞의 Cloudflare가 답함", 502, "<html>Bad gateway</html>"],
    ["모르는 성공", 200, "<html></html>"],
    ["빈 답", 201, "{}"],
    ["까닭이 없는 거절", 503, "{}"],
  ])("%s", async (_, status, body) => {
    answer(() => new Response(body, { status }));
    expect(await sendPost(input, fresh)).toEqual({ kind: "failed", message: `글이 올라갔는지 알 수 없어요. ${SAFE}` });
  });

  // 크롬은 멈춘 까닭(signal.reason)으로, 사파리는 까닭과 상관없이 AbortError로 거절한다.
  test.each([
    ["Chromium", (signal: AbortSignal) => signal.reason],
    ["WebKit", () => new DOMException("Fetch is aborted", "AbortError")],
  ])("답이 오지 않아서 기다리다 그만둠: %s", async (_, error) => {
    vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(error(signal!)))));
    expect(await sendPost(input, fresh, 20)).toEqual({ kind: "failed", message: `답이 오지 않아요. ${SAFE}` });
  });

  test("답을 읽는 중에 멈춤", async () => {
    vi.stubGlobal("fetch", async (_url: string, { signal }: RequestInit) => ({
      status: 201,
      ok: true,
      json: () => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(new DOMException("Fetch is aborted", "AbortError")))),
    }));
    expect(await sendPost(input, fresh, 20)).toEqual({ kind: "failed", message: `답이 오지 않아요. ${SAFE}` });
  });
});

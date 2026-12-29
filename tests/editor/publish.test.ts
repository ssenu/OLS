import { afterEach, expect, test, vi } from "vitest";
import { sendPost } from "../../src/editor/publish";
import type { PostInput } from "../../src/lib/types";

const input: PostInput = { boardId: "b1", title: "제목", date: "2026-12-29", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: null };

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

test("새 글은 POST, 고치는 글은 고치기 시작한 때와 함께 PUT", async () => {
  let asked = answer(() => Response.json({ id: "new1" }, { status: 201 }));
  expect(await sendPost(input, null)).toEqual({ kind: "done", id: "new1" });
  expect(asked).toHaveBeenCalledWith("/api/posts", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual(input);

  asked = answer(() => Response.json({ id: "old1", updatedAt: "나중" }));
  expect(await sendPost(input, { id: "old1", expectedUpdatedAt: "처음" })).toEqual({ kind: "done", id: "old1" });
  expect(asked).toHaveBeenCalledWith("/api/posts/old1", expect.objectContaining({ method: "PUT" }));
  expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual({ ...input, expectedUpdatedAt: "처음" });
});

test.each([
  ["로그인이 풀림", 401, { error: "로그인해 주세요." }, { kind: "login" }],
  ["그 사이 바뀜", 409, { error: "그 사이 글이 바뀌었어요", updatedAt: "나중" }, { kind: "conflict", updatedAt: "나중" }],
  ["서버의 문장", 400, { error: "미래 날짜는 쓸 수 없어요" }, { kind: "failed", message: "미래 날짜는 쓸 수 없어요" }],
  ["없는 글", 404, { error: "없는 글이에요" }, { kind: "failed", message: "없는 글이에요" }],
  ["앞의 Cloudflare가 답함", 502, "<html>Bad gateway</html>", { kind: "failed", message: "글을 올리지 못했어요. 잠시 뒤에 다시 눌러 주세요." }],
  ["모르는 성공", 200, "<html></html>", { kind: "failed", message: "글을 올리지 못했어요. 잠시 뒤에 다시 눌러 주세요." }],
])("%s", async (_, status, body, outcome) => {
  answer(() => (typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status })));
  expect(await sendPost(input, { id: "old1", expectedUpdatedAt: "처음" })).toEqual(outcome);
});

test("연결이 끊기면 다시 누르라고 한다", async () => {
  answer(() => Promise.reject(new TypeError("Failed to fetch")));
  expect(await sendPost(input, null)).toEqual({ kind: "failed", message: "글을 보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요." });
});

test("답이 없으면 기다리다 그만두고, 이미 올라갔을 수 있다고 알린다", async () => {
  vi.stubGlobal("fetch", (_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))));
  expect(await sendPost(input, null, 20)).toEqual({
    kind: "failed",
    message: "답이 오지 않아요. 이미 올라갔을 수 있으니, 블로그에 글이 있는지 보고 나서 다시 눌러 주세요.",
  });
});

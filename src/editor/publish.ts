import type { PostInput } from "../lib/types";

/** 올리기의 결과. conflict의 updatedAt은 지금 서버에 있는 글의 것이다. */
export type Outcome = { kind: "done"; id: string } | Refusal;
export type Refusal = { kind: "login" } | { kind: "conflict"; updatedAt: string } | { kind: "failed"; message: string };

const FAILED = "글을 올리지 못했어요. 잠시 뒤에 다시 눌러 주세요.";
const OFFLINE = "글을 보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.";
const SILENT = "답이 오지 않아요. 이미 올라갔을 수 있으니, 블로그에 글이 있는지 보고 나서 다시 눌러 주세요.";
const TIMEOUT_MS = 30_000;

/** 글을 보낸다. 던지지 않는다. editing: 고치는 글과, 내가 보고 고친 글의 updatedAt. 새 글이면 null */
export async function sendPost(input: PostInput, editing: { id: string; expectedUpdatedAt: string } | null, timeoutMs = TIMEOUT_MS): Promise<Outcome> {
  const failed = (message: string): Outcome => ({ kind: "failed", message });
  try {
    const res = await fetch(editing ? `/api/posts/${editing.id}` : "/api/posts", {
      method: editing ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editing ? { ...input, expectedUpdatedAt: editing.expectedUpdatedAt } : input),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401) return { kind: "login" };
    // 앞에 있는 Cloudflare가 답하면 JSON이 아니다.
    const body: { id?: string; error?: string; updatedAt?: string } | null = await res.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    if (res.ok && body?.id) return { kind: "done", id: body.id };
    if (res.status === 409 && body?.updatedAt) return { kind: "conflict", updatedAt: body.updatedAt };
    return failed((!res.ok && body?.error) || FAILED);
  } catch (error) {
    return failed(error instanceof DOMException && error.name === "TimeoutError" ? SILENT : OFFLINE);
  }
}

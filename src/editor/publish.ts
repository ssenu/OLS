import type { PostInput } from "../lib/types";

/** 올리기의 결과. conflict의 updatedAt은 지금 서버에 있는 글의 것이다. */
export type Outcome = { kind: "done"; id: string } | Refusal;
export type Refusal = { kind: "login" } | { kind: "conflict"; updatedAt: string } | { kind: "failed"; message: string };

/** 저장할 글. expectedUpdatedAt: 내가 보고 고친 글의 updatedAt. 새 글이면 null이고, id는 이 브라우저가 정한 것이다. */
export type Target = { id: string; expectedUpdatedAt: string | null };

// 같은 id로 같은 글을 다시 보내면 서버가 알아본다.
const SAFE = "이미 올라갔을 수 있는데, 다시 눌러도 두 번 올라가지 않아요.";
const OFFLINE = `연결이 끊겼어요. 인터넷을 확인해 주세요. ${SAFE}`;
const SILENT = `답이 오지 않아요. ${SAFE}`;
const UNREADABLE = `글이 올라갔는지 알 수 없어요. ${SAFE}`;
const TIMEOUT_MS = 30_000;

/** 글을 보낸다. 던지지 않는다. */
export async function sendPost(input: PostInput, { id, expectedUpdatedAt }: Target, timeoutMs = TIMEOUT_MS): Promise<Outcome> {
  const failed = (message: string): Outcome => ({ kind: "failed", message });
  const isNew = expectedUpdatedAt === null;
  const sending = new AbortController();
  // 그만둔 까닭은 여기에 적어 둔다. 사파리의 오류는 까닭을 알려주지 않는다.
  let tooLong = false;
  const timer = setTimeout(() => {
    tooLong = true;
    sending.abort();
  }, timeoutMs);
  try {
    const res = await fetch(isNew ? "/api/posts" : `/api/posts/${id}`, {
      method: isNew ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isNew ? { ...input, id } : { ...input, expectedUpdatedAt }),
      signal: sending.signal,
    });
    if (res.status === 401) return { kind: "login" };
    // 앞에 있는 Cloudflare가 답하면 JSON이 아니다.
    const body: { id?: string; error?: string; updatedAt?: string } | null = await res.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    if (res.ok && body?.id) return { kind: "done", id: body.id };
    if (res.status === 409 && body?.updatedAt) return { kind: "conflict", updatedAt: body.updatedAt };
    if (res.ok || !body?.error) return failed(UNREADABLE);
    // 지워진 글의 고치는 화면은 다시 열 수 없다.
    return failed(res.status === 404 ? `${body.error}. 이 화면을 닫기 전에 쓴 글을 복사해 두세요.` : body.error);
  } catch {
    return failed(tooLong ? SILENT : OFFLINE);
  } finally {
    clearTimeout(timer);
  }
}

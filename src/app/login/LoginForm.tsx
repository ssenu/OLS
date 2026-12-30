"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Logo } from "../../components/Logo";

export function LoginForm({ next }: { next: string }) {
  // 화면이 준비되기 전에 눌리면 브라우저가 대신 보내 버리므로 그동안은 막아 둔다.
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setReady(true), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: data.get("username"), password: data.get("password") }),
      });
      if (res.ok) {
        // 화면을 새로 받아서 로그인 상태가 모든 곳에 반영되게 한다.
        window.location.replace(next);
        return;
      }
      setError((await res.json()).error);
    } catch {
      setError("로그인하지 못했어요. 잠시 뒤에 다시 해 주세요.");
    }
    setSending(false);
  }

  return (
    <main className="plain">
      <Link href="/" className="plain-logo" aria-label="첫 화면으로">
        <Logo weather="clear" />
      </Link>
      <h1 className="ols-sr">로그인</h1>
      {/* method="post": 어떤 경우에도 계정 정보가 주소에 남지 않게 */}
      <form method="post" onSubmit={submit}>
        <label>
          아이디
          <input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
        </label>
        <label>
          비밀번호
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={!ready || sending}>
          로그인
        </button>
      </form>
    </main>
  );
}

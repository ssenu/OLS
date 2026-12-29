"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** 눈에 띄지 않는 작은 "로그인" / "로그아웃". */
export function LoginLink({ loggedIn }: { loggedIn: boolean }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);

  if (!loggedIn) {
    return (
      <Link className="login-link" href="/login">
        로그인
      </Link>
    );
  }

  async function logout() {
    const res = await fetch("/api/logout", { method: "POST" }).catch(() => null);
    setFailed(!res?.ok);
    // 화면을 새로 고치지 않고 서버 내용만 다시 받는다.
    if (res?.ok) router.refresh();
  }

  return (
    <>
      <button type="button" className="login-link" onClick={logout}>
        로그아웃
      </button>
      {failed && <span role="alert"> 로그아웃하지 못했어요.</span>}
    </>
  );
}

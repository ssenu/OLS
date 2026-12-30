import type { Metadata } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import { PostShell } from "../components/PostShell";
import { env } from "../server/env";
import "./globals.css";

export const metadata: Metadata = {
  title: "OLS",
  description: "Our Love Story",
  robots: { index: false },
};

export default async function RootLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  // 설정이 없는 빌드 때가 아니라 요청이 왔을 때 읽는다.
  await connection();
  return (
    <html lang="ko">
      <body>
        <PostShell background={children} music={env().music}>{modal}</PostShell>
      </body>
    </html>
  );
}

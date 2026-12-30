import type { Metadata } from "next";
import type { ReactNode } from "react";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/outfit/200.css";
import "@fontsource/outfit/300.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import { PostShell } from "../components/PostShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "OLS",
  description: "Our Love Story",
  robots: { index: false },
};

export default function RootLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <PostShell background={children}>{modal}</PostShell>
      </body>
    </html>
  );
}

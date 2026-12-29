import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <p>찾는 화면이 없어요.</p>
      <Link href="/">첫 화면으로 가기</Link>
    </main>
  );
}

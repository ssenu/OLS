import Link from "next/link";

export default function NotFound() {
  return (
    <main className="plain">
      <div className="plain-paper">
        <h1>찾는 화면이 없어요</h1>
        <p>없어졌거나 주소가 잘못됐어요.</p>
        <Link href="/">첫 화면으로 가기</Link>
      </div>
    </main>
  );
}

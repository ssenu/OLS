import { db } from "../../../server/db";

/** 서버가 잘 있는지. 데이터 폴더를 쓸 수 없으면 켜져 있어도 모든 화면이 오류라서 503을 준다. */
export function GET() {
  try {
    db().prepare("SELECT 1 FROM boards").get();
    return Response.json({ ok: true });
  } catch (error) {
    console.error("데이터베이스를 읽을 수 없어요", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}

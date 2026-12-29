import { accessSync, constants, existsSync } from "node:fs";
import { join } from "node:path";
import { db } from "../../../server/db";
import { env } from "../../../server/env";

/** 쓸 수 있는지 권한만 본다. 누구나 부를 수 있는 주소라서 정말로 써 보지는 않는다. */
function checkWritable() {
  // 주석이 없으면 빌드가 이 경로를 따라가 실제 글과 사진을 결과물에 복사한다.
  const folder = join(/*turbopackIgnore: true*/ env().dataDir);
  const photos = join(/*turbopackIgnore: true*/ folder, "photos");
  accessSync(folder, constants.W_OK);
  accessSync(join(/*turbopackIgnore: true*/ folder, "ols.db"), constants.W_OK);
  // 사진 폴더는 첫 사진을 올릴 때 생긴다.
  if (existsSync(photos)) accessSync(photos, constants.W_OK);
}

/** 서버가 잘 있는지. 데이터 폴더를 읽거나 쓸 수 없으면 켜져 있어도 글을 보거나 올릴 수 없어서 503을 준다. */
export function GET() {
  try {
    db().prepare("SELECT 1 FROM boards").get();
    checkWritable();
    return Response.json({ ok: true });
  } catch (error) {
    console.error("데이터 폴더를 쓸 수 없어요", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}

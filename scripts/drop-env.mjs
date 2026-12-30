// next build는 .env가 있으면 배포할 폴더(.next/standalone)에 복사한다. 그 폴더로 만든 이미지에 비밀번호가 담기지 않게 지운다.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const folder = process.argv[2];
for (const name of readdirSync(folder)) if (name.startsWith(".env")) rmSync(join(folder, name));

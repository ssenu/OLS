import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { env } from "./env";

const SIZES = ["view", "thumb"] as const;
const TEMPORARY = ".tmp";
const ID = /^[A-Za-z0-9]{22}$/;
const FILE_NAME = /^[A-Za-z0-9]{22}-(view|thumb)\.webp$/;

// 주석이 없으면 빌드가 이 경로를 따라가 실제 사진을 결과물에 복사한다.
const directory = () => join(/*turbopackIgnore: true*/ env().dataDir, "photos");
const pathOf = (id: string, size: (typeof SIZES)[number]) => join(/*turbopackIgnore: true*/ directory(), `${id}-${size}.webp`);

const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** 임시 이름으로 다 쓴 뒤에 이름을 바꿔서, 반쪽짜리 파일이 사진 이름을 갖지 않게 한다. */
export async function writePhotoFiles(id: string, files: Record<(typeof SIZES)[number], Buffer>): Promise<void> {
  await mkdir(directory(), { recursive: true });
  for (const size of SIZES) await writeFile(pathOf(id, size) + TEMPORARY, files[size]);
  for (const size of SIZES) await rename(pathOf(id, size) + TEMPORARY, pathOf(id, size));
}

/** 사진 ID의 파일을 임시 파일까지 지운다. 없으면 넘어간다. */
export async function removePhotoFiles(id: string): Promise<void> {
  // ID 모양이 아니면 사진 폴더 밖을 가리킬 수 있어서 건드리지 않는다.
  if (!ID.test(id)) return;
  const paths = SIZES.flatMap((size) => [pathOf(id, size), pathOf(id, size) + TEMPORARY]);
  await Promise.all(paths.map((path) => rm(path, { force: true })));
}

/** 사진 파일 이름이 아니거나 파일이 없으면 null */
export async function readPhotoFile(name: string): Promise<Buffer<ArrayBuffer> | null> {
  if (!FILE_NAME.test(name)) return null;
  try {
    return await readFile(join(/*turbopackIgnore: true*/ directory(), name));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** 저장하다가 서버가 꺼져 남은 임시 파일 가운데 before보다 오래된 것을 지운다. */
export async function removeTemporaryFiles(before: Date): Promise<void> {
  let names: string[];
  try {
    names = await readdir(directory());
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  for (const name of names.filter((n) => n.endsWith(TEMPORARY))) {
    const path = join(/*turbopackIgnore: true*/ directory(), name);
    try {
      if ((await stat(path)).mtime < before) await rm(path, { force: true });
    } catch (error) {
      // 그 사이 이름이 바뀌었거나 지워졌다.
      if (!isMissing(error)) throw error;
    }
  }
}

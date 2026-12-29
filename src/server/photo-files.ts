import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { env } from "./env";

const SIZES = ["view", "thumb"] as const;
const TEMPORARY = ".tmp";
const ID = /^[A-Za-z0-9]{22}$/;
const FILE_NAME = /^([A-Za-z0-9]{22})-(?:view|thumb)\.webp$/;
const TEMPORARY_NAME = /^[A-Za-z0-9]{22}-(?:view|thumb)\.webp\.tmp$/;
/** 행이 없는 사진 파일을 치워 두는 폴더. 어디에서도 내보내지 않는다. */
const ASIDE = "leftover-photos";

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
  await Promise.all(paths.map(removeFile));
}

/** 지우지 못하면 적고 넘어간다. 남은 파일은 다음 정리 때 다시 치운다. */
async function removeFile(path: string): Promise<void> {
  try {
    await rm(path, { force: true });
  } catch (error) {
    console.error(`사진 파일을 지우지 못했어요: ${basename(path)} (${(error as NodeJS.ErrnoException).code})`);
  }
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

/** 같은 이름이 이미 있으면 번호를 붙여서, 먼저 치워 둔 파일을 덮어쓰지 않는다. */
async function setAside(path: string): Promise<void> {
  const folder = join(/*turbopackIgnore: true*/ env().dataDir, ASIDE);
  await mkdir(folder, { recursive: true });
  const first = join(/*turbopackIgnore: true*/ folder, basename(path));
  let target = first;
  for (let n = 1; await exists(target); n++) target = `${first}.${n}`;
  await rename(path, target);
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/**
 * before보다 오래된 남은 파일을 치운다. 저장하다가 만 임시 파일은 지운다. 행이 없는 사진 파일은
 * 주소로 볼 수 없게 옮기기만 한다. DB를 따로 되살렸거나 새로 만든 것일 수 있고, 원본은 어디에도 없다.
 * 우리 이름이 아닌 파일은 건드리지 않는다.
 */
export async function clearLeftoverFiles(before: Date, hasRow: (id: string) => boolean): Promise<void> {
  let names: string[];
  try {
    names = await readdir(directory());
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  let moved = 0;
  try {
    for (const name of names) {
      const temporary = TEMPORARY_NAME.test(name);
      const id = FILE_NAME.exec(name)?.[1];
      if (!temporary && !(id && !hasRow(id))) continue;
      const path = join(/*turbopackIgnore: true*/ directory(), name);
      try {
        if ((await stat(path)).mtime >= before) continue;
        if (temporary) {
          await removeFile(path);
        } else {
          await setAside(path);
          moved++;
        }
      } catch (error) {
        // 그 사이 이름이 바뀌었거나 지워졌으면 그만이다.
        if (!isMissing(error)) console.error(`남은 사진 파일을 치우지 못했어요: ${name} (${(error as NodeJS.ErrnoException).code})`);
      }
    }
  } finally {
    // 도중에 멈춰도 옮긴 것은 알린다.
    if (moved) console.log(`행이 없는 사진 파일 ${moved}개를 ${ASIDE} 폴더로 옮겼어요.`);
  }
}

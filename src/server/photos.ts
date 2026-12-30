import convert from "heic-convert";
import sharp from "sharp";
import { newId } from "../lib/id";
import { db } from "./db";
import { heicProfile, withProfile } from "./heic-profile";
import { clearLeftoverFiles, removePhotoFiles, writePhotoFiles } from "./photo-files";
import { usedPhotoIds } from "./posts";

const MAX_PIXELS = 100_000_000;
const VIEW_SIDE = 2560;
const THUMB_SIDE = 640;
const DAY = 24 * 60 * 60 * 1000;
const UNUSED_DAYS = 30;

const HEIC_BRANDS = ["heic", "heix", "hevc", "heim", "heis", "hevm", "hevs"];
// HEIF 계열의 공통 이름. AVIF도 쓰기 때문에 AVIF가 아닐 때만 HEIC로 본다.
const HEIF_BRANDS = ["mif1", "msf1"];

/** 확장자가 아니라 파일 앞부분으로 형식을 알아낸다. 받지 않는 형식이면 null. */
function formatOf(bytes: Buffer): "jpeg" | "png" | "webp" | "heic" | null {
  const text = (start: number, end: number) => bytes.toString("latin1", start, end);
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  if (bytes.length < 12 || text(4, 8) !== "ftyp") return null;

  const major = text(8, 12);
  const end = Math.min(bytes.readUInt32BE(0), bytes.length);
  const compatible: string[] = [];
  for (let at = 16; at + 4 <= end; at += 4) compatible.push(text(at, at + 4));

  if ([major, ...compatible].some((brand) => HEIC_BRANDS.includes(brand))) return "heic";
  return HEIF_BRANDS.includes(major) && !compatible.includes("avif") ? "heic" : null;
}

/** 머리글만 읽어서 풀기 전에 크기를 본다. 읽을 수 없으면 판단은 푸는 쪽에 맡긴다. */
async function tooManyPixels(bytes: Buffer): Promise<boolean> {
  try {
    const { width, height } = await sharp(bytes, { limitInputPixels: false }).metadata();
    return width * height > MAX_PIXELS;
  } catch {
    return false;
  }
}

// HEIC 변환은 메모리를 많이 써서 한 번에 하나씩 한다.
let heicQueue: Promise<unknown> = Promise.resolve();

function heicToJpeg(bytes: Buffer): Promise<Buffer> {
  const result = heicQueue.then(async () => Buffer.from(await convert({ buffer: bytes, format: "JPEG", quality: 0.95 })));
  heicQueue = result.catch(() => {});
  return result;
}

/** 바로 세우고 줄여서 WebP로 만든다. sharp는 따로 시키지 않으면 EXIF, XMP 같은 정보를 옮기지 않는다. */
function toWebp(source: Buffer, side: number) {
  return sharp(source, { limitInputPixels: MAX_PIXELS, failOn: "truncated" })
    .autoOrient()
    .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer({ resolveWithObject: true });
}

/** 보기용과 작은 그림 */
const render = async (source: Buffer) => ({ view: await toWebp(source, VIEW_SIDE), thumb: await toWebp(source, THUMB_SIDE) });

/** 색 프로파일을 되살려 만든다. 프로파일 때문에 실패하면 없이 만든다. */
async function renderHeic(heic: Buffer, jpeg: Buffer) {
  const icc = heicProfile(heic);
  if (icc) {
    try {
      // sharp가 프로파일을 보고 sRGB로 바꿔서 WebP를 쓴다.
      return await render(withProfile(jpeg, icc));
    } catch (error) {
      console.error(`색 프로파일을 쓰지 못해서 없이 저장해요 (heic, ${heic.length}바이트): ${(error as Error).name}`);
    }
  }
  return render(jpeg);
}

export async function savePhoto(
  bytes: Buffer,
  now = new Date(),
): Promise<{ id: string; width: number; height: number } | "unsupported" | "too-large"> {
  const format = formatOf(bytes);
  if (!format) return "unsupported";
  if (await tooManyPixels(bytes)) return "too-large";

  let images;
  try {
    if (format === "heic") {
      const jpeg = await heicToJpeg(bytes);
      if (await tooManyPixels(jpeg)) return "too-large";
      images = await renderHeic(bytes, jpeg);
    } else {
      images = await render(bytes);
    }
  } catch (error) {
    // 서버의 고장도 "받지 않는 사진"으로 보이므로 까닭을 남긴다.
    const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`사진 변환 실패 (${format}, ${bytes.length}바이트): ${reason.replace(/\s+/g, " ")}`);
    return "unsupported";
  }
  const { view, thumb } = images;

  const id = newId(22);
  const { width, height } = view.info;
  try {
    await writePhotoFiles(id, { view: view.data, thumb: thumb.data });
    db().prepare("INSERT INTO photos (id, width, height, created_at) VALUES (?, ?, ?, ?)").run(id, width, height, now.toISOString());
  } catch (error) {
    await removePhotoFiles(id);
    throw error;
  }
  return { id, width, height };
}

export async function deletePhotos(ids: string[]): Promise<void> {
  // 행을 먼저 지워서, 파일이 없는 사진을 글이 고를 수 없게 한다.
  const remove = db().prepare("DELETE FROM photos WHERE id = ?");
  for (const id of ids) remove.run(id);
  await Promise.all(ids.map(removePhotoFiles));
}

export function photosExist(ids: string[]): boolean {
  const find = db().prepare("SELECT 1 FROM photos WHERE id = ?");
  return ids.every((id) => find.get(id) !== undefined);
}

/** 사진마다 보기용 파일의 크기. 없는 사진은 빠진다. */
export function photoSizes(ids: string[]): Map<string, { width: number; height: number }> {
  const find = db().prepare("SELECT width, height FROM photos WHERE id = ?");
  const sizes = new Map<string, { width: number; height: number }>();
  for (const id of ids) {
    const row = find.get(id) as { width: number; height: number } | undefined;
    if (row) sizes.set(id, { width: row.width, height: row.height });
  }
  return sizes;
}

/** 어느 글에도 쓰이지 않은 채 30일이 지난 사진을 지우고, 지운 수를 돌려준다. */
export async function cleanupOrphans(now: Date): Promise<number> {
  const limit = new Date(now.getTime() - UNUSED_DAYS * DAY).toISOString();
  const old = db().prepare("SELECT id FROM photos WHERE created_at < ?").all(limit) as { id: string }[];
  const used = usedPhotoIds();
  const orphans = old.map((row) => row.id).filter((id) => !used.has(id));
  await deletePhotos(orphans);
  await clearLeftoverFiles(new Date(now.getTime() - DAY), (id) => photosExist([id]));
  return orphans.length;
}

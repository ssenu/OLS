import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import exifr from "exifr";
import convert from "heic-convert";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { POST } from "../../src/app/api/photos/route";
import { GET } from "../../src/app/photos/[file]/route";
import { register } from "../../src/instrumentation";
import { photoUrl } from "../../src/lib/photo-url";
import { listBoards } from "../../src/server/boards";
import { heicProfile, withProfile } from "../../src/server/heic-profile";
import { db, openDb, setDb } from "../../src/server/db";
import { env } from "../../src/server/env";
import { clearLeftoverFiles } from "../../src/server/photo-files";
import { cleanupOrphans, deletePhotos, photosExist, photoSizes, savePhoto } from "../../src/server/photos";
import { createPost } from "../../src/server/posts";
import { createSession, sessionCookie } from "../../src/server/session";

// 기본은 진짜 변환기. 필요한 시험만 갈아 끼운다.
vi.mock("heic-convert", async (importActual) => {
  const actual = await importActual<{ default: typeof import("heic-convert") }>();
  return { default: vi.fn(actual.default) };
});

// Windows에서는 libvips가 읽은 파일을 붙들고 있으면 시험 폴더를 지울 수 없다.
sharp.cache(false);

const SITE = "http://localhost:3000";
const dataDir = mkdtempSync(join(tmpdir(), "ols-photos-"));
const photoDir = join(dataDir, "photos");
const aside = join(dataDir, "leftover-photos");
const realHeic = new URL("../private/sample.heic", import.meta.url);
const DAY = 24 * 60 * 60 * 1000;

beforeAll(() => {
  Object.assign(process.env, {
    OLS_USER1_ID: "one",
    OLS_USER1_PASSWORD: "password-one",
    OLS_USER2_ID: "two",
    OLS_USER2_PASSWORD: "password-two",
    SESSION_SECRET: "made-up-session-secret-0123456789abcdef",
    SITE_URL: SITE,
    OLS_DATA_DIR: dataDir,
  });
});
beforeEach(() => {
  setDb(openDb(":memory:"));
  rmSync(photoDir, { recursive: true, force: true });
  rmSync(aside, { recursive: true, force: true });
  vi.mocked(convert).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const canvas = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#c84" } });
const jpeg = (width: number, height: number, { orientation }: { orientation?: number } = {}) => {
  const image = canvas(width, height).jpeg();
  return (orientation ? image.withMetadata({ orientation }) : image).toBuffer();
};
const gpsJpeg = () =>
  canvas(80, 60)
    .withExif({
      IFD0: { Orientation: "6", Make: "SecretPhone" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 32/1 40/1", GPSLongitudeRef: "E", GPSLongitude: "127/1 2/1 15/1" },
    })
    .jpeg()
    .toBuffer();

const XMP = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description exif:GPSLatitude="37,32.6N" xmlns:exif="http://ns.adobe.com/exif/1.0/"/></rdf:RDF></x:xmpmeta>';

function pngChunk(type: string, data: string): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), Buffer.from(data, "latin1")]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(body.length - 4, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** XMP(iTXt)와 글 조각(tEXt)을 IHDR 바로 뒤에 끼운 PNG */
async function taggedPng(): Promise<Buffer> {
  const png = await canvas(50, 40).png().toBuffer();
  const afterHeader = 8 + 25;
  return Buffer.concat([
    png.subarray(0, afterHeader),
    pngChunk("iTXt", `XML:com.adobe.xmp\0\0\0\0\0${XMP}`),
    pngChunk("tEXt", "Comment\0SecretPlace"),
    png.subarray(afterHeader),
  ]);
}

function box(type: string, ...body: Buffer[]): Buffer {
  const out = Buffer.concat([Buffer.alloc(4), Buffer.from(type, "latin1"), ...body]);
  out.writeUInt32BE(out.length, 0);
  return out;
}
const colr = (type: string, data: Buffer) => box("colr", Buffer.from(type, "latin1"), data);
/** 속성 상자만 갖춘 HEIC */
const heicWith = (...properties: Buffer[]) =>
  Buffer.concat([ftyp("heic"), box("meta", Buffer.alloc(4), box("hdlr", Buffer.alloc(8)), box("iprp", box("ipco", ...properties)))]);

const file = (id: string, size: string) => join(photoDir, `${id}-${size}.webp`);
const stored = () => (existsSync(photoDir) ? readdirSync(photoDir).sort() : []);
const rows = () => db().prepare("SELECT * FROM photos").all();

async function save(bytes: Buffer, now?: Date) {
  const result = await savePhoto(bytes, now);
  if (typeof result === "string") throw new Error(`저장하지 못했어요: ${result}`);
  return result;
}

/** WebP 파일 안의 조각 이름 */
function chunks(path: string): string[] {
  const bytes = readFileSync(path);
  expect(bytes.toString("latin1", 0, 4) + bytes.toString("latin1", 8, 12)).toBe("RIFFWEBP");
  const names: string[] = [];
  for (let at = 12; at + 8 <= bytes.length; ) {
    names.push(bytes.toString("latin1", at, at + 4).trim());
    const size = bytes.readUInt32LE(at + 4);
    at += 8 + size + (size % 2);
  }
  return names;
}

async function expectClean(id: string) {
  for (const size of ["view", "thumb"]) {
    const m = await sharp(file(id, size)).metadata();
    expect(m.format).toBe("webp");
    expect([m.exif, m.xmp, m.iptc, m.icc]).toEqual([undefined, undefined, undefined, undefined]);
    // 사진 자료 말고 다른 조각은 하나도 없어야 한다.
    expect(chunks(file(id, size))).toEqual(["VP8"]);
    expect(await exifr.gps(readFileSync(file(id, size))).catch(() => undefined)).toBeUndefined();
  }
}

/** ftyp 머리글만 있는 바이트 */
function ftyp(major: string, ...compatible: string[]): Buffer {
  const box = Buffer.from(`\0\0\0\0ftyp${major}\0\0\0\0${compatible.join("")}`, "latin1");
  box.writeUInt32BE(box.length, 0);
  return box;
}

describe("HEIC의 색 프로파일", () => {
  /** 검사만 통과하는 가짜 ICC: 길이, 색 공간, 서명 */
  function fakeIcc(length = 200, space = "RGB "): Buffer {
    const icc = Buffer.alloc(length, 1);
    icc.writeUInt32BE(length, 0);
    icc.write(space, 16, "latin1");
    icc.write("acsp", 36, "latin1");
    return icc;
  }

  test.each(["prof", "rICC"])("%s를 읽는다", (type) => {
    const icc = fakeIcc();
    expect(heicProfile(heicWith(colr(type, icc)))).toEqual(icc);
  });

  test("libheif가 쓴 파일(AVIF도 같은 상자 구조)에서 읽는다", async () => {
    const written = await canvas(8, 8).withIccProfile("p3").avif().toBuffer();
    expect(heicProfile(written)).toEqual((await sharp(written).metadata()).icc);
  });

  test("nclx와 회색 프로파일은 건너뛰고 RGB 프로파일을 찾는다", () => {
    const icc = fakeIcc();
    expect(heicProfile(heicWith(colr("nclx", Buffer.alloc(7)), colr("prof", fakeIcc(200, "GRAY")), colr("prof", icc)))).toEqual(icc);
  });

  test("64비트 크기와 끝까지(0) 크기의 상자도 읽는다", () => {
    const icc = fakeIcc();
    const inner = box("iprp", box("ipco", colr("prof", icc)));
    const large = Buffer.alloc(16);
    large.writeUInt32BE(1, 0);
    large.write("meta", 4, "latin1");
    large.writeBigUInt64BE(BigInt(20 + inner.length), 8);
    expect(heicProfile(Buffer.concat([ftyp("heic"), large, Buffer.alloc(4), inner]))).toEqual(icc);
    const open = box("meta", Buffer.alloc(4), inner);
    open.writeUInt32BE(0, 0);
    expect(heicProfile(Buffer.concat([ftyp("heic"), open]))).toEqual(icc);
  });

  test("없으면 null", () => {
    for (const bytes of [Buffer.alloc(0), ftyp("heic"), heicWith(), heicWith(colr("nclx", Buffer.alloc(7)))]) {
      expect(heicProfile(bytes)).toBeNull();
    }
    // 제자리(meta → iprp → ipco)가 아닌 colr
    expect(heicProfile(Buffer.concat([ftyp("heic"), colr("prof", fakeIcc())]))).toBeNull();
    expect(heicProfile(Buffer.concat([ftyp("heic"), box("meta", Buffer.alloc(4), box("ipco", colr("prof", fakeIcc())))]))).toBeNull();
  });

  test("크기가 틀리면 null", () => {
    const whole = heicWith(colr("prof", fakeIcc()));
    for (let length = 0; length < whole.length; length++) expect(heicProfile(whole.subarray(0, length))).toBeNull();
    const at = whole.indexOf("colr") - 4;
    for (const size of [0xffffffff, 7, 2, 1, 9]) {
      const broken = Buffer.from(whole);
      broken.writeUInt32BE(size, at);
      expect(heicProfile(broken), String(size)).toBeNull();
    }
    // 안의 상자가 바깥 상자를 넘는다
    const spill = Buffer.from(whole);
    spill.writeUInt32BE(spill.readUInt32BE(at) + 1, at);
    expect(heicProfile(Buffer.concat([spill, Buffer.alloc(8)]))).toBeNull();
    // 적힌 길이가 상자보다 긴 프로파일
    const long = fakeIcc();
    long.writeUInt32BE(201, 0);
    expect(heicProfile(heicWith(colr("prof", long)))).toBeNull();
  });

  test("상자가 지나치게 많거나 프로파일이 지나치게 크면 그만둔다", () => {
    const many = Array.from({ length: 2000 }, () => box("free"));
    expect(heicProfile(heicWith(...many, colr("prof", fakeIcc())))).toBeNull();
    expect(heicProfile(heicWith(colr("prof", fakeIcc(5 * 1024 * 1024))))).toBeNull();
  });

  test("큰 프로파일은 여러 APP2 조각으로 나눠 넣는다", async () => {
    const icc = fakeIcc(150_000);
    const tagged = withProfile(await jpeg(8, 8), icc);
    expect((await sharp(tagged).metadata()).icc).toEqual(icc);
    expect(tagged.toString("latin1").split("ICC_PROFILE\0")).toHaveLength(4);
  });
});

describe("저장", () => {
  test("촬영 위치와 숨은 정보가 남지 않는다", async () => {
    const input = await gpsJpeg();
    expect(await exifr.gps(input)).toBeTruthy();
    await expectClean((await save(input)).id);
  });

  test("XMP와 글 조각이 든 PNG도 깨끗해진다", async () => {
    const input = await taggedPng();
    const before = await sharp(input).metadata();
    expect(before.xmp).toBeDefined();
    expect(before.comments?.map((c) => c.text)).toContain("SecretPlace");
    const { id } = await save(input);
    await expectClean(id);
    expect(readFileSync(file(id, "view")).includes("SecretPlace")).toBe(false);
  });

  test("EXIF가 든 WebP도 깨끗해진다", async () => {
    const input = await canvas(50, 40)
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 32/1 40/1", GPSLongitudeRef: "E", GPSLongitude: "127/1 2/1 15/1" } })
      .webp()
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    await expectClean((await save(input)).id);
  });

  test("ID는 22자이고 파일 두 개와 행 하나가 남는다", async () => {
    const now = new Date("2026-12-29T01:02:03.000Z");
    const result = await save(await jpeg(40, 30), now);
    expect(result.id).toMatch(/^[A-Za-z0-9]{22}$/);
    expect(stored()).toEqual([`${result.id}-thumb.webp`, `${result.id}-view.webp`]);
    expect(rows()).toEqual([{ id: result.id, width: 40, height: 30, created_at: now.toISOString() }]);
    expect(photoUrl(result.id, "view")).toBe(`/photos/${result.id}-view.webp`);
  });

  test("눕혀 찍은 사진은 바로 선다", async () => {
    const result = await save(await jpeg(60, 30, { orientation: 6 }));
    expect(result).toMatchObject({ width: 30, height: 60 });
    expect(await sharp(file(result.id, "view")).metadata()).toMatchObject({ width: 30, height: 60 });
  });

  test("긴 쪽 2560으로 줄이고, 작은 사진은 키우지 않는다", async () => {
    expect(await save(await jpeg(4000, 3000))).toMatchObject({ width: 2560, height: 1920 });
    expect(await save(await jpeg(300, 200))).toMatchObject({ width: 300, height: 200 });
  });

  test("작은 그림은 긴 쪽 640", async () => {
    const wide = await save(await jpeg(2000, 1000));
    expect(await sharp(file(wide.id, "thumb")).metadata()).toMatchObject({ width: 640, height: 320 });
    const tall = await save(await jpeg(1000, 2000));
    expect(await sharp(file(tall.id, "thumb")).metadata()).toMatchObject({ width: 320, height: 640 });
  });

  test("사진이 아니면 거절", async () => {
    const gif = await canvas(10, 10).gif().toBuffer();
    const tiff = await canvas(10, 10).tiff().toBuffer();
    for (const bytes of [Buffer.from("<svg/>"), Buffer.alloc(0), gif, tiff, ftyp("avif", "mif1"), ftyp("mif1", "avif"), ftyp("isom", "mp41")]) {
      expect(await savePhoto(bytes)).toBe("unsupported");
    }
    expect(convert).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
    expect(rows()).toEqual([]);
  });

  test("잘린 JPEG는 거절하고 아무것도 남기지 않는다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const whole = await jpeg(400, 300);
    expect(await savePhoto(whole.subarray(0, whole.length / 2))).toBe("unsupported");
    expect(stored()).toEqual([]);
    expect(rows()).toEqual([]);
  });

  test("1억 화소를 넘으면 거절", { timeout: 30_000 }, async () => {
    const huge = await canvas(10_001, 10_000).png().toBuffer();
    expect(await savePhoto(huge)).toBe("too-large");
    expect(stored()).toEqual([]);
  });

  test("변환한 HEIC가 1억 화소를 넘어도 거절", { timeout: 30_000 }, async () => {
    vi.mocked(convert).mockResolvedValueOnce(await canvas(10_001, 10_000).png().toBuffer());
    expect(await savePhoto(ftyp("heic"))).toBe("too-large");
  });

  test("행을 넣지 못하면 파일도 남기지 않는다", async () => {
    db().exec("DROP TABLE photos");
    await expect(savePhoto(await jpeg(40, 30))).rejects.toThrow();
    expect(stored()).toEqual([]);
  });
});

describe("HEIC", () => {
  test.each([
    ftyp("heic", "mif1"),
    ftyp("heix"),
    ftyp("hevc"),
    ftyp("heim"),
    ftyp("heis"),
    ftyp("hevm"),
    ftyp("hevs"),
    ftyp("mif1", "miaf"),
    ftyp("msf1"),
    ftyp("isom", "heic"),
  ])("HEIC는 변환기를 거친다 (%#)", async (bytes) => {
    vi.mocked(convert).mockResolvedValueOnce(await jpeg(40, 30));
    expect(await save(bytes)).toMatchObject({ width: 40, height: 30 });
    expect(convert).toHaveBeenCalledOnce();
    expect(vi.mocked(convert).mock.calls[0]![0]).toMatchObject({ format: "JPEG", buffer: bytes });
  });

  test("변환하지 못하면 거절하고 까닭을 한 줄 적는다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(convert).mockRejectedValueOnce(new Error("HEIF\nprocessing error"));
    expect(await savePhoto(ftyp("heic"))).toBe("unsupported");
    expect(error.mock.calls).toEqual([["사진 변환 실패 (heic, 16바이트): Error: HEIF processing error"]]);
    expect(stored()).toEqual([]);
  });

  test("한 번에 하나씩 변환하고, 실패해도 다음 것은 돈다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await jpeg(40, 30);
    let running = 0;
    let most = 0;
    const slow = (fail: boolean) => async () => {
      most = Math.max(most, ++running);
      await new Promise((done) => setTimeout(done, 20));
      running--;
      if (fail) throw new Error("broken");
      return result;
    };
    vi.mocked(convert).mockImplementationOnce(slow(true)).mockImplementationOnce(slow(false)).mockImplementationOnce(slow(false));
    // 셋 중 무엇이 먼저 변환기에 닿을지는 정해져 있지 않다. 맨 먼저 닿은 것이 실패한다.
    const all = await Promise.all([1, 2, 3].map(() => savePhoto(ftyp("heic"))));
    expect(convert).toHaveBeenCalledTimes(3);
    expect(most).toBe(1);
    const saved = all.filter((result) => typeof result === "object");
    expect(all.filter((result) => result === "unsupported")).toHaveLength(1);
    expect(saved).toEqual([expect.objectContaining({ width: 40 }), expect.objectContaining({ width: 40 })]);
    expect(rows()).toHaveLength(2);
  });

  /** 변환기가 내놓는, 색 정보가 없는 한 가지 색의 JPEG */
  const plain = () => sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 100, b: 50 } } }).jpeg({ quality: 100 }).toBuffer();
  const p3 = async () => (await sharp(await canvas(1, 1).withIccProfile("p3").jpeg().toBuffer()).metadata()).icc!;
  const pixel = async (id: string) => [...(await sharp(file(id, "view")).raw().toBuffer()).subarray(0, 3)];
  const near = (actual: number[], expected: number[]) =>
    actual.forEach((value, i) => expect(Math.abs(value - expected[i]!), `${actual} ≠ ${expected}`).toBeLessThanOrEqual(4));

  test("Display P3 색은 sRGB 값으로 바꿔 저장한다", async () => {
    const converted = await plain();
    vi.mocked(convert).mockResolvedValueOnce(converted);
    const { id } = await save(heicWith(colr("prof", await p3())));
    // P3의 (200, 100, 50)은 sRGB로 (215, 93, 32)
    near(await pixel(id), [215, 93, 32]);
    await expectClean(id);
  });

  test.each([
    ["프로파일이 없으면", async () => ftyp("heic")],
    ["크기가 틀린 상자면", async () => heicWith(colr("prof", await p3())).subarray(0, 300)],
    ["ICC가 아닌 내용이면", async () => heicWith(colr("prof", Buffer.alloc(600, 7)))],
    ["머리글만 맞고 속이 망가졌으면", async () => heicWith(colr("prof", Buffer.concat([(await p3()).subarray(0, 128), Buffer.alloc(400, 7)])))],
  ])("%s 색을 그대로 저장한다", async (_, make) => {
    vi.mocked(convert).mockResolvedValueOnce(await plain());
    near(await pixel((await save(await make())).id), [200, 100, 50]);
  });

  test("색 프로파일 때문에 실패하면, 크기와 오류의 이름을 한 줄 적는다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(convert).mockResolvedValueOnce(await plain());
    const heic = heicWith(colr("prof", await p3()));
    vi.spyOn(sharp.prototype, "toBuffer").mockRejectedValueOnce(new RangeError("프로파일의 속 내용"));
    near(await pixel((await save(heic)).id), [200, 100, 50]);
    expect(error.mock.calls).toEqual([[`색 프로파일을 쓰지 못해서 없이 저장해요 (heic, ${heic.length}바이트): RangeError`]]);
  });

  test.skipIf(!existsSync(realHeic))("진짜 HEIC 사진을 바꿔 저장한다", { timeout: 60_000 }, async () => {
    const result = await save(readFileSync(realHeic));
    expect(result).toMatchObject({ width: 1280, height: 854 });
    await expectClean(result.id);
  });
});

/** 사진 폴더에 파일을 만들고 고친 시각을 그만큼 전으로 돌린다. */
function plant(name: string, age: number, now: Date, content = "x") {
  mkdirSync(photoDir, { recursive: true });
  const path = join(photoDir, name);
  writeFileSync(path, content);
  setAge(path, age, now);
  return path;
}
function setAge(path: string, age: number, now: Date) {
  const at = new Date(now.getTime() - age);
  utimesSync(path, at, at);
}
const named = (letter: string, size = "view") => `${letter.repeat(22)}-${size}.webp`;
const asideFiles = () => (existsSync(aside) ? readdirSync(aside).sort() : []);
const quiet = () => ({
  log: vi.spyOn(console, "log").mockImplementation(() => {}),
  error: vi.spyOn(console, "error").mockImplementation(() => {}),
});

describe("남은 파일", () => {
  test("DB가 사진을 몰라도 한 바이트도 잃지 않고 옮기기만 하며, 주소로는 볼 수 없다", async () => {
    const { log } = quiet();
    const now = new Date();
    const saved = [await save(await jpeg(40, 30)), await save(await jpeg(60, 30))];
    const before = new Map(stored().map((name) => [name, readFileSync(join(photoDir, name))]));
    for (const name of before.keys()) setAge(join(photoDir, name), 40 * DAY, now);
    setDb(openDb(":memory:")); // 새로 만든 DB
    expect(asideFiles()).toEqual([]);

    expect(await cleanupOrphans(now)).toBe(0);

    expect(stored()).toEqual([]);
    expect(asideFiles()).toEqual([...before.keys()]);
    for (const [name, bytes] of before) expect(readFileSync(join(aside, name))).toEqual(bytes);
    expect(log.mock.calls).toEqual([["행이 없는 사진 파일 4개를 leftover-photos 폴더로 옮겼어요."]]);
    for (const { id } of saved) {
      for (const name of [`${id}-view.webp`, `${id}-thumb.webp`, `../leftover-photos/${id}-view.webp`, `..\\leftover-photos\\${id}-view.webp`]) {
        const res = await GET(new Request(`${SITE}/photos/x`), { params: Promise.resolve({ file: name }) });
        expect(res.status, name).toBe(404);
      }
    }
  });

  test("어린 파일, 행이 있는 파일, 남의 파일은 그대로 두고, 옮길 것이 없으면 폴더도 기록도 없다", async () => {
    const { log } = quiet();
    const now = new Date();
    const kept = await save(await jpeg(40, 30));
    setAge(file(kept.id, "view"), 3 * DAY, now);
    const stay = [
      plant(named("b"), DAY / 2, now),
      plant(`${named("b", "thumb")}.tmp`, DAY / 2, now),
      ...["holiday.webp", "holiday.tmp", "old-view.webp.tmp", `${"c".repeat(21)}-view.webp`, named("c", "full"), `${named("c")}.bak`].map(
        (name) => plant(name, 2 * DAY, now),
      ),
    ];
    await cleanupOrphans(now);
    for (const path of [...stay, file(kept.id, "view"), file(kept.id, "thumb")]) expect(existsSync(path), path).toBe(true);
    expect(existsSync(aside)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  test("하루 지난 우리 임시 파일은 지운다", async () => {
    const { log } = quiet();
    const now = new Date();
    const half = [plant(`${named("a")}.tmp`, 2 * DAY, now), plant(`${named("a", "thumb")}.tmp`, 2 * DAY, now)];
    await cleanupOrphans(now);
    expect(half.map((path) => existsSync(path))).toEqual([false, false]);
    expect(existsSync(aside)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  test("옮긴 곳에 같은 이름이 있으면 둘 다 남긴다", async () => {
    quiet();
    const now = new Date();
    mkdirSync(aside, { recursive: true });
    writeFileSync(join(aside, named("a")), "first");
    for (const content of ["second", "third"]) {
      plant(named("a"), 2 * DAY, now, content);
      await cleanupOrphans(now);
    }
    expect(asideFiles().map((name) => readFileSync(join(aside, name), "utf8")).sort()).toEqual(["first", "second", "third"]);
    expect(readFileSync(join(aside, named("a")), "utf8")).toBe("first");
    expect(stored()).toEqual([]);
  });

  test("옮기거나 지우지 못하면 적고 나머지를 한다", async () => {
    const { error } = quiet();
    const now = new Date();
    // 폴더가 있어야 할 자리에 파일이 있으면 옮길 수 없고, 파일 자리에 폴더가 있으면 지울 수 없다.
    writeFileSync(aside, "not a folder");
    const rowless = plant(named("a"), 2 * DAY, now);
    const stuck = join(photoDir, `${named("b")}.tmp`);
    mkdirSync(stuck);
    setAge(stuck, 2 * DAY, now);
    const half = plant(`${named("c")}.tmp`, 2 * DAY, now);
    await cleanupOrphans(now);
    expect([existsSync(rowless), existsSync(stuck), existsSync(half)]).toEqual([true, true, false]);
    const written = error.mock.calls.map(String).join("\n");
    expect(error).toHaveBeenCalledTimes(2);
    expect(written).toContain(named("a"));
    expect(written).toContain(`${named("b")}.tmp`);
  });
});

test("남은 파일을 치우다가 멈춰도, 그때까지 옮긴 수는 적는다", async () => {
  const { log } = quiet();
  const now = new Date();
  for (const letter of ["a", "b", "c"]) plant(named(letter), 2 * DAY, now);
  let asked = 0;
  const hasRow = () => {
    if (++asked === 3) throw new Error("DB가 잠겼어요");
    return false;
  };
  await expect(clearLeftoverFiles(now, hasRow)).rejects.toThrow("DB가 잠겼어요");
  expect(asideFiles()).toHaveLength(2);
  expect(log.mock.calls).toEqual([["행이 없는 사진 파일 2개를 leftover-photos 폴더로 옮겼어요."]]);
});

describe("지우기와 정리", () => {
  test("행과 파일을 지우고, 이미 없어도 괜찮다", async () => {
    const a = await save(await jpeg(40, 30));
    const b = await save(await jpeg(40, 30));
    expect(photosExist([a.id, b.id])).toBe(true);
    expect(photosExist([])).toBe(true);
    rmSync(file(a.id, "view"));
    await deletePhotos([a.id, "nope"]);
    await deletePhotos([a.id]);
    expect(photosExist([a.id])).toBe(false);
    expect(photosExist([a.id, b.id])).toBe(false);
    expect(stored()).toEqual([`${b.id}-thumb.webp`, `${b.id}-view.webp`]);
  });

  test("photoSizes: 보기용 크기를 주고, 없는 사진은 빠진다", async () => {
    const wide = await save(await jpeg(4000, 2000));
    const tall = await save(await jpeg(30, 40));
    expect(photoSizes([wide.id, "nope", tall.id, wide.id])).toEqual(
      new Map([
        [wide.id, { width: 2560, height: 1280 }],
        [tall.id, { width: 30, height: 40 }],
      ]),
    );
    expect(photoSizes([])).toEqual(new Map());
  });

  test("30일 지난 남은 사진만 지운다", async () => {
    const now = new Date();
    const ago = (days: number) => new Date(now.getTime() - days * DAY);
    const used = await save(await jpeg(40, 30), ago(40));
    const orphan = await save(await jpeg(40, 30), ago(40));
    const fresh = await save(await jpeg(40, 30), ago(5));
    createPost(
      { boardId: listBoards()[0]!.id, title: "글", date: "2026-12-01", time: "day", weather: null, temp: null, place: null, song: null, blocks: [], coverPhotoId: used.id },
      "one",
    );
    expect(await cleanupOrphans(now)).toBe(1);
    expect(photosExist([used.id, fresh.id])).toBe(true);
    expect(photosExist([orphan.id])).toBe(false);
    expect(existsSync(file(orphan.id, "view"))).toBe(false);
    expect(existsSync(file(used.id, "view"))).toBe(true);
  });

  test("사진 폴더가 없어도 된다", async () => {
    expect(await cleanupOrphans(new Date())).toBe(0);
    expect(existsSync(aside)).toBe(false);
  });

  test("서버가 시작한 뒤 한 번, 그 뒤로 하루마다 정리하고 오류는 적기만 한다", async () => {
    const longAgo = new Date(Date.now() - 40 * DAY);
    const first = await save(await jpeg(40, 30), longAgo);
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await register();
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.waitFor(() => expect(photosExist([first.id])).toBe(false));

    const second = await save(await jpeg(40, 30), longAgo);
    await vi.advanceTimersByTimeAsync(DAY);
    await vi.waitFor(() => expect(photosExist([second.id])).toBe(false));

    db().exec("DROP TABLE photos");
    await vi.advanceTimersByTimeAsync(DAY);
    await vi.waitFor(() => expect(error).toHaveBeenCalledOnce());
    vi.clearAllTimers();
  });

  test("Node가 아닌 실행 환경에서는 정리하지 않는다", async () => {
    vi.useFakeTimers();
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await register();
    expect(vi.getTimerCount()).toBe(0);
  });
});

const cookie = () => sessionCookie(createSession(env().users[0], new Date())).split(";")[0]!;

function upload(body: Buffer | null, { login = true, headers = {} as Record<string, string> } = {}) {
  const form = new FormData();
  if (body) form.set("file", new File([new Uint8Array(body)], "photo.jpg"));
  return new Request(`${SITE}/api/photos`, {
    method: "POST",
    body: form,
    headers: { origin: SITE, ...(login ? { cookie: cookie() } : {}), ...headers },
  });
}

describe("올리기 API", () => {
  const MAX = 40 * 1024 * 1024;
  const tooBig = { error: "사진 한 장은 40MB까지 올릴 수 있어요" };

  test("201과 ID, 크기", async () => {
    const res = await POST(upload(await jpeg(60, 30)));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toEqual({ id: body.id, width: 60, height: 30 });
    expect(photosExist([body.id])).toBe(true);
  });

  test("로그인하지 않으면 401", async () => {
    expect((await POST(upload(await jpeg(10, 10), { login: false }))).status).toBe(401);
    expect(stored()).toEqual([]);
  });

  test("사진이 아니면 415", async () => {
    const res = await POST(upload(Buffer.from("<svg/>")));
    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({ error: "JPEG, PNG, WebP, HEIC 사진만 올릴 수 있어요" });
  });

  test("Content-Length가 크게 넘으면 본문을 읽지 않고 413", async () => {
    const req = upload(await jpeg(10, 10), { headers: { "content-length": String(MAX * 2) } });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual(tooBig);
    expect(req.bodyUsed).toBe(false);
  });

  test("파일이 40MB를 넘으면 413", async () => {
    const res = await POST(upload(Buffer.alloc(MAX + 1)));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual(tooBig);
  });

  test("1억 화소를 넘어도 413", { timeout: 30_000 }, async () => {
    expect((await POST(upload(await canvas(10_001, 10_000).png().toBuffer()))).status).toBe(413);
  });

  test("파일이 없으면 400", async () => {
    expect((await POST(upload(null))).status).toBe(400);
    const notForm = new Request(`${SITE}/api/photos`, { method: "POST", body: "hello", headers: { origin: SITE, cookie: cookie() } });
    expect((await POST(notForm)).status).toBe(400);
  });
});

describe("사진 보기", () => {
  const get = (name: string, headers: Record<string, string> = {}) => GET(new Request(`${SITE}/photos/${name}`, { headers }), { params: Promise.resolve({ file: name }) });

  test("하루까지만 캐시한다", async () => {
    const { id } = await save(await jpeg(40, 30));
    for (const size of ["view", "thumb"]) {
      const res = await get(`${id}-${size}.webp`);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
      expect(res.headers.get("content-type")).toBe("image/webp");
      expect(Buffer.from(await res.arrayBuffer())).toEqual(readFileSync(file(id, size)));
    }
  });

  test("이미 받은 사진이면 다시 보내지 않는다(304). 지운 사진이면 그래도 404", async () => {
    const { id } = await save(await jpeg(40, 30));
    const [view, thumb] = [await get(`${id}-view.webp`), await get(`${id}-thumb.webp`)].map((res) => res.headers.get("etag")!);
    // W/가 없는, 한 바이트까지 같다는 뜻의 이름표
    expect(view).toMatch(/^"[^"]+"$/);
    expect(thumb).not.toBe(view);
    // 앞에 있는 Cloudflare는 이름표를 약한 것(W/)으로 바꾸기도 한다.
    const same = [view!, `W/${view}`, `"old", ${view}`, `"old",W/${view} , "new"`, "*", " * "];
    for (const seen of same) {
      const res = await get(`${id}-view.webp`, { "if-none-match": seen });
      expect(res.status, seen).toBe(304);
      expect(await res.text()).toBe("");
      expect(res.headers.get("etag")).toBe(view);
      expect(res.headers.get("cache-control")).toBe("public, max-age=86400");
    }
    for (const seen of [thumb!, '"old"', view!.slice(1, -1), '""', ""]) expect((await get(`${id}-view.webp`, { "if-none-match": seen })).status, seen).toBe(200);

    await deletePhotos([id]);
    for (const seen of same) {
      const res = await get(`${id}-view.webp`, { "if-none-match": seen });
      expect(res.status, seen).toBe(404);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  test("없는 사진은 캐시하지 않는 404", async () => {
    const res = await get(`${"a".repeat(22)}-view.webp`);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  test("파일 이름으로 밖을 볼 수 없다", async () => {
    writeFileSync(join(dataDir, "ols.db"), "secret");
    const { id } = await save(await jpeg(40, 30));
    writeFileSync(join(photoDir, "old-view.webp"), "x");
    for (const name of ["..%2F..%2Fols.db", "../ols.db", "..\\ols.db", "old-view.webp", `${id}-view.webp.tmp`, `${id}-full.webp`, `../photos/${id}-view.webp`]) {
      expect((await get(name)).status).toBe(404);
    }
  });
});

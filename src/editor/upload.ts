import { MAX_PHOTO_BYTES } from "../lib/photo-limit";

export type SentPhoto = { id: string; width: number; height: number };

/** retry: 다시 해 볼 만하다. refused: 이 파일은 받지 않는다. login: 로그인이 풀렸다. */
export class UploadError extends Error {
  readonly kind: "retry" | "refused" | "login";
  constructor(kind: UploadError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

export type Upload = {
  file: File;
  status: "waiting" | "sending" | "done" | "failed";
  /** 보낸 만큼. 0에서 1 */
  progress: number;
  /** 다 올라간 뒤에만 */
  photo: SentPhoto | null;
  /** 실패했을 때만 */
  error: UploadError | null;
};

export type Uploader = {
  /** 고른 순서대로 줄을 세우고, 사진마다의 열쇠를 준다. */
  add(files: File[]): string[];
  /** 실패한 사진을 다시 보낸다. */
  retry(key: string): void;
  /** 이 사진을 잊는다. 보내는 중이면 멈춘다. */
  remove(key: string): void;
  /** 지금 상태. 바뀐 것이 없으면 같은 Map이다. */
  uploads(): ReadonlyMap<string, Upload>;
  subscribe(cb: () => void): () => void;
};

type Send = (file: File, onProgress: (progress: number) => void, signal: AbortSignal) => Promise<SentPhoto>;

/** 막대가 매끄럽게 움직이는 만큼만. 사파리는 1밀리초에 한 번보다 자주 알리기도 한다. */
const PROGRESS_MS = 100;

/** 잦은 소식을 PROGRESS_MS에 한 번만 전한다. 처음 것은 바로, 마지막 것은 늦더라도 꼭 전한다. */
function thinned(tell: (progress: number) => void): (progress: number) => void {
  let next: number | null = null;
  let resting = false;
  function pass() {
    const progress = next;
    next = null;
    // 쉬는 동안 온 것이 없으면, 다음 소식은 바로 전한다.
    resting = progress !== null;
    if (progress === null) return;
    setTimeout(pass, PROGRESS_MS);
    tell(progress);
  }
  return (progress) => {
    next = progress;
    if (!resting) pass();
  };
}

/** 사진을 정해진 수만큼씩, 요청 하나에 한 장씩 보낸다. */
export function createUploader({ concurrency, send }: { concurrency: number; send: Send }): Uploader {
  let uploads: ReadonlyMap<string, Upload> = new Map();
  const listeners = new Set<() => void>();
  /** 보내는 중인 사진 */
  const sending = new Map<string, AbortController>();
  let count = 0;

  const patched = (key: string, patch: Partial<Upload>) => new Map(uploads).set(key, { ...uploads.get(key)!, ...patch });

  /** 바뀐 목록을 받아서 빈자리만큼 기다리던 사진을 보내고, 한 번에 알린다. */
  function advance(next: Map<string, Upload>) {
    const starting = [...next].filter(([, { status }]) => status === "waiting").slice(0, concurrency - sending.size);
    for (const [key, upload] of starting) {
      next.set(key, { ...upload, status: "sending" });
      sending.set(key, new AbortController());
    }
    uploads = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        // 여기서 멈추면 아래의 사진은 "보내는 중"인 채로 영영 나가지 않는다.
        // 사파리에는 15.4부터 reportError가 있다.
        if (typeof reportError === "function") reportError(error);
        else console.error(error);
      }
    }
    for (const [key, { file }] of starting) void sendOne(key, file, sending.get(key)!);
  }

  async function sendOne(key: string, file: File, controller: AbortController) {
    // 지운 사진의 소식이 뒤늦게 와도 되살리지 않는다.
    const wanted = () => sending.get(key) === controller;
    let result: Partial<Upload>;
    try {
      const photo = await send(file, thinned((progress) => wanted() && advance(patched(key, { progress }))), controller.signal);
      result = { status: "done", progress: 1, photo };
    } catch (error) {
      result = { status: "failed", error: error instanceof UploadError ? error : new UploadError("retry", FAILED) };
    }
    if (!wanted()) return;
    sending.delete(key);
    advance(patched(key, result));
  }

  return {
    add(files) {
      const added = files.map((file): [string, Upload] => [`u${++count}`, { file, status: "waiting", progress: 0, photo: null, error: null }]);
      advance(new Map([...uploads, ...added]));
      return added.map(([key]) => key);
    },
    retry(key) {
      if (uploads.get(key)?.status === "failed") advance(patched(key, { status: "waiting", progress: 0, error: null }));
    },
    remove(key) {
      sending.get(key)?.abort();
      sending.delete(key);
      const next = new Map(uploads);
      if (next.delete(key)) advance(next);
    },
    uploads: () => uploads,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}

export const LOGIN_EXPIRED = "로그인이 풀렸어요. 새 탭에서 로그인한 뒤, 여기로 돌아와 ‘다시 시도’를 눌러 주세요.";
const FAILED = "사진을 올리지 못했어요. 다시 시도해 주세요.";
const TOO_LARGE = "사진 한 장은 40MB까지 올릴 수 있어요";
/** 이만큼 아무 소식이 없으면 끊긴 것으로 본다. 다 보낸 뒤 서버가 HEIC를 바꾸는 시간도 들어간다. */
const SILENCE_MS = 120_000;

/** 실패한 답을 사람에게 보일 까닭으로. 서버의 문장이 있으면 그것을 쓴다. */
function failure(status: number, body: unknown): UploadError {
  const message = typeof (body as { error?: unknown } | null)?.error === "string" ? (body as { error: string }).error : null;
  if (status === 401) return new UploadError("login", LOGIN_EXPIRED);
  // 앞에 있는 Cloudflare가 거절하면 우리 문장이 없다.
  if (status === 413) return new UploadError("refused", message ?? TOO_LARGE);
  if (status === 415) return new UploadError("refused", message ?? "이 파일은 올릴 수 없어요");
  return new UploadError("retry", message ?? FAILED);
}

/** 사진 한 장을 POST /api/photos로 보낸다. fetch는 얼마나 보냈는지 알려주지 않아서 XMLHttpRequest를 쓴다. */
export const sendPhoto: Send = (file, onProgress, signal) =>
  new Promise((resolve, reject) => {
    if (file.size > MAX_PHOTO_BYTES) return reject(new UploadError("refused", TOO_LARGE));
    const form = new FormData();
    form.append("file", file);
    const request = new XMLHttpRequest();
    request.open("POST", "/api/photos");
    request.responseType = "json";

    let silence: ReturnType<typeof setTimeout>;
    const waitAgain = () => {
      clearTimeout(silence);
      silence = setTimeout(() => request.abort(), SILENCE_MS);
    };
    request.upload.onprogress = ({ loaded, total }) => {
      waitAgain();
      if (total > 0) onProgress(loaded / total);
    };
    request.onloadend = () => {
      clearTimeout(silence);
      const { status, response } = request;
      if (status === 201 && response?.id) resolve(response);
      // 0: 답을 받지 못했다
      else if (status === 0) reject(new UploadError("retry", "사진을 보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요."));
      else reject(failure(status, response));
    };
    signal.addEventListener("abort", () => request.abort());
    waitAgain();
    request.send(form);
  });

/**
 * 사진 고르기 창에 줄 형식.
 * Safari 17부터는 목록에 HEIC가 있으면 JPEG와 PNG까지 HEIC로 바꿔서 준다. 없으면 아이폰이 HEIC를 JPEG로 바꿔 주므로,
 * Safari와 아이폰, 아이패드의 모든 브라우저(같은 엔진)에서는 HEIC를 적지 않는다. 다른 브라우저는 HEIC 파일을 직접 고를 수 있어야 한다.
 */
export function photoAccept(): string {
  const appleEngine = "GestureEvent" in window;
  return appleEngine ? "image/jpeg,image/png,image/webp" : "image/jpeg,image/png,image/webp,.heic,.heif";
}

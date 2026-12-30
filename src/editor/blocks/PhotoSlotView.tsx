import { useEffect, useState, useSyncExternalStore } from "react";
import { photoUrl } from "../../lib/photo-url";
import type { PhotoSlot } from "../post-state";
import type { Upload, Uploader } from "../upload";

export type SlotActions = {
  uploader: Uploader;
  /** 서버에서 찾을 수 없던 사진 */
  missing: ReadonlySet<string>;
  onMissing: (photoId: string) => void;
  onChoose: (index: number) => void;
  onRetry: (upload: string) => void;
  /** 올린 사진이 서버의 것으로 보이기 시작했다 */
  onShown: (upload: string) => void;
};

type Props = SlotActions & { slot: PhotoSlot; index: number; name: string; size: "view" | "thumb"; onRemove?: (index: number) => void };

/** 사진 한 장의 자리: 고르기 전, 올리는 중(미리보기), 실패, 다 올라감, 서버에서 사라짐 */
export function PhotoSlotView({ slot, index, name, size, uploader, missing, onMissing, onChoose, onRetry, onShown, onRemove }: Props) {
  const upload = useSyncExternalStore(uploader.subscribe, () => (slot.upload === null ? undefined : uploader.uploads().get(slot.upload)));
  const lost = slot.id !== null && missing.has(slot.id);

  if (slot.id === null && !upload) {
    return (
      <button type="button" className="write-slot write-slot-empty" data-main={index === 0 || undefined} onClick={() => onChoose(index)}>
        {name} 고르기
      </button>
    );
  }
  return (
    <div className="write-slot">
      {slot.id !== null && !lost && <ServerPhoto key={slot.id} id={slot.id} size={size} onShown={() => upload && onShown(slot.upload!)} onMissing={onMissing} />}
      {upload && <Preview file={upload.file} />}
      {upload && <UploadStatus upload={upload} onRetry={() => onRetry(slot.upload!)} onChoose={() => onChoose(index)} />}
      {lost && (
        <div className="write-slot-trouble">
          <p>사진을 찾을 수 없어요</p>
          <button type="button" onClick={() => onChoose(index)}>
            다른 사진 고르기
          </button>
        </div>
      )}
      {onRemove && (
        <button type="button" className="write-slot-remove" aria-label={`${name} 빼기`} onClick={() => onRemove(index)}>
          ✕
        </button>
      )}
    </div>
  );
}

/** 이 기기의 파일을 바로 보여준다. 브라우저가 그릴 수 없는 형식(HEIC)이면 이름을 보여준다. */
function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  const [drawable, setDrawable] = useState(true);
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    setDrawable(true);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  if (!drawable) return <p className="write-file-name">{file.name}</p>;
  return url && <img src={url} alt={file.name} draggable={false} onError={() => setDrawable(false)} />;
}

function UploadStatus({ upload: { file, status, progress, error }, onRetry, onChoose }: { upload: Upload; onRetry: () => void; onChoose: () => void }) {
  if (status === "done") return null;
  if (status === "failed") {
    return (
      <div className="write-slot-trouble">
        <p role="alert">{error!.message}</p>
        <div>
          {/* 이 화면을 떠나면 고른 사진을 잃는다. 새 탭이 /write로 가면 보관본 하나를 두 탭이 함께 쓰게 된다. */}
          {error!.kind === "login" && (
            <a href="/login?next=/blog" target="_blank">
              로그인
            </a>
          )}
          {error!.kind === "refused" ? (
            <button type="button" onClick={onChoose}>
              다른 사진 고르기
            </button>
          ) : (
            <button type="button" onClick={onRetry}>
              다시 시도
            </button>
          )}
        </div>
      </div>
    );
  }
  const percent = Math.round(progress * 100);
  // 다 보낸 뒤에도 서버가 사진을 줄이는 동안은 끝난 것이 아니다.
  const label = status === "waiting" ? "기다리는 중" : percent < 100 ? `올리는 중 ${percent}%` : "마무리하는 중";
  return (
    <div className="write-slot-progress">
      <span>{label}</span>
      <div role="progressbar" aria-label={`${file.name} 올리기`} aria-valuenow={percent}>
        <i style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

type ServerPhotoProps = { id: string; size: "view" | "thumb"; onShown: () => void; onMissing: (id: string) => void };

/** 서버의 사진. 안 보이면 사진이 없어진 것인지, 연결이 끊긴 것인지 물어본다. */
function ServerPhoto({ id, size, onShown, onMissing }: ServerPhotoProps) {
  const [failed, setFailed] = useState(false);
  const src = photoUrl(id, size);

  async function findReason() {
    const res = await fetch(src, { method: "HEAD", cache: "no-store" }).catch(() => null);
    if (res?.status === 404) onMissing(id);
    else setFailed(true);
  }

  if (failed) {
    return (
      <div className="write-slot-trouble">
        <p>사진을 불러오지 못했어요</p>
        <button type="button" onClick={() => setFailed(false)}>
          다시 불러오기
        </button>
      </div>
    );
  }
  return <img src={src} alt="올린 사진" draggable={false} onLoad={onShown} onError={findReason} />;
}

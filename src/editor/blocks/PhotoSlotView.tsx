import { useEffect, useState, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from "react";
import { photoUrl } from "../../lib/photo-url";
import type { PhotoSlot } from "../post-state";
import type { Upload, Uploader } from "../upload";

export type SlotActions = {
  uploader: Uploader;
  /** 서버에서 찾을 수 없던 사진 */
  missing: ReadonlySet<string>;
  onMissing: (photoId: string) => void;
  /** 이 조각에 있는 대표 사진. 없으면 null */
  cover: string | null;
  onCover: (photoId: string) => void;
  onChoose: (index: number) => void;
  onRetry: (upload: string) => void;
  /** 올린 사진이 서버의 것으로 보이기 시작했다 */
  onShown: (upload: string) => void;
};

type Props = SlotActions & { slot: PhotoSlot; index: number; name: string; size: "view" | "thumb"; onRemove?: (index: number) => void };

/** 사진 한 장의 자리: 고르기 전, 올리는 중(미리보기), 실패, 다 올라감, 서버에서 사라짐 */
export function PhotoSlotView({ slot, index, name, size, uploader, missing, onMissing, cover, onCover, onChoose, onRetry, onShown, onRemove }: Props) {
  const upload = useSyncExternalStore(uploader.subscribe, () => (slot.upload === null ? undefined : uploader.uploads().get(slot.upload)));
  /** 사진의 가로 ÷ 세로. 글 화면처럼 세로 사진은 한 화면에 다 들어오게 줄인다. */
  const [ratio, setRatio] = useState(0);
  const measure = ({ currentTarget: { naturalWidth, naturalHeight } }: SyntheticEvent<HTMLImageElement>) => setRatio(naturalHeight === 0 ? 0 : naturalWidth / naturalHeight);
  const lost = slot.id !== null && missing.has(slot.id);

  if (slot.id === null && !upload) {
    return (
      <button type="button" className="write-slot write-slot-empty" data-main={index === 0 || undefined} onClick={() => onChoose(index)}>
        {name} 고르기
      </button>
    );
  }
  return (
    <div className="write-slot" data-tall={(size === "view" && ratio > 0 && ratio < 1) || undefined} style={{ "--ratio": ratio } as CSSProperties}>
      {slot.id !== null && !lost && <ServerPhoto key={slot.id} id={slot.id} size={size} onMeasure={measure} onShown={() => upload && onShown(slot.upload!)} onMissing={onMissing} />}
      {upload && <Preview file={upload.file} onMeasure={measure} />}
      {upload && <UploadStatus upload={upload} onRetry={() => onRetry(slot.upload!)} onChoose={() => onChoose(index)} />}
      {lost && (
        <div className="write-slot-trouble">
          <p>사진을 찾을 수 없어요</p>
          <button type="button" onClick={() => onChoose(index)}>
            다른 사진 고르기
          </button>
        </div>
      )}
      {slot.id !== null && !lost && (
        <button type="button" className="tag" aria-pressed={slot.id === cover} onClick={() => onCover(slot.id!)}>
          {slot.id === cover ? "대표 사진" : "대표 사진으로"}
        </button>
      )}
      {onRemove && (
        <button type="button" className="write-slot-remove" aria-label={`${name} 빼기`} onClick={() => onRemove(index)}>
          <svg viewBox="0 0 28 28" aria-hidden="true">
            <path d="M5 5l18 18M23 5L5 23" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** 이 기기의 파일을 바로 보여준다. 브라우저가 그릴 수 없는 형식(HEIC)이면 이름을 보여준다. */
function Preview({ file, onMeasure }: { file: File; onMeasure: (event: SyntheticEvent<HTMLImageElement>) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [drawable, setDrawable] = useState(true);
  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    setDrawable(true);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  if (!drawable) return <p className="write-file-name">{file.name}</p>;
  return url && <img src={url} alt={file.name} draggable={false} onLoad={onMeasure} onError={() => setDrawable(false)} />;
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
            <a href="/login?next=/" target="_blank">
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

type ServerPhotoProps = { id: string; size: "view" | "thumb"; onMeasure: (event: SyntheticEvent<HTMLImageElement>) => void; onShown: () => void; onMissing: (id: string) => void };

/** 서버의 사진. 안 보이면 사진이 없어진 것인지, 연결이 끊긴 것인지 물어본다. */
function ServerPhoto({ id, size, onMeasure, onShown, onMissing }: ServerPhotoProps) {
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
  return (
    <img
      src={src}
      alt="올린 사진"
      draggable={false}
      onLoad={(event) => {
        onMeasure(event);
        onShown();
      }}
      onError={findReason}
    />
  );
}

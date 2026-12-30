import { LOGIN_EXPIRED } from "./upload";

/** 찾아보는 사이 로그인이 풀렸다. 올리는 사진을 잃지 않게, 이 화면을 떠나지 않고 새 탭에서 로그인한 뒤 다시 찾는다. */
export const LoginExpired = ({ onRetry }: { onRetry: () => void }) => (
  <div className="info-refused">
    <p role="alert">{LOGIN_EXPIRED}</p>
    <div className="info-line">
      <a href="/login?next=/blog" target="_blank">
        로그인
      </a>
      <button
        type="button"
        onClick={(event) => {
          // 이 단추는 사라진다. 초점을 그 부분에 남긴다.
          event.currentTarget.closest("section")!.focus({ preventScroll: true });
          onRetry();
        }}
      >
        다시 시도
      </button>
    </div>
  </div>
);

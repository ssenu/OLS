/** 글이나 사진 위에 떠 있는 둥근 "닫기" 단추. PC는 오른쪽 위, 폰은 왼쪽 위. */
export function CloseButton({ onClick }: { onClick?: () => void }) {
  return (
    <button type="button" className="post-close" aria-label="닫기" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" />
      </svg>
    </button>
  );
}

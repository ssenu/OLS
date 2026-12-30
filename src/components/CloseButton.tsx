export const CloseIcon = () => (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <path d="M4 4l20 20M24 4L4 24" />
  </svg>
);

/** 오른쪽 위의 X */
export function CloseButton({ onClick }: { onClick?: () => void }) {
  return (
    <button type="button" className="x" aria-label="닫기" onClick={onClick}>
      <CloseIcon />
    </button>
  );
}

/** 소제목. 한 줄짜리 칸이라서 Enter를 눌러도 줄이 바뀌지 않는다. */
export function HeadingBlock({ text, onChange }: { text: string; onChange: (text: string) => void }) {
  return (
    <input
      className="part write-heading"
      aria-label="소제목"
      placeholder="소제목"
      autoComplete="off"
      data-main
      value={text}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

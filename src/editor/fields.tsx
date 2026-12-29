import type { KeyboardEvent, ReactNode } from "react";
import type { InfoField, Reasons } from "./post-info";

// 글 정보의 칸들이 함께 쓰는 것: 칸의 id, 칸 옆의 까닭, 하나만 고르는 단추.

const fieldId = (field: InfoField) => `info-${field}`;
const reasonId = (field: InfoField) => `info-${field}-reason`;

/** 칸에 붙일 id와, 까닭이 있으면 그것을 읽어 주게 하는 것 */
export const fieldProps = (field: InfoField, reasons: Reasons) => ({
  id: fieldId(field),
  ...(reasons[field] && { "aria-invalid": true, "aria-describedby": reasonId(field) }),
});

/** 그 칸의 까닭. 없으면 아무것도 그리지 않는다. */
export const Reason = ({ field, reasons }: { field: InfoField; reasons: Reasons }) =>
  reasons[field] ? (
    <p className="write-problem" id={reasonId(field)}>
      {reasons[field]}
    </p>
  ) : null;

/** 초점을 받은 요소가 어느 칸인지. 까닭이 붙는 칸이 아니면 null */
export const fieldOf = ({ id }: Element) => (id.startsWith("info-") ? (id.slice(5) as InfoField) : null);

/** 그 칸으로 데려간다. */
export function goToField(field: InfoField) {
  const target = document.getElementById(fieldId(field))!;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center" });
}

/** 글자를 조합하던 것을 끝내는 Enter가 아닌 Enter. 사파리는 조합이 끝난 뒤에 keyCode 229로 알린다. */
export const isEnter = ({ key, keyCode, nativeEvent }: KeyboardEvent) => key === "Enter" && !nativeEvent.isComposing && keyCode !== 229;

type PillProps = { name: string; checked: boolean; onPick: () => void; children: ReactNode };

/** 하나만 고르는 단추. 이미 골라진 것을 눌러도 onPick을 부른다. */
export const Pill = ({ name, checked, onPick, children }: PillProps) => (
  <label className="info-pill">
    <input type="radio" name={name} checked={checked} onChange={onPick} onClick={() => checked && onPick()} />
    {children}
  </label>
);

import type { ReactNode, Ref } from "react";
import { CloseButton } from "../components/CloseButton";

type Props = { name: string; onClose: () => void; children: ReactNode; ref?: Ref<HTMLElement> };

/** 날짜, 장소, 날씨를 누르면 바로 아래에 펼쳐지는 칸 */
export const Panel = ({ name, onClose, children, ref }: Props) => (
  <section ref={ref} className="panel" tabIndex={-1} aria-label={name}>
    <CloseButton onClick={onClose} />
    {children}
  </section>
);

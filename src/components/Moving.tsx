import { ViewTransition, type ReactElement } from "react";

/**
 * 화면이 바뀔 때, 한쪽에서 사라지고 다른 쪽에 같은 이름으로 생기는 것을 제자리로 옮겨 준다. 움직이는 모양은 globals.css.
 * 이름은 한 화면에 하나뿐이어야 한다. name이 null이면 옮기지 않는다.
 */
export function Moving({ name, children }: { name: string | null; children: ReactElement }) {
  if (name === null) return children;
  return (
    <ViewTransition name={name} share={name.startsWith("shot-") ? "shot" : "auto"} default="none">
      {children}
    </ViewTransition>
  );
}

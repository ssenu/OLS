type Pair = {
  /** 지금 화면에 있는 것 */
  from: Element | null;
  /** 바뀐 화면에서 그것이 갈 곳 */
  to: () => Element | null;
  name: string;
};

/** 바뀐 화면을 기다리는 가장 긴 시간. 그동안은 화면이 멈춰 있다. */
const PATIENCE_MS = 400;

/**
 * 글을 닫을 때 날씨 표시와 사진을 제자리로 옮긴다. React는 뒤로 가기에서 화면 전환을 하지 않아서 직접 한다.
 * go가 화면을 바꾸기 시작하고, 다 바뀌면 arrived가 끝난다. 이름은 React가 쓰는 것(Moving)과 달라야 한다.
 */
export function morph(go: () => void, arrived: Promise<void>, pairs: Pair[]): void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // 아직 옮겨 가는 중이면 또 움직이지 않고 바로 닫는다. 시작하기 전인 것을 끊으면 React가 오류로 알린다.
  if (still || document.hidden || !document.startViewTransition || document.activeViewTransition) return go();

  const named: HTMLElement[] = [];
  const mark = (element: Element, name: string) => {
    (element as HTMLElement).style.viewTransitionName = name;
    named.push(element as HTMLElement);
  };
  const clear = () => named.forEach(({ style }) => (style.viewTransitionName = ""));

  const leaving = pairs.filter(({ from }) => from !== null && isShown(from));
  for (const { from, name } of leaving) mark(from!, name);
  const transition = document.startViewTransition(async () => {
    clear();
    go();
    await Promise.race([arrived, new Promise((done) => setTimeout(done, PATIENCE_MS))]);
    for (const { to, name } of leaving) {
      const target = to();
      if (target && isShown(target)) mark(target, name);
    }
  });
  transition.finished.then(clear, clear);
  // 움직이기 전에 다른 글을 열면 이 움직임은 버려진다. 오류가 아니다.
  transition.ready.catch(() => {});
}

/**
 * 화면이 옮겨 가는 동안 브라우저는 페이지 대신 그 그림을 보여 줘서, 누른 것이 아무 데도 닿지 않는다.
 * 누르면 움직임을 바로 끝내고 그 자리에 있는 것을 누른 것으로 친다. 돌려받은 함수를 부르면 그만둔다.
 */
export function pressThrough(): () => void {
  const page = document.documentElement;
  let caught = false;
  const onDown = ({ target }: PointerEvent) => {
    const transition = target === page ? document.activeViewTransition : null;
    transition?.skipTransition();
    caught = Boolean(transition);
  };
  const onClick = ({ target, clientX, clientY }: MouseEvent) => {
    if (!caught || target !== page) return;
    caught = false;
    document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("a, button")?.click();
  };
  document.addEventListener("pointerdown", onDown);
  document.addEventListener("click", onClick);
  return () => {
    document.removeEventListener("pointerdown", onDown);
    document.removeEventListener("click", onClick);
  };
}

/** 조금이 아니라 알아볼 만큼 보이는지. 글 안의 것은 스크롤되는 상자에서 잘린 부분을 뺀다. */
function isShown(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  const box = element.closest(".post-scroller")?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
  const enough = Math.min(20, (bottom - top) / 2);
  return bottom - enough > box.top && top + enough < box.bottom;
}

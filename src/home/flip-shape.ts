type Spot = [x: number, y: number];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (a: Spot, b: Spot, t: number): Spot => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const n = (value: number) => value.toFixed(2);
const at = ([x, y]: Spot) => `${n(x)} ${n(y)}`;

/**
 * 달력과 지도 아이콘의 SVG 조각. t가 0이면 달력, 1이면 지도다.
 * 네모난 달력 종이가 누워서 마름모꼴 지도가 되고, 칠해진 하루가 떠올라 핀이 된다.
 */
export function flipShape(t: number): string {
  const move = (a: Spot, b: Spot) => between(a, b, t);
  const [a, b, c, d] = [move([5, 9], [24, 17]), move([43, 9], [47, 31]), move([43, 43], [24, 45]), move([5, 43], [1, 31])];
  // 달력의 가로줄 둘이 지도의 접힌 자국이 된다.
  const fold = (k: number) => `M${at(between(a, d, k))}L${at(between(b, c, k))}`;
  // 달력 위의 고리는 핀 뒤로 숨는다.
  const ring = (x: number) => `M${at(move([x, 3], [24, 11]))}L${at(move([x, 14], [24, 14]))}`;

  const [x, y] = move([32.5, 31.5], [24, 11.5]);
  const r = mix(4.2, 9.2, t);
  const q = r * mix(1, 0.88, t);
  const day =
    `<rect x="${n(x - r)}" y="${n(y - r)}" width="${n(r * 2)}" height="${n(r * 2)}" rx="${n(r * Math.min(1, t * 1.6))}"/>` +
    `<path d="M${n(x - q)} ${n(y + r * mix(0.9, 0.42, t))}L${n(x)} ${n(y + mix(r, 21, t))}L${n(x + q)} ${n(y + r * mix(0.9, 0.42, t))}Z"/>`;

  return (
    `<path d="M${at(a)}L${at(b)}L${at(c)}L${at(d)}Z"/>` +
    `<path d="${fold(mix(0.3, 0.34, t))}${fold(mix(0.3, 0.67, t))}" stroke-width="${n(mix(4, 3, t))}"/>` +
    `<path d="${ring(15)}${ring(33)}"/>` +
    `<g fill="var(--paper)" stroke="var(--paper)" stroke-width="${n(6 * t)}">${day}</g>` +
    `<g fill="currentColor" stroke="none">${day}</g>` +
    `<circle cx="${n(x)}" cy="${n(y)}" r="${n(3.7 * Math.max(0, t * 1.5 - 0.5))}" fill="var(--paper)" stroke="none"/>`
  );
}

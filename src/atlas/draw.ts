import { toScreen, type Camera, type Size } from "./camera";
import type { CountryMap } from "./countries";
import { overlaps, pinBoxes, type Box, type PinGroup } from "./pins";
import { toMap, type Point } from "./projection";

// 검은 선으로 지도를 그린다. 모양과 굵기는 모두 초안에서 정한 것이다.

type Line = {
  points: Point[];
  path: Path2D;
  length: number;
  box: Box;
  /** 시작과 끝이 같은 선. 섬처럼 */
  loop: boolean;
  /** 가장자리에서 가늘어지는 자리가 선마다 조금씩 다르다. 0~1 */
  shift: number;
};

/** 그릴 수 있게 풀어 둔 지도. 나라마다 한 번만 푼다. */
export type OpenedMap = { names: CountryMap["names"]; lines: Record<string, Line[]> };

/** 0은 온 나라, 1은 도, 2는 동네까지. 배율에 따라 다른 선을 그린다. */
export type Level = 0 | 1 | 2;

export type Scene = {
  camera: Camera;
  home: Camera;
  size: Size;
  phone: boolean;
  /** 화면 1px에 그림 몇 px인지 */
  ratio: number;
  /** from의 선이 사라지고 to의 선이 나타나는 중. k가 1이면 to만 보인다. */
  mix: { from: Level; to: Level; k: number };
  /** 처음에 선이 자라난 만큼. 1이면 다 자랐다. */
  born: number;
  pins: PinGroup[];
};

const INK = "#000";
const PAPER = "#fff";
const SOFT = "#6b6b6b";
const FONT = '"Pretendard Variable", Pretendard, sans-serif';

/** 이름표의 글꼴. 폭을 잴 때도 쓴다. */
export const labelFont = (phone: boolean) => `600 ${phone ? 13 : 15}px ${FONT}`;

export const levelOf = (s: number, phone: boolean): Level => (s < 0.062 ? 0 : s < (phone ? 0.11 : 0.17) ? 1 : 2);

export function openMap({ names, lines }: CountryMap): OpenedMap {
  return { names, lines: Object.fromEntries(Object.entries(lines).map(([name, list]) => [name, list.map(openLine)])) };
}

function openLine(steps: number[]): Line {
  let [x, y] = [steps[0]!, steps[1]!];
  const points: Point[] = [[x, y]];
  let length = 0;
  for (let i = 2; i < steps.length; i += 2) {
    const [dx, dy] = [steps[i]!, steps[i + 1]!];
    points.push([(x += dx), (y += dy)]);
    length += Math.hypot(dx, dy);
  }
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const loop = points.length > 3 && points[0]![0] === x && points[0]![1] === y;
  const path = new Path2D();
  points.forEach((point, n) => {
    if (n === 0) path.moveTo(...point);
    else if (loop && n === points.length - 1) path.closePath();
    else path.lineTo(...point);
  });
  const seed = points[0]!;
  return {
    points,
    path,
    length,
    loop,
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    shift: Math.abs(Math.sin(seed[0] * 12.9898 + seed[1] * 78.233) * 43758.5453) % 1,
  };
}

/** 가장자리를 얼마나 풀어 줄지. 온 나라를 볼 때는 0이고, 다가가거나 옮겨 갈수록 1에 가까워진다. */
export const rimOf = (camera: Camera, home: Camera): number =>
  Math.max(0, Math.min(1, (camera.s / home.s - 1) / 0.35), Math.min(1, (Math.hypot(camera.x - home.x, camera.y - home.y) * camera.s) / 90));

/** 가운데에서 얼마나 먼지. 모서리가 둥근 네모를 따라 재고, 가장자리가 1이다. */
export const edgeOf = ({ w, h }: Size, [x, y]: Point): number => (Math.abs((x / w) * 2 - 1) ** 3 + Math.abs((y / h) * 2 - 1) ** 3) ** (1 / 3);

/** 선이 가늘어지기 시작해서 없어질 때까지의 거리 */
const FADE = 0.3;
const fraction = (value: number) => Math.max(0, Math.min(1, value));

export function drawMap(ctx: CanvasRenderingContext2D, map: OpenedMap, scene: Scene): void {
  const { camera, home, size, phone, ratio, mix, born, pins } = scene;
  const { s } = camera;
  const rim = born < 1 ? 0 : rimOf(camera, home);
  const px = (point: Point) => toScreen(camera, size, point);
  const far = (point: Point) => edgeOf(size, point);
  /** 화면의 px로 그린다. */
  const onScreen = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  /** 지도의 좌표로 그린다. */
  const onMap = () => ctx.setTransform(ratio * s, 0, 0, ratio * s, ratio * (size.w / 2 - camera.x * s), ratio * (size.h / 2 - camera.y * s));

  onScreen();
  ctx.clearRect(0, 0, size.w, size.h);
  ctx.lineJoin = "miter";
  ctx.miterLimit = 3;
  ctx.lineCap = born < 1 ? "butt" : "square";
  onMap();
  if (mix.k < 1) {
    ctx.globalAlpha = 1 - mix.k;
    drawLevel(mix.from);
    ctx.globalAlpha = mix.k;
  }
  drawLevel(mix.to);
  ctx.globalAlpha = 1;
  onScreen();
  if (born < 1) return;

  drawIslets();
  const taken = pinBoxes(pins, size, phone, (text) => {
    ctx.font = labelFont(phone);
    return ctx.measureText(text).width;
  });
  writeName("울릉도", ULLEUNG, 12.5, 500, 20 + (mix.to > 0 ? 260 * s : 0));
  writeName("독도", DOKDO, 12.5, 500, 18 + 12 * s);
  if (mix.to === 2 && s > 0.42) writeRiver();
  if (mix.to > 0) {
    // 가까이 갈수록 작은 곳의 이름까지 쓴다.
    const least = s < 0.1 ? 6 : s < 0.16 ? 8 : s < 0.3 ? 12 : s < 0.45 ? 14 : 99;
    for (const [name, x, y, rank] of map.names) if (rank <= least) writeName(name, [x, y], rank < 8 ? 15 : 13, rank < 50 ? 600 : 500);
  }

  /* ---------- 선 ---------- */

  /** 배율이 a에서 b로 가는 동안 0에서 1로 */
  function ramp(a: number, b: number): number {
    return fraction((s - a) / (b - a));
  }

  function drawLevel(level: Level) {
    const f = phone ? 0.62 : 0.86;
    /** 흰 테두리를 두른 굵은 선. 물길이 다른 선 위로 지나간다. */
    const band = (name: string, width: number, gap: number) => {
      stroke(name, width + 2 * gap, PAPER);
      stroke(name, width, INK);
    };
    if (level === 0) {
      stroke("prov0", 3.2 * f, INK);
      stroke("coast0", 8.5 * f, INK);
    } else if (level === 1) {
      stroke("prov0", 1.6 * f * (1 - ramp(0.1, 0.16)), INK);
      stroke("big1", (1.5 + 2.5 * ramp(0.062, 0.17)) * f, INK);
      band("river1", (4 + 5 * ramp(0.062, 0.17)) * f, 2.5);
      stroke("coast1", (4.6 + 2.9 * ramp(0.062, 0.16)) * f, INK);
    } else {
      stroke("mid2", (0.8 + 2.2 * ramp(0.17, 0.65)) * f, INK);
      stroke("big2", (3 + 5.5 * ramp(0.17, 0.65)) * f, INK);
      band("sub2", Math.max(2.5, 9 * s), 2 + 5 * s);
      band("main2", Math.max(6, 30 * s), 3 + 5 * s);
      band("han2", Math.max(9, 46 * s), 3 + 5 * s);
      stroke("coast2", 7.5 * f, INK);
    }
  }

  /** name의 선을 모두 화면의 width px로 긋는다. 화면 밖의 것은 건너뛴다. */
  function stroke(name: string, width: number, color: string) {
    if (width <= 0.05) return;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = width / s;
    const [dx, dy] = [(size.w / 2 + width) / s, (size.h / 2 + width) / s];
    const view: Box = [camera.x - dx, camera.y - dy, camera.x + dx, camera.y + dy];
    let tapered: Path2D | undefined;
    for (const line of map.lines[name] ?? []) {
      if (!overlaps(line.box, view)) continue;
      if (born < 1) {
        ctx.setLineDash([line.length * born, line.length * 2]);
        ctx.stroke(line.path);
        ctx.setLineDash([]);
      } else if (rim > 0 && nearEdge(line)) taper((tapered ??= new Path2D()), line, width);
      else ctx.stroke(line.path);
    }
    if (!tapered) return;
    onScreen();
    ctx.fill(tapered);
    onMap();
  }

  /** 이 거리(edgeOf)에서 선이 없어진다. */
  function endOf(line: Line): number {
    return 1.02 - 0.2 * line.shift + (1 - rim) * 0.9;
  }

  function nearEdge(line: Line): boolean {
    const [x0, y0, x1, y1] = line.box;
    const [[l, t], [r, b]] = [px([x0, y0]), px([x1, y1])];
    return Math.max(far([l, t]), far([r, t]), far([l, b]), far([r, b])) > endOf(line) - FADE;
  }

  /** 가장자리로 갈수록 가늘어지는 선. 폭이 바뀌는 선은 그을 수 없어서, 짧은 사다리꼴을 이어 붙인 모양으로 만든다. */
  function taper(out: Path2D, line: Line, width: number) {
    const end = endOf(line);
    const half = width / 2;
    const thick = (p: Point) => half * fraction((end - far(p)) / FADE);
    const points = line.points.map(px);
    const last = points.length - 1;
    const ways = points.slice(1).map((b, n) => {
      const a = points[n]!;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { x: (b[0] - a[0]) / length, y: (b[1] - a[1]) / length, length };
    });

    for (let i = 1; i <= last; i++) {
      let [a, b] = [points[i - 1]!, points[i]!];
      if (!overlaps([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], [-half, -half, size.w + half, size.h + half])) continue;
      const way = ways[i - 1]!;
      // 열린 선의 양 끝은 네모나게 조금 더 나간다.
      if (!line.loop && i === 1) a = [a[0] - way.x * thick(a), a[1] - way.y * thick(a)];
      if (!line.loop && i === last) b = [b[0] + way.x * thick(b), b[1] + way.y * thick(b)];
      const pieces = Math.max(1, Math.ceil(way.length / 9));
      let [p, u] = [a, thick(a)];
      for (let k = 1; k <= pieces; k++) {
        const q: Point = [a[0] + ((b[0] - a[0]) * k) / pieces, a[1] + ((b[1] - a[1]) * k) / pieces];
        const v = thick(q);
        if (u + v > 0.02 * half) {
          out.moveTo(p[0] - way.y * u, p[1] + way.x * u);
          out.lineTo(q[0] - way.y * v, q[1] + way.x * v);
          out.lineTo(q[0] + way.y * v, q[1] - way.x * v);
          out.lineTo(p[0] + way.y * u, p[1] - way.x * u);
          out.closePath();
        }
        [p, u] = [q, v];
      }
      const next = i < last ? ways[i] : line.loop ? ways[0] : undefined;
      if (next) corner(out, points[i]!, way, next, thick(points[i]!));
    }
  }

  /** 두 사다리꼴 사이의 벌어진 틈을 메워 모서리를 각지게 한다. */
  function corner(out: Path2D, at: Point, way: { x: number; y: number }, next: { x: number; y: number }, thick: number) {
    const cross = way.x * next.y - way.y * next.x;
    const dot = way.x * next.x + way.y * next.y;
    if (thick < 0.2 || Math.abs(cross) < 0.01) return;
    const side = cross > 0 ? -thick : thick;
    const from: Point = [-way.y * side, way.x * side];
    const to: Point = [-next.y * side, next.x * side];
    const shape: Point[] = [at, [at[0] + from[0], at[1] + from[1]]];
    // 너무 뾰족하면 끝을 자른다.
    if (1 / Math.sqrt((1 + dot) / 2) <= 3) shape.push([at[0] + (from[0] + to[0]) / (1 + dot), at[1] + (from[1] + to[1]) / (1 + dot)]);
    shape.push([at[0] + to[0], at[1] + to[1]]);
    // 도는 쪽이 사다리꼴과 다르면 겹친 자리가 비어 보인다.
    const turn = shape.reduce((sum, a, n) => {
      const b = shape[(n + 1) % shape.length]!;
      return sum + a[0] * b[1] - b[0] * a[1];
    }, 0);
    if (turn > 0) shape.reverse();
    shape.forEach((point, n) => (n === 0 ? out.moveTo(...point) : out.lineTo(...point)));
    out.closePath();
  }

  /* ---------- 섬과 이름 ---------- */

  /** 울릉도와 독도는 온 나라를 볼 때도 보이게 가장 작은 크기를 둔다. */
  function drawIslets() {
    ctx.fillStyle = INK;
    const rock = (at: Point, r: number, dx = 0, dy = 0) => {
      const [x, y] = px(at);
      ctx.beginPath();
      for (const [a, b] of ROCK) ctx.lineTo(x + dx + a * r, y + dy + b * r);
      ctx.fill();
    };
    if (mix.to === 0) rock(ULLEUNG, 7.5);
    const r = Math.max(3.2, 9 * s);
    rock(DOKDO, r);
    rock(DOKDO, r * 0.75, r * 2.1, r * 0.8);
  }

  /** 흰 테두리를 두른 이름. 핀이나 다른 이름과 겹치거나 가장자리에 있으면 쓰지 않는다. */
  function writeName(name: string, at: Point, fontSize: number, weight: number, down = 0) {
    const [x, y] = px(at);
    if (x < -60 || y < -20 || x > size.w + 60 || y > size.h + 20) return;
    if (rim > 0 && far([x, y]) > 0.8 + (1 - rim)) return;
    ctx.font = `${weight} ${fontSize}px ${FONT}`;
    const half = ctx.measureText(name).width / 2 + 5;
    const box: Box = [x - half, y + down - fontSize * 0.7, x + half, y + down + fontSize * 0.7];
    if (taken.some((other) => overlaps(box, other))) return;
    taken.push(box);
    ctx.lineWidth = 6;
    ctx.lineJoin = "round";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = PAPER;
    ctx.strokeText(name, x, y + down);
    ctx.fillStyle = SOFT;
    ctx.fillText(name, x, y + down);
  }

  /** 한강 위에 흰 글자로 이름을 쓴다. 화면 가운데에서 가장 가까운 곧은 자리에 */
  function writeRiver() {
    let best: { away: number; at: Point; turn: number } | undefined;
    for (const { points } of map.lines["han2"] ?? [])
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [px(points[i - 1]!), px(points[i]!)].sort((p, q) => p[0] - q[0]) as [Point, Point];
        const at: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 95 || at[0] < 60 || at[0] > size.w - 60 || at[1] < 90 || at[1] > size.h - 50) continue;
        if (pins.some(({ p }) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 80)) continue;
        const away = Math.hypot(at[0] - size.w / 2, at[1] - size.h / 2);
        if (!best || away < best.away) best = { away, at, turn: Math.atan2(b[1] - a[1], b[0] - a[0]) };
      }
    if (!best) return;
    ctx.save();
    ctx.translate(...best.at);
    ctx.rotate(best.turn);
    ctx.font = `600 ${Math.round(Math.min(26, 24 * s + 2))}px ${FONT}`;
    ctx.fillStyle = PAPER;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("한  강", 0, 1);
    ctx.restore();
  }
}

const ULLEUNG = toMap({ lat: 37.5, lng: 130.866 });
const DOKDO = toMap({ lat: 37.2415, lng: 131.866 });
/** 각진 바위 하나의 모양 */
const ROCK: Point[] = [[-1, -0.4], [-0.4, -1], [0.5, -1], [1, -0.3], [0.6, 1], [-0.5, 1]];

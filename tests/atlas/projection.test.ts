import { expect, test } from "vitest";
import { toLngLat, toMap } from "../../src/atlas/projection";

test("좌표를 옮겼다가 되돌리면 1m 안", () => {
  for (const at of [{ lat: 37.5444, lng: 127.0374 }, { lat: 33.11, lng: 126.27 }, { lat: 37.24, lng: 131.87 }]) {
    const back = toLngLat(toMap(at));
    expect(Math.abs(back.lat - at.lat) * 111_000).toBeLessThan(1);
    expect(Math.abs(back.lng - at.lng) * 111_000).toBeLessThan(1);
  }
});

test("동쪽은 오른쪽, 북쪽은 위. 1도는 가로 3600칸", () => {
  const [x, y] = toMap({ lat: 37, lng: 127 });
  expect(toMap({ lat: 37, lng: 128 })[0] - x).toBeCloseTo(3600);
  expect(toMap({ lat: 38, lng: 127 })[1]).toBeLessThan(y);
});

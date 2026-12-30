import { readFileSync, readdirSync, writeFileSync } from "node:fs"; import { createRequire } from "node:module";
const req = createRequire(import.meta.url), sharp = req("sharp"); const { VectorTile } = await import("@mapbox/vector-tile"); const pbfm = await import("pbf"); const Pbf = pbfm.default ?? pbfm.Pbf ?? pbfm.PbfReader;
const D = process.argv[2], merc = (lat) => Math.asinh(Math.tan((lat * Math.PI) / 180)) * 180 / Math.PI;
// ── 공통: 이어진 선 찾기, 단순화, 45도로 꺾기
const key = (p) => p[0] + "," + p[1];
function chains(edges) { // edges: Map key "a|b" -> {a,b,...}
  const adj = new Map(); const add = (k, e) => (adj.get(k) ?? adj.set(k, []).get(k)).push(e);
  for (const e of edges) { add(key(e.a), e); add(key(e.b), e); }
  const cls = (k) => { const l = adj.get(k); return l.length === 2 && l[0].c === l[1].c; }; const used = new Set(), out = [];
  const walk = (start, e) => { const pts = [start]; let cur = start, ed = e; for (;;) { used.add(ed); cur = key(ed.a) === key(cur) ? ed.b : ed.a; pts.push(cur); if (!cls(key(cur))) break; const nx = adj.get(key(cur)).find((x) => !used.has(x)); if (!nx) break; ed = nx; } out.push({ c: e.c, pts }); };
  for (const [k, l] of adj) if (!cls(k)) for (const e of l) if (!used.has(e)) walk(key(e.a) === k ? e.a : e.b, e);
  for (const e of edges) if (!used.has(e)) walk(e.a, e); return out;
}
const dseg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
function dpIdx(p, tol) { const keep = new Set([0, p.length - 1]); const closed = key(p[0]) === key(p.at(-1)); const st = []; if (closed) { let m = 0, i0 = 0; p.forEach((q, i) => { const d = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (d > m) { m = d; i0 = i; } }); keep.add(i0); st.push([0, i0], [i0, p.length - 1]); } else st.push([0, p.length - 1]);
  while (st.length) { const [a, b] = st.pop(); let m = tol, k = -1; for (let i = a + 1; i < b; i++) { const d = dseg(p[i], p[a], p[b]); if (d > m) { m = d; k = i; } } if (k > 0) { keep.add(k); st.push([a, k], [k, b]); } } return [...keep].sort((a, b) => a - b); }
function octo(p, tol, g) { const idx = dpIdx(p, tol), sn = (q) => [Math.round(q[0] / g) * g, Math.round(q[1] / g) * g], out = [sn(p[idx[0]])];
  for (let i = 1; i < idx.length; i++) { const a = out.at(-1), b = sn(p[idx[i]]), dx = b[0] - a[0], dy = b[1] - a[1], m = Math.min(Math.abs(dx), Math.abs(dy)); if (!dx && !dy) continue;
    if (m && Math.abs(dx) !== Math.abs(dy)) { const mid = p.slice(idx[i - 1], idx[i] + 1), sx = Math.sign(dx) * m, sy = Math.sign(dy) * m, e1 = [a[0] + sx, a[1] + sy], e2 = [b[0] - sx, b[1] - sy], near = (e) => Math.min(...mid.map((q) => Math.hypot(q[0] - e[0], q[1] - e[1]))); out.push(near(e1) <= near(e2) ? e1 : e2); } out.push(b); }
  return clean(out); }
function clean(p) { let q = p.filter((x, i) => !i || key(x) !== key(p[i - 1])); for (let ch = true; ch; ) { ch = false; for (let i = 1; i < q.length - 1; i++) { const [a, b, c] = [q[i - 1], q[i], q[i + 1]]; if (key(a) === key(c)) { q.splice(i, 2); ch = true; break; } if ((b[0] - a[0]) * (c[1] - b[1]) === (b[1] - a[1]) * (c[0] - b[0])) { q.splice(i, 1); ch = true; break; } } } return q; }
const soft = (p, tol) => dpIdx(p, tol).map((i) => p[i].map((v) => Math.round(v * 10) / 10));
const area = (p) => Math.abs(p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0) / 2);
const d = (p) => "M" + p.map((q) => q.map((v) => +v.toFixed(1)).join(" ")).join("L") + (p.length > 3 && key(p[0]) === key(p.at(-1)) ? "Z" : "");
// ── 전국
const K = 180, X0 = 125.0, Y0 = merc(38.75), P = ([lon, lat]) => [(lon - X0) * K, (Y0 - merc(lat)) * K];
const G = { 서울: "경기", 인천: "경기", 경기: "경기", 강원: "강원", 대전: "충남", 세종: "충남", 충청남: "충남", 충청북: "충북", 광주: "전남", 전라남: "전남", 전라북: "전북", 전북: "전북", 대구: "경북", 경상북: "경북", 부산: "경남", 울산: "경남", 경상남: "경남", 제주: "제주" };
const E = new Map(), names = []; { const j = JSON.parse(readFileSync(D + "/ne1.geojson", "utf8")); for (const f of j.features) { const a3 = f.properties.adm0_a3; if (a3 !== "KOR" && a3 !== "PRK") continue; const n = f.properties.name_ko ?? f.properties.name; const g = a3 === "PRK" ? "북" : G[Object.keys(G).find((k) => n.startsWith(k))] ?? n; names.push(n + ">" + g);
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates; for (const poly of polys) for (const ring of poly) for (let i = 1; i < ring.length; i++) { const r = (c) => P(c).map((v) => Math.round(v * 100) / 100), a = r(ring[i - 1]), b = r(ring[i]); if (key(a) === key(b)) continue; const k = [key(a), key(b)].sort().join("|"), e = E.get(k) ?? E.set(k, { a, b, g: [] }).get(k); e.g.push(g); } } }
const edges = []; for (const e of E.values()) { const s = new Set(e.g); if (s.size === 1 && (s.has("북") || e.g.length > 1)) continue; e.c = s.size === 1 ? "coast" : s.has("북") ? "north" : "prov"; edges.push(e); }

// 바다 쪽: 땅을 칠해 놓고 좁은 만은 메우고 가는 돌출부는 깎은 뒤 테두리를 다시 딴다
const PX = 2, MW = 520, MH = 640, land = new Uint8Array(MW * MH); { const segs = [...E.values()].filter((e) => { const s = new Set(e.g); return !(s.size === 1 && (s.has("북") || e.g.length > 1)) && e.c !== "prov"; });
  for (let y = 0; y < MH; y++) { const Y = y * PX + 0.013, xs = []; for (const { a, b } of segs) if (a[1] > Y !== b[1] > Y) xs.push(a[0] + ((Y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); xs.sort((p, q) => p - q); for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.ceil(xs[i] / PX)); x <= Math.min(MW - 1, xs[i + 1] / PX); x++) land[y * MW + x] = 1; } }
const grow = (m, r, v) => { const o = m.slice(), off = []; for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) off.push([x, y]); for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (m[y * MW + x] === v) for (const [dx, dy] of off) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < MW && Y < MH) o[Y * MW + X] = v; } return o; };
let m = grow(land, 7, 1); m = grow(m, 7, 0); m = grow(m, 5, 0); m = grow(m, 5, 1);
const be = []; const at = (x, y) => (x < 0 || y < 0 || x >= MW || y >= MH ? 0 : m[y * MW + x]); for (let y = 0; y <= MH; y++) for (let x = 0; x <= MW; x++) { if (at(x, y) !== at(x - 1, y)) be.push({ a: [x * PX, y * PX], b: [x * PX, (y + 1) * PX], c: "c" }); if (at(x, y) !== at(x, y - 1)) be.push({ a: [x * PX, y * PX], b: [(x + 1) * PX, y * PX], c: "c" }); }
const loops = chains(be).map((x) => x.pts).filter((p) => area(p) > 1500).sort((a, b) => area(b) - area(a)); console.log("땅 덩어리", loops.map((p) => Math.round(area(p))).join(" "));
const kr = { hard: { coast: loops.map((p) => d(octo(p, 13, 18))), prov: [] }, soft: { coast: loops.map((p) => d(soft(p, 11))), prov: [] } };
const nearest = (q) => { let b = null, bd = 1e9; for (const p of loops[0]) { const v = Math.hypot(p[0] - q[0], p[1] - q[1]); if (v < bd) { bd = v; b = p; } } return b; };
const pe = edges.filter((e) => e.c === "prov"), cnt = new Map(); for (const e of pe) for (const q of [e.a, e.b]) cnt.set(key(q), (cnt.get(key(q)) ?? 0) + 1);
const sea = new Set(edges.filter((e) => e.c !== "prov").flatMap((e) => [key(e.a), key(e.b)]));
for (const { pts } of chains(pe)) { const p = [...pts]; const out = (q) => { const n = nearest(q), l = Math.hypot(n[0] - q[0], n[1] - q[1]); return l < 75 ? n : null; }; if (sea.has(key(p[0])) && out(p[0])) p.unshift(out(p[0])); if (sea.has(key(p.at(-1))) && out(p.at(-1))) p.push(out(p.at(-1))); let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (L < 30) continue; { const h = octo(p, 15, 18), co = kr.hard.coast[0].slice(1, -1).split("L").map((s) => s.split(" ").map(Number)); for (const e of [0, 1]) { const o = e ? pts.at(-1) : pts[0]; if (!sea.has(key(o))) continue; const q = e ? h.at(-1) : h[0]; let b = null, bd = 90; co.forEach((u, i) => { const v = co[(i + 1) % co.length], L = Math.hypot(v[0] - u[0], v[1] - u[1]); for (let s = 0; s <= L; s += 3) { const w = [u[0] + ((v[0] - u[0]) * s) / L, u[1] + ((v[1] - u[1]) * s) / L], z = Math.hypot(w[0] - q[0], w[1] - q[1]); if (z < bd) { bd = z; b = w; } } }); if (b && bd > 1) e ? h.push(b) : h.unshift(b); } kr.hard.prov.push(d(h)); } kr.soft.prov.push(d(soft(p, 13))); }
// 울릉도와 독도는 따로 작게 (제 위치)
const U = P([130.86, 37.5]), DD = P([131.87, 37.24]); kr.isles = { u: U.map(Math.round), d: DD.map(Math.round) }; console.log("울릉도", U, "독도", DD);
// ── 서울
const z = 11, n2 = 2 ** z, S = 0.62, wx = (lon) => ((lon + 180) / 360) * n2 * 512, wy = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n2 * 512, ox = wx(126.76), oy = wy(37.695); const Q = (lon, lat) => [(wx(lon) - ox) * S * 2, (wy(lat) - oy) * S * 2];
const roads = [], rivers = {}, kinds = {}; for (const f of readdirSync(D + "/t")) { const [, tx, ty] = f.slice(0, -4).split("-").map(Number); const t = new VectorTile(new Pbf(readFileSync(D + "/t/" + f))); 
  for (const [ln, want] of [["transportation", null], ["waterway", null]]) { const L = t.layers[ln]; if (!L) continue; for (let i = 0; i < L.length; i++) { const ft = L.feature(i), c = ft.properties.class; kinds[ln + ":" + c + (ln === "waterway" ? ":" + (ft.properties["name:ko"] ?? ft.properties.name) : "")] = 1; if (ln === "transportation" && !["motorway", "trunk", "primary"].includes(c)) continue; if (ft.properties.ramp) continue;
    for (const line of ft.loadGeometry()) { const pts = line.map((p) => [((tx + p.x / L.extent) * 512 - ox) * S * 2, ((ty + p.y / L.extent) * 512 - oy) * S * 2]); if (ln === "waterway") (rivers[ft.properties["name:ko"] ?? ft.properties.name] ??= []).push(pts); else roads.push({ c, pts }); } } } }
console.log(Object.keys(kinds).join(" ").slice(0, 900));
const W = 1000, H = Math.round(Q(0, 37.425)[1]); console.log("서울 크기", Q(127.2, 37.425).map(Math.round));
writeFileSync(D + "/raw.json", JSON.stringify({ roads, rivers }));
// 잔 격자로 상하행을 하나로 합친다
const fine = 16, R = new Map(); const rank = { motorway: 3, trunk: 2, primary: 1 };
for (const { c, pts } of roads) { let prev = null; for (let i = 1; i < pts.length; i++) { const [a, b] = [pts[i - 1], pts[i]], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)); for (let s = 0; s <= n; s++) { const q = [Math.round((a[0] + ((b[0] - a[0]) * s) / n) / fine) * fine, Math.round((a[1] + ((b[1] - a[1]) * s) / n) / fine) * fine]; if (prev && key(q) !== key(prev)) { const k = [key(prev), key(q)].sort().join("|"); const e = R.get(k); if (!e) R.set(k, { a: prev, b: q, r: rank[c] }); else e.r = Math.max(e.r, rank[c]); } prev = q; } } }

const g = 26, seoul = { hard: { big: [], mid: [] }, soft: { big: [], mid: [] } }; const all = [...R.values()].map((e) => ({ ...e, c: e.r >= 2 ? "big" : "mid" }));
const len = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
// 짧게 튀어나온 가지는 버린다
const prune = (ed, min) => { for (let n = 0; n < 3; n++) { const deg = new Map(); for (const e of ed) for (const q of [e.a, e.b]) deg.set(key(q), (deg.get(key(q)) ?? 0) + 1); const inside = (q) => q[0] > 20 && q[1] > 20 && q[0] < 1570 && q[1] < 1210; const bad = new Set(); for (const c of chains(ed)) { const s = c.pts[0], z2 = c.pts.at(-1); if (((deg.get(key(s)) === 1 && inside(s)) || (deg.get(key(z2)) === 1 && inside(z2))) && len(c.pts) < min) for (let i = 1; i < c.pts.length; i++) bad.add([key(c.pts[i - 1]), key(c.pts[i])].sort().join("|")); } if (!bad.size) break; ed = ed.filter((e) => !bad.has([key(e.a), key(e.b)].sort().join("|"))); } return ed; };
const bigE = prune(all.filter((e) => e.c === "big"), 130), midE = prune([...all.filter((e) => e.c === "mid"), ...bigE.map((e) => ({ ...e, big: 1 }))].map((e) => ({ ...e, c: "x" })), 150).filter((e) => !e.big);

// 갈림길에서 가장 곧게 이어지는 두 줄기를 붙여 긴 한 줄로 만든다
function strokes(ed) { const cs = chains(ed).map((c) => c.pts), ends = new Map(); cs.forEach((p, i) => { for (const e of [0, 1]) { const q = e ? p.at(-1) : p[0], w = e ? p.at(-1 - Math.min(4, p.length - 1)) : p[Math.min(4, p.length - 1)], l = Math.hypot(w[0] - q[0], w[1] - q[1]) || 1; const k = key(q); (ends.get(k) ?? ends.set(k, []).get(k)).push({ i, e, v: [(w[0] - q[0]) / l, (w[1] - q[1]) / l] }); } });
  const link = new Map(); for (const l of ends.values()) { const pairs = []; for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) if (l[x].i !== l[y].i) pairs.push([l[x].v[0] * l[y].v[0] + l[x].v[1] * l[y].v[1], l[x], l[y]]); pairs.sort((p, q) => p[0] - q[0]); const u = new Set(); for (const [c, x, y] of pairs) if (c < -0.6 && !u.has(x) && !u.has(y)) { u.add(x); u.add(y); link.set(x.i + ":" + x.e, y); link.set(y.i + ":" + y.e, x); } }
  const used = new Set(), out = []; const run = (i, e) => { let pts = e ? [...cs[i]].reverse() : [...cs[i]]; used.add(i); let ce = e ? 0 : 1, ci = i; for (;;) { const n = link.get(ci + ":" + ce); if (!n || used.has(n.i)) break; used.add(n.i); const p = n.e ? [...cs[n.i]].reverse() : cs[n.i]; pts.push(...p.slice(1)); ci = n.i; ce = n.e ? 0 : 1; } out.push(pts); };
  cs.forEach((_, i) => { for (const e of [0, 1]) if (!used.has(i) && !link.has(i + ":" + e)) run(i, e); }); cs.forEach((_, i) => { if (!used.has(i)) run(i, 0); }); return out; }
for (const mode of ["hard", "soft"]) { const seen = new Set(), nodes = [];
  for (const [c, ed, tol, min] of [["big", bigE, 24, 110], ["mid", midE, 24, 110]]) for (const pts of strokes(ed).filter((p) => len(p) >= min).sort((p, q) => len(q) - len(p))) {
    const p = pts.map((q) => [...q]); for (const e of [0, p.length - 1]) { const n = nodes.reduce((b, q) => { const v = Math.hypot(q[0] - p[e][0], q[1] - p[e][1]); return v < b[1] ? [q, v] : b; }, [null, 46]); if (n[0]) { if (e) p.push(n[0]); else p.unshift(n[0]); } }
    const h = mode === "hard" ? octo(p, tol, g) : soft(p, tol); if (h.length < 2) continue;
    for (let i = 1; i < h.length; i++) { const L = Math.hypot(h[i][0] - h[i - 1][0], h[i][1] - h[i - 1][1]), st = mode === "hard" ? g * Math.max(1, Math.min(9, 1)) : 6; const n = mode === "hard" ? Math.max(Math.abs(h[i][0] - h[i - 1][0]), Math.abs(h[i][1] - h[i - 1][1])) / g : Math.ceil(L / st); for (let s = 0; s <= n; s++) nodes.push([h[i - 1][0] + ((h[i][0] - h[i - 1][0]) * s) / n, h[i - 1][1] + ((h[i][1] - h[i - 1][1]) * s) / n].map((v) => Math.round(v * 10) / 10)); }
    if (mode === "soft") { seoul.soft[c].push(d(h)); continue; }
    let run = []; const flush = () => { if (run.length > 1) seoul.hard[c].push(d(clean(run))); run = []; };
    for (let i = 1; i < h.length; i++) { const [a, b] = [h[i - 1], h[i]], n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / g; for (let s = 0; s < n; s++) { const q = (w) => [Math.round((a[0] + ((b[0] - a[0]) * w) / n) / g) * g, Math.round((a[1] + ((b[1] - a[1]) * w) / n) / g) * g], u = q(s), v = q(s + 1), k = [key(u), key(v)].sort().join("|"); if (seen.has(k)) flush(); else { seen.add(k); if (!run.length) run = [u]; run.push(v); } } } flush(); } }
console.log("길", seoul.hard.big.length, seoul.hard.mid.length, seoul.soft.big.length, seoul.soft.mid.length);
const riv = (name) => { const segs = rivers[name] ?? []; const ed = new Map(); for (const p of segs) for (let i = 1; i < p.length; i++) { const r = (q) => q.map((v) => Math.round(v / 2) * 2), a = r(p[i - 1]), b = r(p[i]); if (key(a) !== key(b)) ed.set([key(a), key(b)].sort().join("|"), { a, b, c: name }); } return chains([...ed.values()]).filter((x) => x.pts.length > 2); };
const water = { hard: {}, soft: {} }; for (const nm of ["한강", "안양천", "중랑천", "탄천"]) { const c = riv(nm).sort((a, b) => b.pts.length - a.pts.length); water.hard[nm] = c.map((x) => d(octo(x.pts, 20, g))); water.soft[nm] = c.map((x) => d(soft(x.pts, 16))); }
writeFileSync(D + "/map.json", JSON.stringify({ kr, seoul, water, W, H }));
const svg = (w, h, s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#fff"/><g fill="none" stroke="#000" stroke-linejoin="miter" stroke-linecap="square">${s}</g></svg>`;
const ps = (l, w, x = "") => l.map((q) => `<path d="${q}" stroke-width="${w}" ${x}/>`).join("");
const pics = [svg(860, 1250, ps(kr.hard.prov, 6) + ps(kr.hard.coast, 15)), svg(860, 1250, ps(kr.soft.prov, 6) + ps(kr.soft.coast, 15)), ...["hard", "soft"].map((m) => svg(1589, 1230, ps([...seoul[m].mid], 5) + ps([...seoul[m].big], 13) + Object.entries(water[m]).map(([k, l]) => ps(l, k === "한강" ? 60 : 16, 'stroke="#fff"') + ps(l, k === "한강" ? 46 : 7)).join("")))];
const bufs = await Promise.all(pics.map((s) => sharp(Buffer.from(s)).resize({ height: 900, fit: "contain" }).png().toBuffer())); let x = 0; const comp = []; for (const b of bufs) { const m = await sharp(b).metadata(); comp.push({ input: b, left: x, top: 0 }); x += m.width + 12; }
await sharp({ create: { width: x, height: 900, channels: 3, background: "#888" } }).composite(comp).jpeg({ quality: 86 }).toFile(D + "/try.jpg"); console.log(x);

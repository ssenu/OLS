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

const len = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
function strokes(ed) { const cs = chains(ed).map((c) => c.pts), ends = new Map(); cs.forEach((p, i) => { for (const e of [0, 1]) { const q = e ? p.at(-1) : p[0], w = e ? p.at(-1 - Math.min(4, p.length - 1)) : p[Math.min(4, p.length - 1)], l = Math.hypot(w[0] - q[0], w[1] - q[1]) || 1; const k = key(q); (ends.get(k) ?? ends.set(k, []).get(k)).push({ i, e, v: [(w[0] - q[0]) / l, (w[1] - q[1]) / l] }); } });
  const link = new Map(); for (const l of ends.values()) { const pairs = []; for (let x = 0; x < l.length; x++) for (let y = x + 1; y < l.length; y++) if (l[x].i !== l[y].i) pairs.push([l[x].v[0] * l[y].v[0] + l[x].v[1] * l[y].v[1], l[x], l[y]]); pairs.sort((p, q) => p[0] - q[0]); const u = new Set(); for (const [c, x, y] of pairs) if (c < -0.6 && !u.has(x) && !u.has(y)) { u.add(x); u.add(y); link.set(x.i + ":" + x.e, y); link.set(y.i + ":" + y.e, x); } }
  const used = new Set(), out = []; const run = (i, e) => { let pts = e ? [...cs[i]].reverse() : [...cs[i]]; used.add(i); let ce = e ? 0 : 1, ci = i; for (;;) { const n = link.get(ci + ":" + ce); if (!n || used.has(n.i)) break; used.add(n.i); const p = n.e ? [...cs[n.i]].reverse() : cs[n.i]; pts.push(...p.slice(1)); ci = n.i; ce = n.e ? 0 : 1; } out.push(pts); };
  cs.forEach((_, i) => { for (const e of [0, 1]) if (!used.has(i) && !link.has(i + ":" + e)) run(i, e); }); cs.forEach((_, i) => { if (!used.has(i)) run(i, 0); }); return out; }

export { key, chains, dpIdx, octo, clean, soft, area, len, strokes };

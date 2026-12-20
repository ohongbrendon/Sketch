// Elemen bangunan: dinding (garis ganda), deteksi ruang, kolom. Global: Arch (butuh Geom, Edit)
(function (root) {
  'use strict';
  const G = root.Geom, E = root.Edit;
  const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
  const cross = (u, v) => u.x * v.y - u.y * v.x;
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  // ---------- poligon ----------
  function area(pts) {
    let s = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p.x * q.y - q.x * p.y; }
    return s / 2;
  }
  function inside(pt, pts) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  // titik di dalam poligon untuk label (centroid bila di dalam, bila tidak: tengah potongan horizontal terlebar)
  function labelPoint(pts) {
    const A = area(pts);
    let cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], f = p.x * q.y - q.x * p.y;
      cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
    }
    const c = A ? { x: cx / (6 * A), y: cy / (6 * A) } : pts[0];
    if (inside(c, pts)) return c;
    const ys = pts.map((p) => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let best = null, bw = -1;
    for (let k = 1; k < 20; k++) {
      const y = y0 + (y1 - y0) * k / 20, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
      }
      xs.sort((u, v) => u - v);
      for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > bw) { bw = xs[i + 1] - xs[i]; best = { x: (xs[i] + xs[i + 1]) / 2, y }; }
    }
    return best || c;
  }

  // ---------- dinding ----------
  // wall = {type:'wall', pts:[..], closed, t}
  const offsetPts = (pts, closed, d) => E.offsetEnt({ type: 'pline', pts, closed }, Math.abs(d), sideFor(pts, d)).pts;
  function sideFor(pts, d) {
    // titik di sisi kiri (d>0) / kanan (d<0) segmen pertama
    const a = pts[0], b = pts[1], L = G.dist(a, b) || 1;
    const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const k = d > 0 ? 1 : -1;
    return { x: m.x + n.x * k, y: m.y + n.y * k };
  }
  const segsOf = (pts, closed) => {
    const out = [], n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) out.push([pts[i], pts[(i + 1) % n]]);
    return out;
  };

  /**
   * Garis muka semua dinding, dengan pertemuan T dirapikan.
   * walls: array dinding. Kembalikan [{a, b, wallId}] (koordinat mm).
   */
  function wallFaces(walls, tol = 1) {
    const F = [];            // muka: {a, b, cuts:[[t0,t1]], wallId}
    const info = walls.map((w) => {
      const h = w.t / 2;
      if (w.pts.length < 2) return null;
      const L = offsetPts(w.pts, w.closed, h), R = offsetPts(w.pts, w.closed, -h);
      const fl = segsOf(L, w.closed).map(([a, b]) => { const f = { a, b, cuts: [], wallId: w.id }; F.push(f); return f; });
      const fr = segsOf(R, w.closed).map(([a, b]) => { const f = { a, b, cuts: [], wallId: w.id }; F.push(f); return f; });
      return { w, h, fl, fr, axis: segsOf(w.pts, w.closed) };
    });

    const caps = [];
    info.forEach((I, wi) => {
      if (!I || I.w.closed) return;
      const n = I.w.pts.length;
      for (const end of [0, n - 1]) {
        const p = I.w.pts[end], prev = I.w.pts[end === 0 ? 1 : n - 2];
        const si = end === 0 ? 0 : I.fl.length - 1;
        const fL = I.fl[si], fR = I.fr[si];
        const key = end === 0 ? 'a' : 'b';
        // cari dinding lain yang sumbunya dilewati ujung ini (pertemuan T)
        let hit = null;
        info.forEach((J, wj) => {
          if (!J || wj === wi || hit) return;
          J.axis.forEach(([s0, s1], k) => {
            if (hit) return;
            if (G.segDist(p, s0, s1) > tol) return;
            if (G.dist(p, s0) <= tol || G.dist(p, s1) <= tol) {
              // ujung bertemu ujung/sudut dinding lain: rapikan bila itu sudut (bukan ujung terbuka)
              if (J.w.closed || (G.dist(p, J.w.pts[0]) > tol && G.dist(p, J.w.pts[J.w.pts.length - 1]) > tol)) hit = { J, k };
              return;
            }
            hit = { J, k };
          });
        });
        if (!hit) { caps.push({ a: fL[key], b: fR[key], wallId: I.w.id }); continue; }
        const { J, k } = hit;
        const [s0, s1] = J.axis[k];
        const sg = cross(sub(s1, s0), sub(prev, s0)) >= 0 ? 1 : -1;     // sisi datangnya dinding
        const face = sg > 0 ? J.fl[k] : J.fr[k];
        const dir = sub(face.b, face.a);
        const tOn = (q) => { const L2 = dir.x * dir.x + dir.y * dir.y; return ((q.x - face.a.x) * dir.x + (q.y - face.a.y) * dir.y) / L2; };
        const cutAt = [];
        for (const f of [fL, fR]) {
          const other = key === 'a' ? f.b : f.a;
          const ts = E.lineHits(other, f[key], { k: 's', a: face.a, b: face.b });
          if (!ts.length) { cutAt.length = 0; break; }
          const q = lerp(other, f[key], ts[0]);
          f[key] = q; cutAt.push(tOn(q));
        }
        if (cutAt.length === 2) face.cuts.push([Math.min(...cutAt), Math.max(...cutAt)]);
        else caps.push({ a: fL[key], b: fR[key], wallId: I.w.id });
      }
    });

    const out = [];
    for (const f of F) {
      let segs = [[0, 1]];
      for (const [c0, c1] of f.cuts) {
        segs = segs.flatMap(([u, v]) => {
          if (c1 <= u || c0 >= v) return [[u, v]];
          const r = [];
          if (c0 > u) r.push([u, c0]);
          if (c1 < v) r.push([c1, v]);
          return r;
        });
      }
      for (const [u, v] of segs) if (v - u > 1e-9) out.push({ a: lerp(f.a, f.b, u), b: lerp(f.a, f.b, v), wallId: f.wallId });
    }
    return out.concat(caps);
  }

  // sambungkan dinding baru ke dinding terbuka lain bila ujungnya bertemu → kembalikan {merged, removeId}
  function mergeWall(nw, walls, tol = 1) {
    let pts = nw.pts.slice(), removed = [];
    for (let pass = 0; pass < 2; pass++) {
      for (const w of walls) {
        if (w.closed || removed.includes(w.id) || w.t !== nw.t) continue;
        const a = w.pts[0], b = w.pts[w.pts.length - 1], s = pts[0], e = pts[pts.length - 1];
        let joined = null;
        if (G.dist(b, s) <= tol) joined = w.pts.concat(pts.slice(1));
        else if (G.dist(a, e) <= tol) joined = pts.concat(w.pts.slice(1));
        else if (G.dist(a, s) <= tol) joined = w.pts.slice().reverse().concat(pts.slice(1));
        else if (G.dist(b, e) <= tol) joined = pts.concat(w.pts.slice(0, -1).reverse());
        if (joined) { pts = joined; removed.push(w.id); }
      }
    }
    let closed = !!nw.closed;
    if (!closed && pts.length > 3 && G.dist(pts[0], pts[pts.length - 1]) <= tol) { pts = pts.slice(0, -1); closed = true; }
    return { wall: Object.assign({}, nw, { pts, closed }), removed };
  }

  // ---------- deteksi ruang ----------
  /**
   * segs: [[a,b],...] garis batas (sumbu dinding, garis). Kembalikan poligon terkecil yang memuat p, atau null.
   */
  function findRoom(p, segs, tol = 1) {
    // 1. pecah segmen di semua perpotongan
    const params = segs.map(() => [0, 1]);
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const [a, b] = segs[i], [c, d] = segs[j];
        const r = sub(b, a), s = sub(d, c), den = cross(r, s);
        if (Math.abs(den) < 1e-12) continue;
        const t = cross(sub(c, a), s) / den, u = cross(sub(c, a), r) / den;
        const et = tol / (G.dist(a, b) || 1), eu = tol / (G.dist(c, d) || 1);
        if (t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu) {
          params[i].push(Math.min(1, Math.max(0, t)));
          params[j].push(Math.min(1, Math.max(0, u)));
        }
      }
    }
    // 2. simpul (dibulatkan) & sisi
    const key = (q) => Math.round(q.x / tol) + ',' + Math.round(q.y / tol);
    const nodes = new Map();
    const node = (q) => { const k = key(q); if (!nodes.has(k)) nodes.set(k, { k, p: q, adj: new Set() }); return nodes.get(k); };
    segs.forEach(([a, b], i) => {
      const ts = [...new Set(params[i].map((t) => Math.round(t * 1e9) / 1e9))].sort((x, y) => x - y);
      for (let k = 0; k + 1 < ts.length; k++) {
        const u = node(lerp(a, b, ts[k])), v = node(lerp(a, b, ts[k + 1]));
        if (u !== v) { u.adj.add(v.k); v.adj.add(u.k); }
      }
    });
    // 3. buang ujung menggantung
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of nodes.values()) if (n.adj.size === 1) { for (const k of n.adj) nodes.get(k).adj.delete(n.k); n.adj.clear(); changed = true; }
    }
    // 4. telusuri muka (belok paling kanan)
    const ang = (u, v) => Math.atan2(v.p.y - u.p.y, v.p.x - u.p.x);
    const sorted = new Map();
    for (const n of nodes.values()) sorted.set(n.k, [...n.adj].sort((x, y) => ang(n, nodes.get(x)) - ang(n, nodes.get(y))));
    const used = new Set();
    let best = null;
    for (const n of nodes.values()) {
      for (const m of n.adj) {
        if (used.has(n.k + '>' + m)) continue;
        const poly = [];
        let u = n.k, v = m, guard = 0;
        while (!used.has(u + '>' + v) && guard++ < 10000) {
          used.add(u + '>' + v);
          poly.push(nodes.get(u).p);
          const list = sorted.get(v), i = list.indexOf(u);
          const w = list[(i - 1 + list.length) % list.length];   // tetangga searah jarum jam dari arah balik
          u = v; v = w;
        }
        const A = area(poly);
        if (A > 0 && inside(p, poly) && (!best || A < best.A)) best = { A, poly };
      }
    }
    return best ? best.poly : null;
  }

  // ---------- kolom ----------
  // col = {type:'col', c, bx, by, rot}
  function colCorners(e) {
    const hx = e.bx / 2, hy = e.by / 2, r = (e.rot || 0) * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
    return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([u, v]) => ({ x: e.c.x + u * cs - v * sn, y: e.c.y + u * sn + v * cs }));
  }
  // perpotongan garis-garis as (dua arah) → titik kolom
  function gridIntersections(lines, tol = 1) {
    const out = [];
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      for (const t of E.lineHits(lines[i].a, lines[i].b, { k: 's', a: lines[j].a, b: lines[j].b })) {
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        const q = lerp(lines[i].a, lines[i].b, t);
        if (!out.some((o) => G.dist(o, q) <= tol)) out.push(q);
      }
    }
    return out;
  }

  root.Arch = { area, inside, labelPoint, wallFaces, mergeWall, findRoom, colCorners, gridIntersections, segsOf, offsetPts };
})(typeof window !== 'undefined' ? window : globalThis);

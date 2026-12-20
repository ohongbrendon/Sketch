// Operasi edit CAD murni: rotate, mirror, offset, trim, extend. Global: Edit (butuh Geom)
(function (root) {
  'use strict';
  const G = root.Geom;
  const DEG = 180 / Math.PI;
  const EPS = 1e-7;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const norm360 = (a) => ((a % 360) + 360) % 360;
  const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
  const cross = (u, v) => u.x * v.y - u.y * v.x;

  // ---------- transformasi titik ----------
  function rotPt(p, c, deg) {
    const r = deg / DEG, cs = Math.cos(r), sn = Math.sin(r);
    const dx = p.x - c.x, dy = p.y - c.y;
    return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
  }
  function mirPt(p, a, b) {
    const d = sub(b, a), L2 = d.x * d.x + d.y * d.y;
    const t = ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / L2;
    const f = { x: a.x + d.x * t, y: a.y + d.y * t };
    return { x: 2 * f.x - p.x, y: 2 * f.y - p.y };
  }
  const textCenter = (e) => { const c = G.textCorners(e); return { x: (c[0].x + c[2].x) / 2, y: (c[0].y + c[2].y) / 2 }; };

  function mapPts(e, f) {
    const o = clone(e);
    if (o.a) o.a = f(o.a);
    if (o.b) o.b = f(o.b);
    if (o.c) o.c = f(o.c);
    if (o.pts) o.pts = o.pts.map(f);
    return o;
  }

  function rotateEnt(e, c, deg) {
    const f = (p) => rotPt(p, c, deg);
    const o = mapPts(e, f);
    if (o.type === 'arc') { o.a0 = norm360(o.a0 + deg); o.a1 = norm360(o.a1 + deg); }
    if (o.type === 'text') { o.p = f(o.p); o.rot = norm360((o.rot || 0) + deg); }
    if (o.type === 'col') o.rot = norm360((o.rot || 0) + deg);
    if (o.type === 'room' && o.lp) o.lp = f(o.lp);
    return o;
  }

  function mirrorEnt(e, a, b) {
    const f = (p) => mirPt(p, a, b);
    const o = mapPts(e, f);
    const th = Math.atan2(b.y - a.y, b.x - a.x) * DEG;
    if (o.type === 'arc') { const a0 = o.a0; o.a0 = norm360(2 * th - o.a1); o.a1 = norm360(2 * th - a0); }
    if (o.type === 'dim') o.off = -o.off;
    if (o.type === 'col') o.rot = norm360(2 * th - (o.rot || 0));
    if (o.type === 'room') { o.pts = o.pts.slice().reverse(); if (o.lp) o.lp = f(o.lp); }
    if (o.type === 'wall') o.pts = o.pts.slice().reverse();
    if (o.type === 'text') {
      // teks tidak dicerminkan (tetap terbaca), hanya posisinya
      const c0 = textCenter(e), c1 = f(c0);
      o.p = { x: e.p.x + c1.x - c0.x, y: e.p.y + c1.y - c0.y };
    }
    return o;
  }

  // ---------- offset ----------
  const leftN = (a, b) => { const L = G.dist(a, b) || 1; return { x: -(b.y - a.y) / L, y: (b.x - a.x) / L }; };
  function lineX(p, r, q, s) {           // perpotongan garis tak hingga p+t r dan q+u s
    const den = cross(r, s);
    if (Math.abs(den) < 1e-12) return null;
    const t = cross(sub(q, p), s) / den;
    return { x: p.x + r.x * t, y: p.y + r.y * t };
  }

  function offsetEnt(e, d, side) {
    if (!(d > 0)) return null;
    switch (e.type) {
      case 'line': {
        const n = leftN(e.a, e.b);
        const sg = cross(sub(e.b, e.a), sub(side, e.a)) >= 0 ? 1 : -1;
        const k = d * sg;
        return Object.assign(clone(e), { a: { x: e.a.x + n.x * k, y: e.a.y + n.y * k }, b: { x: e.b.x + n.x * k, y: e.b.y + n.y * k } });
      }
      case 'circle': case 'arc': {
        const r = G.dist(side, e.c) > e.r ? e.r + d : e.r - d;
        return r > EPS ? Object.assign(clone(e), { r }) : null;
      }
      case 'pline': {
        const P = e.pts, n = P.length;
        if (n < 2) return null;
        const segs = e.closed ? n : n - 1;
        // sisi ditentukan oleh segmen terdekat
        let best = 0, bd = Infinity;
        for (let i = 0; i < segs; i++) {
          const dd = G.segDist(side, P[i], P[(i + 1) % n]);
          if (dd < bd) { bd = dd; best = i; }
        }
        const sg = cross(sub(P[(best + 1) % n], P[best]), sub(side, P[best])) >= 0 ? 1 : -1;
        const off = [];
        for (let i = 0; i < segs; i++) {
          const a = P[i], b = P[(i + 1) % n], nn = leftN(a, b), k = d * sg;
          off.push({ a: { x: a.x + nn.x * k, y: a.y + nn.y * k }, b: { x: b.x + nn.x * k, y: b.y + nn.y * k } });
        }
        const out = [];
        for (let i = 0; i < n; i++) {
          if (!e.closed && i === 0) { out.push(off[0].a); continue; }
          if (!e.closed && i === n - 1) { out.push(off[segs - 1].b); continue; }
          const s1 = off[(i - 1 + segs) % segs], s2 = off[i % segs];
          const x = lineX(s1.a, sub(s1.b, s1.a), s2.a, sub(s2.b, s2.a));
          out.push(x || s2.a);
        }
        return Object.assign(clone(e), { pts: out });
      }
      default: return null;
    }
  }

  // ---------- perpotongan ----------
  function prims(e) {
    switch (e.type) {
      case 'line': return [{ k: 's', a: e.a, b: e.b }];
      case 'pline': {
        const n = e.pts.length, segs = e.closed ? n : n - 1, out = [];
        for (let i = 0; i < segs; i++) out.push({ k: 's', a: e.pts[i], b: e.pts[(i + 1) % n] });
        return out;
      }
      case 'circle': return [{ k: 'c', c: e.c, r: e.r }];
      case 'arc': return [{ k: 'c', c: e.c, r: e.r, a0: e.a0, a1: e.a1 }];
      case 'wall': return prims({ type: 'pline', pts: e.pts, closed: e.closed });
      case 'col': return prims({ type: 'pline', pts: G.colCorners(e), closed: true });
      default: return [];
    }
  }
  const inArc = (P, ang) => P.a0 == null || norm360(ang - P.a0) <= norm360(P.a1 - P.a0) + 1e-9;

  // parameter t (tak terbatas) pada garis a→b yang memotong primitif P (di dalam batas P)
  function lineHits(a, b, P) {
    const r = sub(b, a), out = [];
    if (P.k === 's') {
      const s = sub(P.b, P.a), den = cross(r, s);
      if (Math.abs(den) < 1e-12) return out;
      const t = cross(sub(P.a, a), s) / den, u = cross(sub(P.a, a), r) / den;
      if (u >= -EPS && u <= 1 + EPS) out.push(t);
    } else {
      const f = sub(a, P.c);
      const A = r.x * r.x + r.y * r.y, B = 2 * (f.x * r.x + f.y * r.y), C = f.x * f.x + f.y * f.y - P.r * P.r;
      const disc = B * B - 4 * A * C;
      if (disc < 0 || A === 0) return out;
      const sq = Math.sqrt(disc);
      for (const t of disc === 0 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) {
        const p = { x: a.x + r.x * t, y: a.y + r.y * t };
        if (inArc(P, G.angleOf(P.c, p))) out.push(t);
      }
    }
    return out;
  }

  // sudut (derajat) pada lingkaran (c,r) yang memotong primitif P
  function circHits(c, r, P) {
    const out = [];
    if (P.k === 's') {
      for (const t of lineHits(P.a, P.b, { k: 'c', c, r })) {
        if (t < -EPS || t > 1 + EPS) continue;
        out.push(G.angleOf(c, { x: P.a.x + (P.b.x - P.a.x) * t, y: P.a.y + (P.b.y - P.a.y) * t }));
      }
    } else {
      const d = G.dist(c, P.c);
      if (d < 1e-12 || d > r + P.r + EPS || d < Math.abs(r - P.r) - EPS) return out;
      const a = (r * r - P.r * P.r + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, r * r - a * a));
      const m = { x: c.x + (P.c.x - c.x) * a / d, y: c.y + (P.c.y - c.y) * a / d };
      const pts = [{ x: m.x + h * (P.c.y - c.y) / d, y: m.y - h * (P.c.x - c.x) / d },
                   { x: m.x - h * (P.c.y - c.y) / d, y: m.y + h * (P.c.x - c.x) / d }];
      for (const p of pts) if (inArc(P, G.angleOf(P.c, p))) out.push(G.angleOf(c, p));
    }
    return out;
  }

  const othersPrims = (others) => others.flatMap(prims);
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

  // ---------- trim ----------
  // kembalikan array entitas pengganti ([] = dihapus), atau null bila tidak bisa
  function trimAt(e, pick, others) {
    if (e.type === 'pline') {
      // pecah polyline jadi garis, lalu trim segmen yang diketuk
      const lines = prims(e).map((s) => ({ type: 'line', layer: e.layer, a: s.a, b: s.b }));
      let idx = 0, bd = Infinity;
      lines.forEach((l, i) => { const dd = G.segDist(pick, l.a, l.b); if (dd < bd) { bd = dd; idx = i; } });
      const sib = lines.filter((_, i) => i !== idx);
      const res = trimAt(lines[idx], pick, others.concat(sib));
      if (res == null) return null;
      return sib.slice(0, idx).concat(res, sib.slice(idx));
    }
    const P = othersPrims(others);
    if (e.type === 'line') {
      const L2 = Math.pow(G.dist(e.a, e.b), 2);
      const tp = ((pick.x - e.a.x) * (e.b.x - e.a.x) + (pick.y - e.a.y) * (e.b.y - e.a.y)) / L2;
      const ts = P.flatMap((p) => lineHits(e.a, e.b, p)).filter((t) => t > 1e-6 && t < 1 - 1e-6);
      const lo = Math.max(-Infinity, ...ts.filter((t) => t < tp));
      const hi = Math.min(Infinity, ...ts.filter((t) => t > tp));
      const out = [];
      if (lo > -Infinity) out.push(Object.assign(clone(e), { b: lerp(e.a, e.b, lo) }));
      if (hi < Infinity) out.push(Object.assign(clone(e), { a: lerp(e.a, e.b, hi) }));
      return out;
    }
    if (e.type === 'circle' || e.type === 'arc') {
      const angs = P.flatMap((p) => circHits(e.c, e.r, p));
      const ap = G.angleOf(e.c, pick);
      if (e.type === 'circle') {
        const uniq = [...new Set(angs.map((a) => Math.round(norm360(a) * 1e6) / 1e6))];
        if (uniq.length < 2) return [];
        const rel = uniq.map((a) => norm360(a - ap)).sort((x, y) => x - y);
        const hi = norm360(ap + rel[0]), lo = norm360(ap + rel[rel.length - 1]);
        const o = clone(e); o.type = 'arc'; o.a0 = hi; o.a1 = lo; delete o.text;
        return [o];
      }
      const span = norm360(e.a1 - e.a0), sp = norm360(ap - e.a0);
      const ps = angs.map((a) => norm360(a - e.a0)).filter((s) => s > 1e-6 && s < span - 1e-6);
      const lo = Math.max(-Infinity, ...ps.filter((s) => s < sp));
      const hi = Math.min(Infinity, ...ps.filter((s) => s > sp));
      const out = [];
      if (lo > -Infinity) out.push(Object.assign(clone(e), { a1: norm360(e.a0 + lo) }));
      if (hi < Infinity) out.push(Object.assign(clone(e), { a0: norm360(e.a0 + hi) }));
      return out;
    }
    return null;
  }

  // ---------- extend (garis) ----------
  function extendAt(e, pick, others) {
    if (e.type !== 'line') return null;
    const atA = G.dist(pick, e.a) < G.dist(pick, e.b);
    const from = atA ? e.b : e.a, to = atA ? e.a : e.b;
    const ts = othersPrims(others).flatMap((p) => lineHits(from, to, p)).filter((t) => t > 1 + 1e-6);
    if (!ts.length) return null;
    const np = lerp(from, to, Math.min(...ts));
    return Object.assign(clone(e), atA ? { a: np } : { b: np });
  }

  root.Edit = { rotPt, mirPt, rotateEnt, mirrorEnt, offsetEnt, trimAt, extendAt, prims, lineHits, circHits };
})(typeof window !== 'undefined' ? window : globalThis);

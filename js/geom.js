// Geometri murni. Satuan mm, sumbu Y ke atas. Global: Geom
(function (root) {
  'use strict';
  const DEG = 180 / Math.PI;

  const dist = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
  const norm360 = (a) => ((a % 360) + 360) % 360;
  const angleOf = (c, p) => norm360(Math.atan2(p.y - c.y, p.x - c.x) * DEG);

  // apakah sudut a berada pada busur CCW dari a0 ke a1
  function angleInArc(a, a0, a1) {
    const span = norm360(a1 - a0);
    return norm360(a - a0) <= span + 1e-9;
  }

  function constrainAngle(a, b, stepDeg) {
    const len = dist(a, b);
    const ang = Math.atan2(b.y - a.y, b.x - a.x) * DEG;
    const snapped = Math.round(ang / stepDeg) * stepDeg / DEG;
    return { x: a.x + len * Math.cos(snapped), y: a.y + len * Math.sin(snapped) };
  }

  // titik-titik snap yang dimiliki sebuah entitas
  function snapPoints(e) {
    switch (e.type) {
      case 'line':
        return [{ pt: e.a, kind: 'end' }, { pt: e.b, kind: 'end' },
                { pt: mid(e.a, e.b), kind: 'mid' }];
      case 'pline': {
        const out = e.pts.map((pt) => ({ pt, kind: 'end' }));
        const n = e.pts.length;
        const segs = e.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) out.push({ pt: mid(e.pts[i], e.pts[(i + 1) % n]), kind: 'mid' });
        return out;
      }
      case 'circle':
        return [{ pt: e.c, kind: 'center' },
                ...[0, 90, 180, 270].map((d) => ({ pt: polar(e.c, e.r, d), kind: 'end' }))];
      case 'wall': {
        const out = e.pts.map((pt) => ({ pt, kind: 'end' }));
        const n = e.pts.length, segs = e.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) out.push({ pt: mid(e.pts[i], e.pts[(i + 1) % n]), kind: 'mid' });
        return out;
      }
      case 'col':
        return [{ pt: e.c, kind: 'center' }, ...colCorners(e).map((pt) => ({ pt, kind: 'end' }))];
      case 'arc':
        return [{ pt: e.c, kind: 'center' },
                { pt: polar(e.c, e.r, e.a0), kind: 'end' },
                { pt: polar(e.c, e.r, e.a1), kind: 'end' },
                { pt: polar(e.c, e.r, e.a0 + norm360(e.a1 - e.a0) / 2), kind: 'mid' }];
      default: return [];
    }
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  function colCorners(e) {
    const hx = e.bx / 2, hy = e.by / 2, r = (e.rot || 0) / DEG, cs = Math.cos(r), sn = Math.sin(r);
    return [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([u, v]) => ({ x: e.c.x + u * cs - v * sn, y: e.c.y + u * sn + v * cs }));
  }
  function inPoly(pt, pts) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  function polySegDist(p, pts, closed) {
    let d = Infinity; const n = pts.length, m = closed ? n : n - 1;
    for (let i = 0; i < m; i++) d = Math.min(d, segDist(p, pts[i], pts[(i + 1) % n]));
    return d;
  }
  const polar = (c, r, deg) => ({ x: c.x + r * Math.cos(deg / DEG), y: c.y + r * Math.sin(deg / DEG) });

  const PRIORITY = { end: 0, mid: 1, center: 2, grid: 3 };

  function findSnap(p, ents, tolMm, gridMm, hiddenLayers) {
    let best = null, bestD = Infinity;
    for (const e of ents) {
      if (hiddenLayers && hiddenLayers.has(e.layer)) continue;
      for (const s of snapPoints(e)) {
        const d = dist(p, s.pt);
        if (d > tolMm) continue;
        if (!best || PRIORITY[s.kind] < PRIORITY[best.kind] ||
            (PRIORITY[s.kind] === PRIORITY[best.kind] && d < bestD)) {
          best = { pt: { x: s.pt.x, y: s.pt.y }, kind: s.kind }; bestD = d;
        }
      }
    }
    if (best) return best;
    if (gridMm) {
      const g = { x: Math.round(p.x / gridMm) * gridMm, y: Math.round(p.y / gridMm) * gridMm };
      if (dist(p, g) <= tolMm) return { pt: g, kind: 'grid' };
    }
    return null;
  }

  function fitCircle(pts) {
    // fitting aljabar (Kasa): x²+y²+Dx+Ey+F=0, dihitung relatif terhadap rata-rata agar stabil
    const n = pts.length;
    let mx = 0, my = 0;
    for (const p of pts) { mx += p.x; my += p.y; }
    mx /= n; my /= n;
    let Suu = 0, Svv = 0, Suv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
    for (const p of pts) {
      const u = p.x - mx, v = p.y - my;
      Suu += u * u; Svv += v * v; Suv += u * v;
      Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u;
    }
    const det = Suu * Svv - Suv * Suv;
    let c;
    if (Math.abs(det) < 1e-12) c = { x: mx, y: my };
    else {
      const b1 = (Suuu + Suvv) / 2, b2 = (Svvv + Svuu) / 2;
      c = { x: mx + (b1 * Svv - b2 * Suv) / det, y: my + (b2 * Suu - b1 * Suv) / det };
    }
    const ds = pts.map((p) => dist(c, p));
    const r = ds.reduce((s, d) => s + d, 0) / n;
    const err = ds.reduce((s, d) => s + Math.abs(d - r), 0) / n / (r || 1);
    return { c, r, err };
  }

  function recognizeCircle(pts) {
    if (pts.length < 8) return null;
    // buang titik penutup yang tumpang tindih agar centroid tidak bias
    const f = fitCircle(pts);
    if (f.r <= 0) return null;
    if (dist(pts[0], pts[pts.length - 1]) > 0.25 * f.r) return null;
    if (f.err > 0.12) return null;
    // cakupan sudut harus hampir penuh
    const bins = new Array(12).fill(false);
    for (const p of pts) bins[Math.floor(angleOf(f.c, p) / 30) % 12] = true;
    if (bins.filter(Boolean).length < 11) return null;
    return { c: f.c, r: f.r };
  }

  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Array(pts.length).fill(false);
    keep[0] = keep[pts.length - 1] = true;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop();
      let maxD = 0, idx = -1;
      for (let k = i + 1; k < j; k++) {
        const d = segDist(pts[k], pts[i], pts[j]);
        if (d > maxD) { maxD = d; idx = k; }
      }
      if (maxD > tol) { keep[idx] = true; stack.push([i, idx], [idx, j]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  // Coretan tangan bebas → garis lurus / polyline rapi menurut tingkat kelurusan pct (0–100).
  // opts: px = mm per piksel layar, polar = juga menempel ke kelipatan 15°, closePx = jarak tutup (piksel).
  // Hasil: { kind:'line', a, b } atau { kind:'pline', pts, closed } atau null.
  function straighten(pts, pct, opts) {
    if (!pts || pts.length < 2) return null;
    const p = Math.max(0, Math.min(100, pct || 0)) / 100, px = opts.px || 1;
    const tolDeg = p > 0 ? 3 + 12 * p : 0;
    const snapAng = (ang) => {
      if (!tolDeg) return null;
      const near = (step, tol) => { const s = Math.round(ang / step) * step; return Math.abs(ang - s) <= tol ? s : null; };
      const h = near(90, tolDeg);
      return h != null ? h : opts.polar ? near(15, Math.min(tolDeg, 7.5)) : null;
    };
    const aim = (a, b) => {   // b menempel ke sudut orto/polar terdekat bila dalam toleransi
      const ang = Math.atan2(b.y - a.y, b.x - a.x) * DEG, s = snapAng(ang);
      if (s == null) return { x: b.x, y: b.y };
      const m = ((s % 180) + 180) % 180;
      if (m === 0) return { x: b.x, y: a.y };
      if (m === 90) return { x: a.x, y: b.y };
      const L = dist(a, b);
      return { x: a.x + L * Math.cos(s / DEG), y: a.y + L * Math.sin(s / DEG) };
    };
    // haluskan goyangan (rata-rata bergerak) hanya untuk mengukur kelurusan; ujung tetap
    const r = Math.round(p * 6);
    let sm = pts;
    if (r > 0 && pts.length > 2) {
      sm = pts.map((q, i) => {
        if (i === 0 || i === pts.length - 1) return q;
        let sx = 0, sy = 0, n = 0;
        for (let k = Math.max(0, i - r); k <= Math.min(pts.length - 1, i + r); k++) { sx += pts[k].x; sy += pts[k].y; n++; }
        return { x: sx / n, y: sy / n };
      });
    }
    const first = pts[0], last = pts[pts.length - 1];
    let len = 0; for (let i = 1; i < sm.length; i++) len += dist(sm[i - 1], sm[i]);
    const span = dist(first, last);
    const simp = simplify(pts, (2 + 18 * p) * px);   // titik asli: sudut tetap tajam
    const closed = dist(first, last) < (opts.closePx || 14) * px && simp.length > 3;
    const lineAt = p > 0 ? 1 - 0.3 * p : Infinity;
    if (!closed && (simp.length === 2 || p >= 1 || (len > 0 && span / len >= lineAt))) {
      return { kind: 'line', a: { x: first.x, y: first.y }, b: aim(first, last) };
    }
    const q = (closed ? simp.slice(0, -1) : simp).map((v) => ({ x: v.x, y: v.y }));
    if (tolDeg) {
      for (let i = 0; i + 1 < q.length; i++) q[i + 1] = aim(q[i], q[i + 1]);
      if (closed && q.length > 2) {   // sisi penutup: geser titik terakhir saja
        const n = q.length - 1, ang = Math.atan2(q[0].y - q[n].y, q[0].x - q[n].x) * DEG, s = snapAng(ang);
        const m = s == null ? null : ((s % 180) + 180) % 180;
        if (m === 0) q[n].y = q[0].y; else if (m === 90) q[n].x = q[0].x;
      }
    }
    return { kind: 'pline', pts: q, closed };
  }

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) return dist(p, a);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  function arcFrom3(p1, p2, p3) {
    const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
    if (Math.abs(d) < 1e-9) return null;
    const s1 = p1.x * p1.x + p1.y * p1.y, s2 = p2.x * p2.x + p2.y * p2.y, s3 = p3.x * p3.x + p3.y * p3.y;
    const c = {
      x: (s1 * (p2.y - p3.y) + s2 * (p3.y - p1.y) + s3 * (p1.y - p2.y)) / d,
      y: (s1 * (p3.x - p2.x) + s2 * (p1.x - p3.x) + s3 * (p2.x - p1.x)) / d,
    };
    const r = dist(c, p1);
    const A1 = angleOf(c, p1), A2 = angleOf(c, p2), A3 = angleOf(c, p3);
    const ccw = angleInArc(A2, A1, A3);
    const round = (v) => Math.round(v * 1e9) / 1e9;
    return ccw ? { c, r, a0: round(A1), a1: round(A3) } : { c, r, a0: round(A3), a1: round(A1) };
  }

  function hitTest(p, e, tol) {
    switch (e.type) {
      case 'line': return segDist(p, e.a, e.b) <= tol;
      case 'pline': {
        const n = e.pts.length;
        const segs = e.closed ? n : n - 1;
        for (let i = 0; i < segs; i++) if (segDist(p, e.pts[i], e.pts[(i + 1) % n]) <= tol) return true;
        return n === 1 && dist(p, e.pts[0]) <= tol;
      }
      case 'circle': return Math.abs(dist(p, e.c) - e.r) <= tol;
      case 'arc':
        return Math.abs(dist(p, e.c) - e.r) <= tol && angleInArc(angleOf(e.c, p), e.a0, e.a1);
      case 'text': return hitText(p, e, tol);
      case 'wall': return polySegDist(p, e.pts, e.closed) <= e.t / 2 + tol;
      case 'col': { const c = colCorners(e); return inPoly(p, c) || polySegDist(p, c, true) <= tol; }
      case 'room': return polySegDist(p, e.pts, true) <= tol || (e.lp && dist(p, e.lp) <= Math.max(tol, (e.h || 250) * 1.5));
      case 'dim': {
        const parts = dimParts(e, 'mm');
        if (parts.lines.some(([a, b]) => segDist(p, a, b) <= tol)) return true;
        if (!parts.text) return false;
        const tx = parts.text, w = 0.6 * tx.h * dimLabel(e, 'mm').length;
        const r = tx.rot / DEG;
        const base = { x: tx.p.x - Math.cos(r) * w / 2, y: tx.p.y - Math.sin(r) * w / 2 };
        return hitText(p, { p: base, h: tx.h, rot: tx.rot, text: 'x'.repeat(dimLabel(e, 'mm').length) }, tol);
      }
      default: return false;
    }
  }

  function setLineLength(e, len) {
    const l = dist(e.a, e.b);
    if (l === 0) return clone(e);
    const k = len / l;
    const out = clone(e);
    out.b = { x: e.a.x + (e.b.x - e.a.x) * k, y: e.a.y + (e.b.y - e.a.y) * k };
    return out;
  }

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function moveEnt(e, dx, dy) {
    const o = clone(e);
    const mv = (p) => { p.x += dx; p.y += dy; };
    if (o.a) mv(o.a);
    if (o.b) mv(o.b);
    if (o.c) mv(o.c);
    if (o.p) mv(o.p);
    if (o.lp) mv(o.lp);
    if (o.pts) o.pts.forEach(mv);
    return o;
  }

  // ---------- dimensi aligned ----------
  // e = {type:'dim', a, b, off /*jarak tegak lurus bertanda*/, h /*tinggi teks*/, text /*'' = otomatis*/}
  function dimLabel(e, units) {
    if (e.text) return e.text;
    const L = dist(e.a, e.b);
    return units === 'm' ? (L / 1000).toFixed(2) : String(Math.round(L));
  }
  function dimParts(e, units) {
    const L = dist(e.a, e.b);
    if (L === 0) return { lines: [], text: null };
    const u = { x: (e.b.x - e.a.x) / L, y: (e.b.y - e.a.y) / L };
    const n = { x: -u.y, y: u.x };
    const sg = e.off >= 0 ? 1 : -1, h = e.h;
    const at = (p, k, j = 0) => ({ x: p.x + n.x * k + u.x * j, y: p.y + n.y * k + u.y * j });
    const gap = Math.min(0.4 * h, Math.abs(e.off));
    const ext = 0.6 * h * sg;
    const d1 = at(e.a, e.off), d2 = at(e.b, e.off);
    const t = 0.5 * h / Math.SQRT2;                 // tick 45° panjang ≈ h
    const tk = (p) => [{ x: p.x - (u.x + n.x) * t, y: p.y - (u.y + n.y) * t }, { x: p.x + (u.x + n.x) * t, y: p.y + (u.y + n.y) * t }];
    const lines = [
      [at(e.a, gap * sg), at(e.a, e.off + ext)],
      [at(e.b, gap * sg), at(e.b, e.off + ext)],
      [at(e.a, e.off, -0.5 * h), at(e.b, e.off, 0.5 * h)],
      tk(d1), tk(d2),
    ];
    // teks dibaca dari bawah / kanan
    let rot = norm360(Math.atan2(u.y, u.x) * DEG);
    let up = n;
    if (rot > 90 + 1e-9 && rot <= 270 + 1e-9) { rot = norm360(rot - 180); up = { x: -n.x, y: -n.y }; }
    rot = Math.round(rot * 1e9) / 1e9;
    const mid = { x: (d1.x + d2.x) / 2, y: (d1.y + d2.y) / 2 };
    const p = { x: mid.x + up.x * 0.35 * h, y: mid.y + up.y * 0.35 * h };
    return { lines, text: { p, rot, h, value: dimLabel(e, units) } };
  }

  // apakah goresan p→q menyentuh entitas (untuk penghapus)
  function segHitsEnt(p, q, e, tol, units) {
    const L = dist(p, q);
    const n = Math.min(400, Math.max(1, Math.ceil(L / (tol * 0.5))));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      if (hitTest({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }, e, tol, units)) return true;
    }
    return false;
  }

  // perkiraan lebar teks (huruf sans ~0.6 × tinggi)
  const textWidth = (e) => Math.max(1, e.text.length) * 0.6 * e.h;

  // kotak teks lokal [u0,u1]×[v0,v1] relatif titik sisip.
  // align '' = kiri-baseline (default DXF), 'mc' = tengah-tengah
  function textBox(e) {
    const w = textWidth(e);
    return e.align === 'mc' ? [-w / 2, w / 2, -0.5 * e.h, 0.5 * e.h] : [0, w, -0.25 * e.h, e.h];
  }

  // sudut-sudut kotak teks di koordinat dunia
  function textCorners(e) {
    const [u0, u1, v0, v1] = textBox(e), r = (e.rot || 0) / DEG, cs = Math.cos(r), sn = Math.sin(r);
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => ({ x: e.p.x + u * cs - v * sn, y: e.p.y + u * sn + v * cs }));
  }

  function hitText(p, e, tol) {
    const r = -(e.rot || 0) / DEG, dx = p.x - e.p.x, dy = p.y - e.p.y;
    const u = dx * Math.cos(r) - dy * Math.sin(r), v = dx * Math.sin(r) + dy * Math.cos(r);
    const [u0, u1, v0, v1] = textBox(e);
    return u >= u0 - tol && u <= u1 + tol && v >= v0 - tol && v <= v1 + tol;
  }

  function entLength(e) {
    switch (e.type) {
      case 'line': return dist(e.a, e.b);
      case 'pline': {
        let s = 0; const n = e.pts.length;
        for (let i = 0; i < n - 1; i++) s += dist(e.pts[i], e.pts[i + 1]);
        if (e.closed && n > 2) s += dist(e.pts[n - 1], e.pts[0]);
        return s;
      }
      case 'circle': return 2 * Math.PI * e.r;
      case 'arc': return e.r * norm360(e.a1 - e.a0) / DEG;
      case 'dim': return dist(e.a, e.b);
      case 'wall': {
        let s = 0; const n = e.pts.length;
        for (let i = 0; i < n - 1; i++) s += dist(e.pts[i], e.pts[i + 1]);
        if (e.closed && n > 2) s += dist(e.pts[n - 1], e.pts[0]);
        return s;
      }
      default: return 0;
    }
  }

  root.Geom = {
    dist, constrainAngle, findSnap, fitCircle, recognizeCircle, simplify, straighten, arcFrom3,
    hitTest, setLineLength, moveEnt, entLength, angleOf, polar, norm360, segDist, clone,
    textCorners, dimParts, dimLabel, segHitsEnt, colCorners, inPoly,
  };
})(typeof window !== 'undefined' ? window : globalThis);

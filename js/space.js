// Bidang kerja (lantai & tampak) dan transformasi 3D. Tanpa DOM. Bergantung pada Geom.
// Objek menyimpan geometri 2D lokal di bidangnya (e.wp = id bidang, '*' = global di semua denah).
//   lantai: {id, kind:'level', name, z}       lokal (x,y) → dunia (x, y, z)
//   tampak: {id, kind:'elev', name, a, b}      lokal (s,t) → dunia a + u·s + (0,0,t), u = arah a→b
(function (root) {
  'use strict';
  const G = root.Geom;
  const TOP_H = 3500;                       // tinggi default di lantai teratas (mm)
  const V = (x, y, z) => ({ x, y, z });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const unit = (a) => { const L = Math.hypot(a.x, a.y, a.z) || 1; return V(a.x / L, a.y / L, a.z / L); };

  const isLevel = (pl) => !!pl && pl.kind === 'level';
  const isElev = (pl) => !!pl && pl.kind === 'elev';
  const isAxis = (e) => e.type === 'line' && (e.gen === 'gridas' ? e.layer === 'AS'
    : /(^|[^A-Z])(AS|GRID)([^A-Z]|$)/i.test(e.layer || '') && !/BUBBLE/i.test(e.layer || ''));

  function newId(doc, kind) {
    const pre = kind === 'level' ? 'L' : 'E';
    let i = 0;
    while ((doc.planes || []).some((p) => p.id === pre + i)) i++;
    return pre + i;
  }

  // lengkapi dokumen lama: lantai BASE, wp di setiap objek
  function migrate(doc) {
    if (!Array.isArray(doc.planes) || !doc.planes.some(isLevel)) {
      doc.planes = (Array.isArray(doc.planes) ? doc.planes : []).concat([{ id: 'L0', kind: 'level', name: 'BASE', z: 0 }]);
    }
    const first = levels(doc)[0];
    if (!doc.planes.some((p) => p.id === doc.wp)) doc.wp = first.id;
    for (const e of doc.ents || []) {
      if (e.gen === 'gridas') e.wp = '*';
      else if (!e.wp || (e.wp !== '*' && !doc.planes.some((p) => p.id === e.wp))) e.wp = first.id;
    }
    return doc;
  }

  const plane = (doc, id) => (doc.planes || []).find((p) => p.id === id) || null;
  const levels = (doc) => (doc.planes || []).filter(isLevel).sort((a, b) => a.z - b.z);
  const elevs = (doc) => (doc.planes || []).filter(isElev);
  const levelAbove = (doc, lv) => levels(doc).find((l) => l.z > lv.z + 1e-9) || null;

  function basis(pl) {
    if (isElev(pl)) {
      const u = unit(V(pl.b.x - pl.a.x, pl.b.y - pl.a.y, 0)), v = V(0, 0, 1);
      return { o: V(pl.a.x, pl.a.y, 0), u, v, n: cross(u, v) };
    }
    return { o: V(0, 0, pl ? pl.z || 0 : 0), u: V(1, 0, 0), v: V(0, 1, 0), n: V(0, 0, 1) };
  }
  function toWorld(pl, p) {
    const B = basis(pl);
    return V(B.o.x + B.u.x * p.x + B.v.x * p.y, B.o.y + B.u.y * p.x + B.v.y * p.y, B.o.z + B.u.z * p.x + B.v.z * p.y);
  }
  function toLocal(pl, w) {
    const B = basis(pl), d = V(w.x - B.o.x, w.y - B.o.y, w.z - B.o.z);
    return { x: dot(d, B.u), y: dot(d, B.v) };
  }

  // elevasi dasar & tinggi dinding/kolom
  function baseZ(doc, e) { const pl = plane(doc, e.wp); return isLevel(pl) ? pl.z : 0; }
  function height(doc, e) {
    if (e.hgt > 0) return e.hgt;
    const pl = plane(doc, e.wp);
    if (!isLevel(pl)) return TOP_H;
    const up = levelAbove(doc, pl);
    return up ? up.z - pl.z : TOP_H;
  }

  // OCS DXF (arbitrary axis algorithm)
  function ocs(n) {
    const az = unit(n);
    const ax = unit(Math.abs(az.x) < 1 / 64 && Math.abs(az.y) < 1 / 64 ? cross(V(0, 1, 0), az) : cross(V(0, 0, 1), az));
    return { ax, ay: unit(cross(az, ax)), az };
  }
  function toOcs(n, w) { const O = ocs(n); return V(dot(w, O.ax), dot(w, O.ay), dot(w, O.az)); }

  // rentang Z gambar (untuk garis rujukan tampak)
  function zRange(doc) {
    const L = levels(doc);
    return { z0: L[0].z - 500, z1: L[L.length - 1].z + TOP_H + 500 };
  }

  // garis bantu bidang tampak (lokal): garis level & garis as yang memotong garis tampak
  function elevRefs(doc, pl) {
    const B = basis(pl), len = G.dist(pl.a, pl.b);
    const { z0, z1 } = zRange(doc);
    const out = [];
    let s0 = 0, s1 = len;
    for (const e of doc.ents) {
      if (!isAxis(e) || !(e.wp === '*' || isLevel(plane(doc, e.wp)))) continue;     // as denah saja
      const r = { x: e.b.x - e.a.x, y: e.b.y - e.a.y }, q = { x: B.u.x, y: B.u.y };
      const den = r.x * q.y - r.y * q.x;
      if (Math.abs(den) < 1e-9) continue;                               // sejajar
      const w = { x: pl.a.x - e.a.x, y: pl.a.y - e.a.y };
      const t = (w.x * q.y - w.y * q.x) / den;                          // posisi pada garis as
      if (t < -1e-9 || t > 1 + 1e-9) continue;
      const s = (w.x * r.y - w.y * r.x) / den;                          // posisi pada garis tampak
      s0 = Math.min(s0, s - 1000); s1 = Math.max(s1, s + 1000);
      out.push({ type: 'line', ref: 'axis', a: { x: s, y: z0 }, b: { x: s, y: z1 }, label: axisLabel(doc, e), src: e.id });
    }
    for (const L of levels(doc)) out.push({ type: 'line', ref: 'level', a: { x: s0, y: L.z }, b: { x: s1, y: L.z }, label: L.name });
    return out;
  }
  function axisLabel(doc, e) {
    let best = null;
    for (const t of doc.ents) {
      if (t.type !== 'text' || t.gen !== 'gridas') continue;
      const d = Math.min(G.dist(t.p, e.a), G.dist(t.p, e.b));
      if (!best || d < best.d) best = { d, text: t.text };
    }
    return best ? best.text : '';
  }

  // kolom & dinding yang berada di / terpotong garis tampak → persegi panjang lokal (s, z)
  function elevGhosts(doc, pl) {
    const B = basis(pl), u = { x: B.u.x, y: B.u.y }, n = { x: B.n.x, y: B.n.y };
    const S = (p) => (p.x - pl.a.x) * u.x + (p.y - pl.a.y) * u.y;
    const D = (p) => (p.x - pl.a.x) * n.x + (p.y - pl.a.y) * n.y;
    const rect = (s0, s1, z0, z1) => [{ x: s0, y: z0 }, { x: s1, y: z0 }, { x: s1, y: z1 }, { x: s0, y: z1 }];
    const out = [];
    for (const e of doc.ents) {
      const lv = plane(doc, e.wp);
      if (!isLevel(lv)) continue;
      const z0 = lv.z, z1 = lv.z + height(doc, e);
      if (e.type === 'col') {
        const cs = root.Arch ? root.Arch.colCorners(e) : [e.c];
        const ds = cs.map(D);
        if (Math.min(...ds) > 1e-6 || Math.max(...ds) < -1e-6) continue;   // tidak terpotong
        const ss = cs.map(S);
        out.push({ kind: 'col', src: e.id, layer: e.layer, pts: rect(Math.min(...ss), Math.max(...ss), z0, z1) });
      } else if (e.type === 'wall') {
        const n2 = e.pts.length, segs = e.closed ? n2 : n2 - 1, h = e.t / 2;
        for (let i = 0; i < segs; i++) {
          const p = e.pts[i], q = e.pts[(i + 1) % n2], dp = D(p), dq = D(q);
          if (Math.abs(dp) <= h + 1e-6 && Math.abs(dq) <= h + 1e-6) {            // di sepanjang garis tampak
            const a = S(p), b = S(q);
            out.push({ kind: 'wall', src: e.id, layer: e.layer, pts: rect(Math.min(a, b), Math.max(a, b), z0, z1) });
          } else if ((dp > 1e-6 && dq < -1e-6) || (dp < -1e-6 && dq > 1e-6)) {  // memotong garis tampak
            const k = dp / (dp - dq), sc = S({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
            const L = G.dist(p, q), sinA = Math.abs(dp - dq) / (L || 1), w = h / Math.max(sinA, 0.05);
            out.push({ kind: 'wallcut', src: e.id, layer: e.layer, pts: rect(sc - w, sc + w, z0, z1) });
          }
        }
      }
    }
    return out;
  }

  function label(pl) {
    if (!pl) return '';
    if (isLevel(pl)) return `Denah ${pl.name} (${pl.z >= 0 ? '+' : '−'}${(Math.abs(pl.z) / 1000).toFixed(2)})`;
    return pl.name;
  }

  root.Space = { TOP_H, migrate, plane, levels, elevs, levelAbove, basis, toWorld, toLocal, baseZ, height,
                 ocs, toOcs, elevRefs, elevGhosts, axisLabel, isLevel, isElev, isAxis, newId, label, zRange, V, dot, cross, unit };
})(typeof window !== 'undefined' ? window : globalThis);

// Pembuat grid as struktur. Global: GridAs
(function (root) {
  'use strict';

  // 0 → A, 25 → Z, 26 → AA
  function alpha(i) {
    let s = '';
    i += 1;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  // "6000, 6000, 4500" / "3x6000, 4500" → [6000, 6000, 6000, 4500] (mm); null bila tidak valid
  function parseSpacing(str, toMm) {
    const out = [];
    for (const raw of String(str || '').split(/[,;\s]+/).filter(Boolean)) {
      const m = raw.match(/^(\d+)[x*](.+)$/i);
      const n = m ? parseInt(m[1], 10) : 1;
      const v = toMm(m ? m[2] : raw);
      if (!(v > 0) || n < 1 || n > 200) return null;
      for (let i = 0; i < n; i++) out.push(v);
    }
    return out;
  }

  /**
   * opts: {xs:[mm], ys:[mm], ext, r, h, dimH, xLabel:'num'|'alpha', both:bool, dims:bool, origin:{x,y}}
   * Garis as X = garis vertikal di x tertentu (label xLabel), as Y = garis horizontal.
   * Kembalikan array entitas tanpa id/layer.
   */
  function make(o) {
    const org = o.origin || { x: 0, y: 0 };
    const cum = (arr) => arr.reduce((acc, v) => { acc.push(acc[acc.length - 1] + v); return acc; }, [0]);
    const X = cum(o.xs || []).map((v) => v + org.x);
    const Y = cum(o.ys || []).map((v) => v + org.y);
    const x0 = X[0], x1 = X[X.length - 1], y0 = Y[0], y1 = Y[Y.length - 1];
    const r = o.r, h = o.h;
    // dimensi berantai di antara ujung grid dan bubble: beri ruang cukup
    const off1 = 3 * o.dimH, off2 = 6 * o.dimH;
    const ext = o.dims ? Math.max(o.ext, (X.length > 2 || Y.length > 2 ? off2 : off1) + 3 * o.dimH) : o.ext;
    const yLabel = o.xLabel === 'num' ? 'alpha' : 'num';
    const lab = (kind, i) => (kind === 'num' ? String(i + 1) : alpha(i));
    const ents = [];
    const bubble = (c, text) => {
      ents.push({ type: 'circle', c, r, role: 'bubble' });
      ents.push({ type: 'text', p: c, text, h, rot: 0, align: 'mc', role: 'bubble' });
    };

    X.forEach((x, i) => {
      ents.push({ type: 'line', a: { x, y: y0 - ext }, b: { x, y: y1 + ext }, role: 'axis' });
      bubble({ x, y: y1 + ext + r }, lab(o.xLabel, i));
      if (o.both) bubble({ x, y: y0 - ext - r }, lab(o.xLabel, i));
    });
    Y.forEach((y, i) => {
      ents.push({ type: 'line', a: { x: x0 - ext, y }, b: { x: x1 + ext, y }, role: 'axis' });
      bubble({ x: x0 - ext - r, y }, lab(yLabel, i));
      if (o.both) bubble({ x: x1 + ext + r, y }, lab(yLabel, i));
    });

    if (o.dims) {
      const dim = (a, b, off) => ents.push({ type: 'dim', a, b, off, h: o.dimH, text: '', role: 'dim' });
      for (let i = 0; i + 1 < X.length; i++) dim({ x: X[i], y: y1 }, { x: X[i + 1], y: y1 }, off1);
      if (X.length > 2) dim({ x: x0, y: y1 }, { x: x1, y: y1 }, off2);
      for (let i = 0; i + 1 < Y.length; i++) dim({ x: x0, y: Y[i] }, { x: x0, y: Y[i + 1] }, off1);
      if (Y.length > 2) dim({ x: x0, y: y0 }, { x: x0, y: y1 }, off2);
    }
    return ents;
  }

  root.GridAs = { make, parseSpacing, alpha };
})(typeof window !== 'undefined' ? window : globalThis);

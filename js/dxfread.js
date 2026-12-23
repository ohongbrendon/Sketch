// Pembaca DXF (ASCII, R12..R2018) → entitas aplikasi (mm, denah 2D). Global: DXFRead
// parse(text) → model mentah {units, layers, blocks, ents, skipped}; build(model) → {layers, ents, scale, skipped}
// embedded(text) → dokumen sketsa asli (komentar 999 SKETSA1) atau null.
(function (root) {
  'use strict';

  const TAG = 'SKETSA1 ';
  const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000, 14: 100, 15: 10000 };
  const ARC_STEP = 10;           // derajat per segmen saat busur/ellips dipecah
  const MAX_ENTS = 200000;

  // ---------- data sketsa tersisip ----------
  function toB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function fromB64(b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }
  // baris komentar untuk DXF.write: tiap baris ≤ 240 karakter
  function embedLines(doc) {
    const data = Object.assign({}, doc);
    delete data.bg;                               // foto latar tidak ikut di file
    const b = toB64(JSON.stringify(data)), out = [], n = 240 - TAG.length;
    for (let i = 0; i < b.length; i += n) out.push(TAG + b.slice(i, i + n));
    return out;
  }
  function embedded(text) {
    try {
      const re = /(?:^|\n)\s*999\r?\n(SKETSA1 [^\r\n]*)/g;
      let m, b64 = '';
      while ((m = re.exec(text))) b64 += m[1].slice(TAG.length).trim();
      if (!b64) return null;
      const d = JSON.parse(fromB64(b64));
      return d && Array.isArray(d.layers) && Array.isArray(d.ents) && d.layers.length ? d : null;
    } catch (_) { return null; }
  }

  // ---------- teks ----------
  const SPECIAL = { c: 'Ø', d: '°', p: '±', '%': '%' };
  function plainText(s) {
    return String(s)
      .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/%%([cdp%])/gi, (_, c) => SPECIAL[c.toLowerCase()])
      .replace(/%%[ouk]/gi, '');
  }
  // MTEXT: buang kode format, kembalikan array baris
  function mtextLines(s) {
    let t = String(s).replace(/\\\\/g, '\u0001').replace(/\\[{}]/g, (m) => (m === '\\{' ? '\u0002' : '\u0003'));
    t = t.replace(/\\S([^;]*?)[#^/]([^;]*?);/g, '$1/$2')
      .replace(/\\[fFHhCcWwQqTtAap][^;]*;/g, '')
      .replace(/\\[LlOoKkNn]/g, '')
      .replace(/\\~/g, ' ')
      .replace(/[{}]/g, '')
      .replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
    return plainText(t).split(/\\P|\n/).map((l) => l.replace(/\s+$/, '')).filter((l, i, a) => l.trim() || (i > 0 && i < a.length - 1));
  }

  // ---------- parse ----------
  function tokens(text) {
    const L = String(text).split(/\r\n|\r|\n/), out = [];
    for (let i = 0; i + 1 < L.length; i += 2) {
      const c = parseInt(L[i], 10);
      if (!isFinite(c)) { i--; continue; }           // geser bila pasangan bergeser (baris kosong ekstra)
      out.push([c, c === 1 || c === 3 ? L[i + 1] : L[i + 1].trim()]);
    }
    return out;
  }
  // kelompokkan per kode 0
  function records(tk) {
    const recs = [];
    let cur = null;
    for (const [c, v] of tk) {
      if (c === 0) { cur = { type: v.toUpperCase(), g: [] }; recs.push(cur); }
      else if (cur && c !== 999) cur.g.push([c, v]);
    }
    return recs;
  }
  const get = (r, code, def) => { for (const [c, v] of r.g) if (c === code) return v; return def; };
  const num = (r, code, def) => { const v = parseFloat(get(r, code)); return isFinite(v) ? v : def; };
  const pt = (r, cx, cy) => ({ x: num(r, cx, 0), y: num(r, cy, 0) });

  const polarPt = (c, r, deg) => ({ x: c.x + r * Math.cos(deg * Math.PI / 180), y: c.y + r * Math.sin(deg * Math.PI / 180) });
  const norm360 = (a) => ((a % 360) + 360) % 360;

  function ellipsePts(c, maj, ratio, t0, t1) {
    const full = Math.abs(norm360((t1 - t0) * 180 / Math.PI)) < 1e-9 || Math.abs(t1 - t0 - 2 * Math.PI) < 1e-9;
    let span = t1 - t0; while (span <= 0) span += 2 * Math.PI;
    if (full) span = 2 * Math.PI;
    const n = Math.max(8, Math.ceil(span * 180 / Math.PI / ARC_STEP)), mn = { x: -maj.y * ratio, y: maj.x * ratio }, out = [];
    for (let k = 0; k <= (full ? n - 1 : n); k++) {
      const t = t0 + span * k / n, ct = Math.cos(t), st = Math.sin(t);
      out.push({ x: c.x + maj.x * ct + mn.x * st, y: c.y + maj.y * ct + mn.y * st });
    }
    return { pts: out, closed: full };
  }

  // B-spline (de Boor); bila data tidak lengkap pakai poligon kontrol
  function splinePts(deg, knots, cps, closed) {
    const n = cps.length;
    if (!(deg >= 1) || knots.length !== n + deg + 1 || n <= deg) return cps;
    const lo = knots[deg], hi = knots[n], N = Math.max(n * 8, 16), out = [];
    for (let s = 0; s <= N; s++) {
      const u = s === N ? hi - 1e-12 * (hi - lo) : lo + (hi - lo) * s / N;
      let k = deg; while (k < n - 1 && u >= knots[k + 1]) k++;
      const d = [];
      for (let j = 0; j <= deg; j++) d.push(Object.assign({}, cps[k - deg + j]));
      for (let r = 1; r <= deg; r++) for (let j = deg; j >= r; j--) {
        const i = k - deg + j, den = knots[i + deg - r + 1] - knots[i], a = den ? (u - knots[i]) / den : 0;
        d[j] = { x: (1 - a) * d[j - 1].x + a * d[j].x, y: (1 - a) * d[j - 1].y + a * d[j].y };
      }
      out.push(d[deg]);
    }
    if (closed) out.pop();
    return out;
  }

  // OCS dengan ekstrusi (0,0,-1): x dicerminkan
  function mirrorOcs(e) {
    const mx = (p) => ({ x: -p.x, y: p.y });
    switch (e.t) {
      case 'PLINE': e.pts = e.pts.map((p) => Object.assign(mx(p), { b: -(p.b || 0) })); break;
      case 'CIRCLE': e.c = mx(e.c); break;
      case 'ARC': { e.c = mx(e.c); const a0 = e.a0; e.a0 = 180 - e.a1; e.a1 = 180 - a0; break; }
      case 'TEXT': e.p = mx(e.p); e.rot = 180 - e.rot; break;
      case 'INSERT': e.p = mx(e.p); e.sx = -e.sx; e.rot = -e.rot; break;
    }
    return e;
  }

  // satu record entitas → bentuk mentah (null = dilewati), dengan warna: col = ACI (0 = ByBlock;
  // tidak ada = ByLayer), tc = true color 0xRRGGBB (kode 420)
  function rawEnt(r, follow) {
    const e = rawShape(r, follow);
    if (e) {
      const c = num(r, 62, 256);
      if (c >= 0 && c < 256) e.col = c;
      const tc = get(r, 420);
      if (tc != null && isFinite(+tc)) e.tc = (+tc) & 0xffffff;
    }
    return e;
  }
  function rawShape(r, follow) {
    const layer = get(r, 8, '0');
    let e = null;
    switch (r.type) {
      case 'LINE': e = { t: 'LINE', a: pt(r, 10, 20), b: pt(r, 11, 21) }; break;
      case 'LWPOLYLINE': {
        const pts = [];
        for (const [c, v] of r.g) {
          if (c === 10) pts.push({ x: parseFloat(v), y: 0, b: 0 });
          else if (c === 20 && pts.length) pts[pts.length - 1].y = parseFloat(v);
          else if (c === 42 && pts.length) pts[pts.length - 1].b = parseFloat(v) || 0;
        }
        e = { t: 'PLINE', pts, closed: !!(num(r, 70, 0) & 1) };
        break;
      }
      case 'POLYLINE': {
        const f = num(r, 70, 0), pts = [];
        for (const v of follow) {
          const vf = num(v, 70, 0);
          if (vf & 16 || (vf & 128 && !(vf & 64))) continue;   // titik kontrol spline / rekaman muka
          pts.push({ x: num(v, 10, 0), y: num(v, 20, 0), b: num(v, 42, 0) });
        }
        if (f & (16 | 64)) return null;                        // mesh / polyface
        e = { t: 'PLINE', pts, closed: !!(f & 1) };
        break;
      }
      case 'CIRCLE': e = { t: 'CIRCLE', c: pt(r, 10, 20), r: num(r, 40, 0) }; break;
      case 'ARC': e = { t: 'ARC', c: pt(r, 10, 20), r: num(r, 40, 0), a0: num(r, 50, 0), a1: num(r, 51, 360) }; break;
      case 'ATTRIB': if (num(r, 70, 0) & 1) return null; // fallthrough
      case 'TEXT': {
        const h72 = num(r, 72, 0), v73 = r.type === 'ATTRIB' ? num(r, 74, 0) : num(r, 73, 0);
        const mc = (h72 === 1 && v73 === 2) || h72 === 4;
        e = { t: 'TEXT', p: mc ? pt(r, 11, 21) : pt(r, 10, 20), h: num(r, 40, 0), text: plainText(get(r, 1, '')), rot: num(r, 50, 0), mc };
        break;
      }
      case 'MTEXT': {
        let s = '';
        for (const [c, v] of r.g) if (c === 3) s += v;
        s += get(r, 1, '');
        let rot = num(r, 50, NaN);
        if (!isFinite(rot)) { const d = pt(r, 11, 21); rot = d.x || d.y ? Math.atan2(d.y, d.x) * 180 / Math.PI : 0; }
        return { t: 'MTEXT', layer, p: pt(r, 10, 20), h: num(r, 40, 0), lines: mtextLines(s), rot, attach: num(r, 71, 1) };
      }
      case 'INSERT':
        e = { t: 'INSERT', name: get(r, 2, ''), p: pt(r, 10, 20), sx: num(r, 41, 1), sy: num(r, 42, 1), rot: num(r, 50, 0),
              cols: Math.max(1, num(r, 70, 1)), rows: Math.max(1, num(r, 71, 1)), cs: num(r, 44, 0), rs: num(r, 45, 0),
              attribs: follow.map((a) => rawEnt(a, [])).filter(Boolean) };
        break;
      case 'DIMENSION': return get(r, 2) ? { t: 'INSERT', layer, name: get(r, 2), p: null, sx: 1, sy: 1, rot: 0, cols: 1, rows: 1, cs: 0, rs: 0, attribs: [] } : null;
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const k = [pt(r, 10, 20), pt(r, 11, 21), pt(r, 12, 22), pt(r, 13, 23)];
        const pts = r.type === '3DFACE' ? k : [k[0], k[1], k[3], k[2]];
        if (Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y) < 1e-9) pts.pop();
        return { t: 'PLINE', layer, pts, closed: true };
      }
      case 'ELLIPSE': {
        const el = ellipsePts(pt(r, 10, 20), pt(r, 11, 21), num(r, 40, 1), num(r, 41, 0), num(r, 42, 2 * Math.PI));
        e = { t: 'PLINE', pts: el.pts, closed: el.closed };
        if (num(r, 230, 1) < 0) e = mirrorOcs(e);
        return Object.assign(e, { layer });
      }
      case 'SPLINE': {
        const fit = [], cps = [], knots = [];
        for (const [c, v] of r.g) {
          if (c === 10) cps.push({ x: parseFloat(v), y: 0 }); else if (c === 20 && cps.length) cps[cps.length - 1].y = parseFloat(v);
          else if (c === 11) fit.push({ x: parseFloat(v), y: 0 }); else if (c === 21 && fit.length) fit[fit.length - 1].y = parseFloat(v);
          else if (c === 40) knots.push(parseFloat(v));
        }
        const closed = !!(num(r, 70, 0) & 1);
        const pts = fit.length >= 2 ? fit : splinePts(num(r, 71, 3), knots, cps, closed);
        return pts.length >= 2 ? { t: 'PLINE', layer, pts, closed } : null;
      }
      default: return null;
    }
    e.layer = layer;
    if (num(r, 230, 1) < 0) mirrorOcs(e);
    return e;
  }

  function parse(text) {
    const recs = records(tokens(text || ''));
    const model = { units: null, layers: [], blocks: new Map(), ents: [], skipped: 0 };
    let sec = null, block = null;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      if (r.type === 'SECTION') {
        sec = String(get(r, 2, '')).toUpperCase();
        if (sec === 'HEADER') {
          for (let k = 0; k < r.g.length; k++) {
            if (r.g[k][0] === 9 && r.g[k][1] === '$INSUNITS' && r.g[k + 1]) model.units = parseInt(r.g[k + 1][1], 10);
          }
        }
        continue;
      }
      if (r.type === 'ENDSEC') { sec = null; block = null; continue; }
      if (r.type === 'EOF') break;
      if (sec === 'TABLES') {
        if (r.type === 'LAYER') {
          const col = num(r, 62, 7), fl = num(r, 70, 0);
          const L = { name: get(r, 2, '0'), color: Math.abs(col) || 7, visible: col >= 0 && !(fl & 1), ltype: String(get(r, 6, 'CONTINUOUS')).toUpperCase() };
          const tc = get(r, 420);
          if (tc != null && isFinite(+tc)) L.tc = (+tc) & 0xffffff;
          model.layers.push(L);
        }
        continue;
      }
      if (sec !== 'BLOCKS' && sec !== 'ENTITIES') continue;
      if (r.type === 'BLOCK') { block = { name: get(r, 2, ''), base: pt(r, 10, 20), ents: [] }; model.blocks.set(block.name, block); continue; }
      if (r.type === 'ENDBLK') { block = null; continue; }
      // entitas yang diikuti VERTEX/ATTRIB … SEQEND
      const follow = [];
      if (r.type === 'POLYLINE' || (r.type === 'INSERT' && num(r, 66, 0) === 1)) {
        while (i + 1 < recs.length && recs[i + 1].type !== 'SEQEND' && (recs[i + 1].type === 'VERTEX' || recs[i + 1].type === 'ATTRIB')) follow.push(recs[++i]);
        if (i + 1 < recs.length && recs[i + 1].type === 'SEQEND') i++;
      }
      if (sec === 'ENTITIES' && num(r, 67, 0) === 1) continue;      // paper space
      if (sec === 'BLOCKS' && !block) continue;
      const e = rawEnt(r, follow);
      if (!e) { if (!/^(VERTEX|SEQEND|ATTDEF)$/.test(r.type)) model.skipped++; continue; }
      (block ? block.ents : model.ents).push(e);
    }
    return model;
  }

  // ---------- build: mentah → entitas aplikasi ----------
  // matriks 2D [a,b,c,d,e,f]: x' = a x + c y + e ; y' = b x + d y + f
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const ap = (m, p) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
  const apv = (m, p) => ({ x: m[0] * p.x + m[2] * p.y, y: m[1] * p.x + m[3] * p.y });
  const det = (m) => m[0] * m[3] - m[1] * m[2];
  const rotM = (deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return deg % 360 === 0 ? [1, 0, 0, 1, 0, 0] : [c, s, -s, c, 0, 0]; };
  const angOf = (v) => norm360(Math.atan2(v.y, v.x) * 180 / Math.PI);
  const clean = (v) => { const r = Math.round(v * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };
  const cp = (p) => ({ x: clean(p.x), y: clean(p.y) });

  // pecah bulge menjadi titik
  function bulgePts(pts, closed) {
    const out = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      out.push({ x: p.x, y: p.y });
      const q = pts[(i + 1) % n];
      if (!p.b || (!closed && i === n - 1)) continue;
      const th = 4 * Math.atan(p.b), d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < 1e-12) continue;
      const r = d / (2 * Math.sin(Math.abs(th) / 2)), mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const h = r * Math.cos(th / 2) * Math.sign(p.b), ux = (q.x - p.x) / d, uy = (q.y - p.y) / d;
      const c = { x: mid.x - uy * h, y: mid.y + ux * h };
      const a0 = Math.atan2(p.y - c.y, p.x - c.x), seg = Math.max(2, Math.ceil(Math.abs(th) * 180 / Math.PI / ARC_STEP));
      for (let k = 1; k < seg; k++) { const a = a0 + th * k / seg; out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) }); }
    }
    return out;
  }

  function rawPoints(e) {
    switch (e.t) {
      case 'LINE': return [e.a, e.b];
      case 'PLINE': return e.pts;
      case 'CIRCLE': case 'ARC': return [{ x: e.c.x - e.r, y: e.c.y - e.r }, { x: e.c.x + e.r, y: e.c.y + e.r }];
      case 'TEXT': case 'MTEXT': return [e.p];
      case 'INSERT': return e.p ? [e.p] : [];
      default: return [];
    }
  }

  // forceK: faktor satuan → mm pilihan pengguna (abaikan tebakan)
  function build(model, forceK) {
    // inci/kaki sering hanya bawaan template AutoCAD → diperlakukan seperti tanpa satuan (ditebak dari bentang)
    let k = forceK > 0 ? forceK : model.units === 1 || model.units === 2 ? 0 : UNIT_MM[model.units];
    const guessed = !k;
    if (!k) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const e of model.ents) for (const p of rawPoints(e)) {
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
      const span = Math.max(x1 - x0, y1 - y0);
      k = span > 0 && span < 500 ? 1000 : 1;
    }
    const out = [], layers = model.layers.map((l) => Object.assign({}, l)), known = new Set(layers.map((l) => l.name));
    let skipped = model.skipped, truncated = false;
    const layerColor = (name) => { const L = layers.find((l) => l.name === name); return L ? (L.tc != null ? { tc: L.tc } : { color: L.color }) : { color: 7 }; };
    let clr = null;   // warna objek yang sedang dikeluarkan: { color } / { tc } / null (ByLayer)
    const add = (e, layer) => {
      if (out.length >= MAX_ENTS) { truncated = true; return; }
      if (!known.has(layer)) { known.add(layer); layers.push({ name: layer, color: 7, visible: true, ltype: 'CONTINUOUS' }); }
      e.layer = layer;
      if (clr) Object.assign(e, clr);
      out.push(e);
    };

    // inhC: warna untuk objek ByBlock di dalam blok (warna INSERT, atau warna layer INSERT bila INSERT ByLayer)
    function emit(e, M, inh, depth, inhC) {
      const layer = e.layer === '0' && inh ? inh : e.layer;
      clr = e.tc != null ? { tc: e.tc } : e.col > 0 ? { color: e.col } : e.col === 0 ? (inhC || { color: 7 }) : null;
      const own = clr;
      const s = Math.sqrt(Math.abs(det(M))), flip = det(M) < 0;
      switch (e.t) {
        case 'LINE': add({ type: 'line', a: cp(ap(M, e.a)), b: cp(ap(M, e.b)) }, layer); break;
        case 'PLINE': {
          const pts = bulgePts(e.pts, e.closed).map((p) => cp(ap(M, p)));
          if (pts.length >= 2) add({ type: 'pline', pts, closed: !!e.closed && pts.length >= 3 }, layer);
          break;
        }
        case 'CIRCLE': if (e.r > 0) add({ type: 'circle', c: cp(ap(M, e.c)), r: clean(e.r * s) }, layer); break;
        case 'ARC': {
          if (!(e.r > 0)) break;
          const c = ap(M, e.c);
          let a0 = angOf(apv(M, { x: Math.cos(e.a0 * Math.PI / 180), y: Math.sin(e.a0 * Math.PI / 180) }));
          let a1 = angOf(apv(M, { x: Math.cos(e.a1 * Math.PI / 180), y: Math.sin(e.a1 * Math.PI / 180) }));
          if (flip) [a0, a1] = [a1, a0];
          add({ type: 'arc', c: cp(c), r: clean(e.r * s), a0: clean(a0), a1: clean(a1) }, layer);
          break;
        }
        case 'TEXT': {
          if (!String(e.text).trim()) break;
          const d = apv(M, { x: Math.cos(e.rot * Math.PI / 180), y: Math.sin(e.rot * Math.PI / 180) });
          const t = { type: 'text', p: cp(ap(M, e.p)), text: e.text, h: clean((e.h || 2.5) * s), rot: clean(angOf(d)) };
          if (e.mc) t.align = 'mc';
          add(t, layer);
          break;
        }
        case 'MTEXT': {
          const n = e.lines.length;
          if (!n) break;
          const h = e.h || 2.5, gap = 1.667 * h, tot = h + gap * (n - 1);
          const row = Math.floor((e.attach - 1) / 3), col = (e.attach - 1) % 3;
          const y0 = row === 0 ? -h : row === 1 ? tot / 2 - h : tot - h;
          const R = rotM(e.rot);
          e.lines.forEach((ln, i) => {
            if (!ln.trim()) return;
            const w = 0.7 * h * ln.length;
            const dx = col === 0 ? 0 : col === 1 ? 0 : -w, dy = y0 - gap * i;
            const loc = col === 1 ? { x: 0, y: dy + h / 2 } : { x: dx, y: dy };
            const pl = ap(R, loc);
            emit({ t: 'TEXT', layer: e.layer, p: { x: e.p.x + pl.x, y: e.p.y + pl.y }, h, text: ln, rot: e.rot, mc: col === 1, col: e.col, tc: e.tc }, M, inh, depth, inhC);
          });
          break;
        }
        case 'INSERT': {
          const b = model.blocks.get(e.name), kidC = own || layerColor(layer);
          for (const a of e.attribs || []) emit(a, M, layer, depth, kidC);
          if (!b || depth > 8) { if (!b) skipped++; break; }
          if (!e.p) { for (const x of b.ents) emit(x, M, layer, depth + 1, kidC); break; }   // DIMENSION: blok di WCS
          const R = rotM(e.rot), S = [e.sx, 0, 0, e.sy, 0, 0], T0 = [1, 0, 0, 1, -b.base.x, -b.base.y];
          const cols = Math.min(e.cols, 100), rows = Math.min(e.rows, 100);
          for (let ri = 0; ri < rows; ri++) for (let ci = 0; ci < cols; ci++) {
            const off = ap(R, { x: ci * e.cs, y: ri * e.rs });
            const T = [1, 0, 0, 1, e.p.x + off.x, e.p.y + off.y];
            const MM = mul(M, mul(T, mul(R, mul(S, T0))));
            for (const x of b.ents) emit(x, MM, layer, depth + 1, kidC);
          }
          break;
        }
      }
    }
    const M0 = [k, 0, 0, k, 0, 0];
    for (const e of model.ents) emit(e, M0, null, 0);
    // layer tak terpakai tetap ikut (bisa dipakai menggambar); urutkan '0' dulu
    layers.sort((a, b) => (a.name === '0' ? -1 : b.name === '0' ? 1 : 0));
    return { layers, ents: out, scale: k, guessed, skipped, truncated };
  }

  root.DXFRead = { parse, build, embedded, embedLines, plainText, mtextLines, UNIT_MM, _raw: rawEnt, _mirrorOcs: mirrorOcs };
})(typeof window !== 'undefined' ? window : globalThis);

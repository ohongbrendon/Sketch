// Penulis DXF R12 (AC1009) ASCII. Satuan mm. Global: DXF
(function (root) {
  'use strict';

  function layerName(s) {
    const n = String(s || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '_');
    return n || '0';
  }

  // R12 memakai ANSI: karakter non-ASCII ditulis sebagai \U+XXXX, baris baru → spasi
  function escapeText(s) {
    let out = '';
    for (const ch of String(s).replace(/[\r\n\t]+/g, ' ')) {
      const cp = ch.codePointAt(0);
      out += cp < 128 ? ch : '\\U+' + cp.toString(16).toUpperCase().padStart(4, '0');
    }
    return out;
  }

  // pola garis dalam mm (gambar bangunan, skala model 1:1)
  const LTYPES = {
    CONTINUOUS: { desc: 'Solid line', pat: [] },
    CENTER: { desc: 'Center ____ _ ____ _', pat: [800, -200, 100, -200] },
    DASHED: { desc: 'Dashed __ __ __', pat: [400, -200] },
  };

  const num = (v) => {
    const r = Math.round(v * 1e6) / 1e6;
    return Object.is(r, -0) ? '0' : String(r);
  };

  // opts.embed: sisipkan data sketsa asli sebagai komentar 999 (dibaca lagi oleh tombol Buka; AutoCAD mengabaikannya)
  function write(doc, opts) {
    const L = [];
    const g = (code, val) => { L.push(String(code), String(val)); };
    if (opts && opts.embed && root.DXFRead) for (const c of root.DXFRead.embedLines(doc)) g(999, c);

    g(0, 'SECTION'); g(2, 'HEADER');
    g(9, '$ACADVER'); g(1, 'AC1009');
    g(9, '$INSUNITS'); g(70, 4);
    g(0, 'ENDSEC');

    // TABLES: LTYPE + LAYER
    g(0, 'SECTION'); g(2, 'TABLES');
    const LT = Object.keys(LTYPES);
    g(0, 'TABLE'); g(2, 'LTYPE'); g(70, LT.length);
    for (const name of LT) {
      const t = LTYPES[name], total = t.pat.reduce((a, v) => a + Math.abs(v), 0);
      g(0, 'LTYPE'); g(2, name); g(70, 0); g(3, t.desc); g(72, 65); g(73, t.pat.length); g(40, num(total));
      for (const v of t.pat) g(49, num(v));
    }
    g(0, 'ENDTAB');
    g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1);
    g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, '');
    g(0, 'ENDTAB');

    const seen = new Map();
    seen.set('0', { color: 7, visible: true });
    for (const l of doc.layers) {
      // R12 tidak punya true color: tulis ACI terdekat
      const color = l.tc != null && root.ACI ? root.ACI.nearest(l.tc) : l.color || 7;
      seen.set(layerName(l.name), { color, visible: l.visible !== false, ltype: LTYPES[l.ltype] ? l.ltype : 'CONTINUOUS' });
    }
    for (const e of doc.ents) if (!seen.has(layerName(e.layer))) seen.set(layerName(e.layer), { color: 7, visible: true });
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, seen.size);
    for (const [name, l] of seen) {
      g(0, 'LAYER'); g(2, name); g(70, 0); g(62, l.visible ? l.color : -l.color); g(6, l.ltype || 'CONTINUOUS');
    }
    g(0, 'ENDTAB');
    g(0, 'ENDSEC');

    g(0, 'SECTION'); g(2, 'ENTITIES');
    // ---- bidang kerja: lantai (Z = elevasi) atau tampak (3D / OCS) ----
    const S = root.Space;
    const planes = doc.planes || [];
    const lowZ = planes.filter((p) => p.kind === 'level').reduce((m, p) => Math.min(m, p.z), Infinity);
    const ctxOf = (e) => {
      const pl = planes.find((p) => p.id === e.wp);
      if (pl && pl.kind === 'elev' && S) {
        const B = S.basis(pl), O = S.ocs(B.n);
        return { elev: true, pl, B, O, th0: Math.atan2(S.dot(B.u, O.ay), S.dot(B.u, O.ax)) * 180 / Math.PI };
      }
      return { elev: false, z: pl && pl.kind === 'level' ? pl.z : (isFinite(lowZ) ? lowZ : 0) };
    };
    const W = (c, p) => S.toWorld(c.pl, p);
    const ocsPt = (c, p) => { const w = W(c, p); return { x: S.dot(w, c.O.ax), y: S.dot(w, c.O.ay), z: S.dot(w, c.O.az) }; };
    const ext = (c) => { if (c.elev) { g(210, num(c.B.n.x)); g(220, num(c.B.n.y)); g(230, num(c.B.n.z)); } };
    const th = (v) => { if (v > 0) g(39, num(v)); };
    // warna objek (bila bukan ByLayer): kode 62 setelah layer
    let curCol = 0;
    const L8 = (ln) => { g(8, ln); if (curCol) g(62, curCol); };
    const colOf = (e) => (e.tc != null && root.ACI ? root.ACI.nearest(e.tc) : e.color > 0 && e.color < 256 ? e.color : 0);

    const line = (ln, a, b, c, thick) => {
      g(0, 'LINE'); L8(ln); th(thick);
      if (c.elev) {
        const A = W(c, a), B2 = W(c, b);
        g(10, num(A.x)); g(20, num(A.y)); g(30, num(A.z)); g(11, num(B2.x)); g(21, num(B2.y)); g(31, num(B2.z));
      } else {
        g(10, num(a.x)); g(20, num(a.y)); g(30, num(c.z)); g(11, num(b.x)); g(21, num(b.y)); g(31, num(c.z));
      }
    };
    const poly = (ln, pts, closed, c, thick) => {
      g(0, 'POLYLINE'); L8(ln); g(66, 1); th(thick);
      if (c.elev) {
        g(10, 0); g(20, 0); g(30, 0); g(70, (closed ? 1 : 0) | 8);
        for (const p of pts) { const w = W(c, p); g(0, 'VERTEX'); L8(ln); g(10, num(w.x)); g(20, num(w.y)); g(30, num(w.z)); g(70, 32); }
      } else {
        g(10, 0); g(20, 0); g(30, num(c.z)); g(70, closed ? 1 : 0);
        for (const p of pts) { g(0, 'VERTEX'); L8(ln); g(10, num(p.x)); g(20, num(p.y)); g(30, num(c.z)); }
      }
      g(0, 'SEQEND'); L8(ln);
    };
    // titik datar (lingkaran/busur/teks): lantai → (x,y,z); tampak → koordinat OCS
    const flat = (c, p, cx, cy, cz) => {
      const q = c.elev ? ocsPt(c, p) : { x: p.x, y: p.y, z: c.z };
      g(cx, num(q.x)); g(cy, num(q.y)); g(cz, num(q.z));
    };
    const ang = (c, a) => c.elev ? a + c.th0 : a;
    const text = (ln, p, h, str, rot, mc, c) => {
      g(0, 'TEXT'); L8(ln); flat(c, p, 10, 20, 30);
      g(40, num(h)); g(1, escapeText(str)); g(50, num(ang(c, rot || 0))); g(7, 'STANDARD');
      if (mc) { g(72, 1); flat(c, p, 11, 21, 31); g(73, 2); }
      ext(c);
    };
    const dimText = (ln, t, c) => {
      g(0, 'TEXT'); L8(ln); flat(c, t.p, 10, 20, 30);
      g(40, num(t.h)); g(1, escapeText(t.value)); g(50, num(ang(c, t.rot))); g(7, 'STANDARD');
      g(72, 1); flat(c, t.p, 11, 21, 31);
      ext(c);
    };
    const height = (e) => (S && planes.length ? S.height(doc, e) : 0);

    // muka dinding dihitung per lantai agar pertemuan T rapi; thickness = tinggi dinding
    const walls = doc.ents.filter((e) => e.type === 'wall' && !ctxOf(e).elev);
    if (walls.length && root.Arch) {
      const groups = new Map();
      for (const w of walls) { const k = w.wp || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w); }
      for (const ws of groups.values()) {
        const byId = new Map(ws.map((w) => [w.id, w]));
        for (const f of root.Arch.wallFaces(ws)) {
          const w = byId.get(f.wallId);
          curCol = w ? colOf(w) : 0;
          line(layerName(w ? w.layer : '0'), f.a, f.b, ctxOf(w || ws[0]), w ? height(w) : 0);
        }
      }
    }
    for (const e of doc.ents) {
      const ln = layerName(e.layer);
      const c = ctxOf(e);
      curCol = colOf(e);
      switch (e.type) {
        case 'col': {
          if (c.elev) break;
          const k = root.Geom.colCorners(e), hz = height(e);
          poly(ln, k, true, c, hz);
          g(0, 'SOLID'); L8(ln); th(hz);
          [[10, 20, 30, k[0]], [11, 21, 31, k[1]], [12, 22, 32, k[3]], [13, 23, 33, k[2]]].forEach(([cx, cy, cz, p]) => { g(cx, num(p.x)); g(cy, num(p.y)); g(cz, num(c.z)); });
          break;
        }
        case 'room': {
          poly(ln, e.pts, true, c);
          const h = e.h || 250;
          text(ln, e.lp, h, e.name, 0, true, c);
          text(ln, { x: e.lp.x, y: e.lp.y - 1.6 * h }, h * 0.7, roomAreaText(e), 0, true, c);
          break;
        }
        case 'line': line(ln, e.a, e.b, c); break;
        case 'pline': poly(ln, e.pts, e.closed, c); break;
        case 'circle':
          g(0, 'CIRCLE'); L8(ln); flat(c, e.c, 10, 20, 30); g(40, num(e.r)); ext(c);
          break;
        case 'arc':
          g(0, 'ARC'); L8(ln); flat(c, e.c, 10, 20, 30); g(40, num(e.r));
          g(50, num(ang(c, e.a0))); g(51, num(ang(c, e.a1))); ext(c);
          break;
        case 'text':
          if (!String(e.text).trim()) break;
          text(ln, e.p, e.h, e.text, e.rot, e.align === 'mc', c);
          break;
        case 'dim': {
          // di-explode: garis + teks rata tengah (R12 tidak menyimpan DIMENSION dengan andal tanpa blok)
          const parts = root.Geom.dimParts(e, doc.dimUnits || 'mm');
          for (const [a, b] of parts.lines) line(ln, a, b, c);
          if (parts.text) dimText(ln, parts.text, c);
          break;
        }
      }
    }
    g(0, 'ENDSEC');
    g(0, 'EOF');
    return L.join('\r\n') + '\r\n';
  }

  const roomAreaText = (e) => (Math.abs(root.Arch.area(e.pts)) / 1e6).toFixed(2) + ' m²';

  // ---------- ekspor untuk skill ----------
  // Kode kusen yang dikenali sketsa_dxf.py (/arsdxf)
  const KUSEN_RE = /^(P|PJ|J|BV|JL|D|W|AD|AW|WD|SD|GD)\d+[A-Z]?$/;
  const isAxisLine = (e) => e.type === 'line' && (e.gen === 'gridas' || /(^|[^A-Z])(AS|GRID)([^A-Z]|$)/.test(layerName(e.layer)) && !/BUBBLE/.test(layerName(e.layer)));

  // DXF R2000 minimal (LWPOLYLINE) untuk sketsa_dxf.py /arsdxf: ruang, nama ruang, kode kusen, garis as
  // wp: id lantai yang diekspor (default: bidang aktif bila lantai, else lantai terendah). Garis as selalu ikut.
  function writeArs(doc, wp) {
    const planes = doc.planes || [];
    const lvls = planes.filter((p) => p.kind === 'level').sort((a, b) => a.z - b.z);
    const target = wp || (planes.some((p) => p.id === doc.wp && p.kind === 'level') ? doc.wp : (lvls[0] && lvls[0].id));
    const onLevel = (e) => !planes.length || !e.wp || e.wp === target;
    const L = [];
    const g = (c, v) => { L.push(String(c), String(v)); };
    g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1015'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC');
    g(0, 'SECTION'); g(2, 'ENTITIES');
    const text = (ln, p, h, s) => {
      g(0, 'TEXT'); g(100, 'AcDbEntity'); g(8, ln); g(100, 'AcDbText');
      g(10, num(p.x)); g(20, num(p.y)); g(30, 0); g(40, num(h)); g(1, escapeText(s)); g(100, 'AcDbText');
    };
    let rooms = 0, kusen = 0, axes = 0;
    for (const e of doc.ents) {
      if (e.type === 'room' && onLevel(e)) {
        g(0, 'LWPOLYLINE'); g(100, 'AcDbEntity'); g(8, 'A-RUANG'); g(100, 'AcDbPolyline'); g(90, e.pts.length); g(70, 1);
        for (const p of e.pts) { g(10, num(p.x)); g(20, num(p.y)); }
        text('A-RUANG-NAMA', root.Arch.labelPoint(e.pts), e.h || 250, String(e.name || '').toUpperCase());
        rooms++;
      } else if (e.type === 'text' && onLevel(e) && KUSEN_RE.test(String(e.text).trim().toUpperCase())) {
        text('A-KUSEN', e.p, e.h, String(e.text).trim().toUpperCase()); kusen++;
      } else if (isAxisLine(e) && (!planes.length || !e.wp || e.wp === '*' || planes.some((p) => p.id === e.wp && p.kind === 'level'))) {
        g(0, 'LINE'); g(100, 'AcDbEntity'); g(8, 'AS'); g(100, 'AcDbLine');
        g(10, num(e.a.x)); g(20, num(e.a.y)); g(30, 0); g(11, num(e.b.x)); g(21, num(e.b.y)); g(31, 0); axes++;
      }
    }
    g(0, 'ENDSEC'); g(0, 'EOF');
    return { text: L.join('\r\n') + '\r\n', rooms, kusen, axes };
  }

  // DXF R12 untuk tools/sketsa_ke_str.py (/strdxf): garis as (layer AS), label bubble, kolom (layer KOLOM)
  function writeStr(doc) {
    const ents = [];
    const planes = doc.planes || [];
    const lvls = planes.filter((p) => p.kind === 'level').sort((a, b) => a.z - b.z);
    const isLv = (e) => !e.wp || e.wp === '*' || lvls.some((l) => l.id === e.wp);
    let cols = 0, axes = 0, id = -1;
    for (const e of doc.ents) {
      if (!isLv(e)) continue;
      if (e.type === 'col') { ents.push(Object.assign({}, e, { layer: 'KOLOM' })); cols++; }
      else if (isAxisLine(e)) { ents.push(Object.assign({}, e, { layer: 'AS' })); axes++; }
      else if (e.gen === 'gridas' && (e.type === 'text' || e.type === 'circle')) ents.push(Object.assign({}, e, { layer: 'AS-BUBBLE' }));
    }
    // daftar lantai: TEXT "KODE=elevasi_mm" di layer LANTAI (dibaca tools/sketsa_ke_str.py)
    const base = lvls[0];
    lvls.forEach((l, i) => ents.push({ id: id--, type: 'text', layer: 'LANTAI', wp: base.id, p: { x: 0, y: -2000 - i * 600 },
                                       text: `${layerName(l.name)}=${num(l.z)}`, h: 300, rot: 0 }));
    const layers = [{ name: 'AS', color: 1, visible: true, ltype: 'CENTER' }, { name: 'AS-BUBBLE', color: 7, visible: true },
                    { name: 'KOLOM', color: 4, visible: true }, { name: 'LANTAI', color: 8, visible: true }];
    return { text: write({ layers, ents, planes, dimUnits: doc.dimUnits }), cols, axes, levels: lvls.length };
  }

  root.DXF = { write, writeArs, writeStr, layerName, escapeText, LTYPES, KUSEN_RE };
})(typeof window !== 'undefined' ? window : globalThis);

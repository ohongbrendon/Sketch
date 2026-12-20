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

  function write(doc) {
    const L = [];
    const g = (code, val) => { L.push(String(code), String(val)); };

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
      seen.set(layerName(l.name), { color: l.color || 7, visible: l.visible !== false, ltype: LTYPES[l.ltype] ? l.ltype : 'CONTINUOUS' });
    }
    for (const e of doc.ents) if (!seen.has(layerName(e.layer))) seen.set(layerName(e.layer), { color: 7, visible: true });
    g(0, 'TABLE'); g(2, 'LAYER'); g(70, seen.size);
    for (const [name, l] of seen) {
      g(0, 'LAYER'); g(2, name); g(70, 0); g(62, l.visible ? l.color : -l.color); g(6, l.ltype || 'CONTINUOUS');
    }
    g(0, 'ENDTAB');
    g(0, 'ENDSEC');

    g(0, 'SECTION'); g(2, 'ENTITIES');
    const line = (ln, a, b) => {
      g(0, 'LINE'); g(8, ln);
      g(10, num(a.x)); g(20, num(a.y)); g(30, 0);
      g(11, num(b.x)); g(21, num(b.y)); g(31, 0);
    };
    const poly = (ln, pts, closed) => {
      g(0, 'POLYLINE'); g(8, ln); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, closed ? 1 : 0);
      for (const p of pts) { g(0, 'VERTEX'); g(8, ln); g(10, num(p.x)); g(20, num(p.y)); g(30, 0); }
      g(0, 'SEQEND'); g(8, ln);
    };
    const text = (ln, p, h, str, rot, mc) => {
      g(0, 'TEXT'); g(8, ln); g(10, num(p.x)); g(20, num(p.y)); g(30, 0);
      g(40, num(h)); g(1, escapeText(str)); g(50, num(rot || 0)); g(7, 'STANDARD');
      if (mc) { g(72, 1); g(11, num(p.x)); g(21, num(p.y)); g(31, 0); g(73, 2); }
    };
    // muka dinding dihitung bersama agar pertemuan T rapi
    const walls = doc.ents.filter((e) => e.type === 'wall');
    if (walls.length && root.Arch) {
      const lay = new Map(walls.map((w) => [w.id, layerName(w.layer)]));
      for (const f of root.Arch.wallFaces(walls)) line(lay.get(f.wallId) || '0', f.a, f.b);
    }
    for (const e of doc.ents) {
      const ln = layerName(e.layer);
      switch (e.type) {
        case 'col': {
          const c = root.Geom.colCorners(e);
          poly(ln, c, true);
          g(0, 'SOLID'); g(8, ln);
          [[10, 20, c[0]], [11, 21, c[1]], [12, 22, c[3]], [13, 23, c[2]]].forEach(([cx, cy, p]) => { g(cx, num(p.x)); g(cy, num(p.y)); });
          g(30, 0); g(31, 0); g(32, 0); g(33, 0);
          break;
        }
        case 'room': {
          poly(ln, e.pts, true);
          const h = e.h || 250;
          text(ln, e.lp, h, e.name, 0, true);
          text(ln, { x: e.lp.x, y: e.lp.y - 1.6 * h }, h * 0.7, roomAreaText(e), 0, true);
          break;
        }
        case 'line':
          g(0, 'LINE'); g(8, ln);
          g(10, num(e.a.x)); g(20, num(e.a.y)); g(30, 0);
          g(11, num(e.b.x)); g(21, num(e.b.y)); g(31, 0);
          break;
        case 'pline':
          g(0, 'POLYLINE'); g(8, ln); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, e.closed ? 1 : 0);
          for (const p of e.pts) { g(0, 'VERTEX'); g(8, ln); g(10, num(p.x)); g(20, num(p.y)); g(30, 0); }
          g(0, 'SEQEND'); g(8, ln);
          break;
        case 'circle':
          g(0, 'CIRCLE'); g(8, ln); g(10, num(e.c.x)); g(20, num(e.c.y)); g(30, 0); g(40, num(e.r));
          break;
        case 'arc':
          g(0, 'ARC'); g(8, ln); g(10, num(e.c.x)); g(20, num(e.c.y)); g(30, 0); g(40, num(e.r));
          g(50, num(e.a0)); g(51, num(e.a1));
          break;
        case 'text':
          if (!String(e.text).trim()) break;
          g(0, 'TEXT'); g(8, ln); g(10, num(e.p.x)); g(20, num(e.p.y)); g(30, 0);
          g(40, num(e.h)); g(1, escapeText(e.text)); g(50, num(e.rot || 0)); g(7, 'STANDARD');
          if (e.align === 'mc') { g(72, 1); g(11, num(e.p.x)); g(21, num(e.p.y)); g(31, 0); g(73, 2); }
          break;
        case 'dim': {
          // di-explode: garis + teks rata tengah (R12 tidak menyimpan DIMENSION dengan andal tanpa blok)
          const parts = root.Geom.dimParts(e, doc.dimUnits || 'mm');
          for (const [a, b] of parts.lines) {
            g(0, 'LINE'); g(8, ln);
            g(10, num(a.x)); g(20, num(a.y)); g(30, 0);
            g(11, num(b.x)); g(21, num(b.y)); g(31, 0);
          }
          if (parts.text) {
            const t = parts.text;
            g(0, 'TEXT'); g(8, ln); g(10, num(t.p.x)); g(20, num(t.p.y)); g(30, 0);
            g(40, num(t.h)); g(1, escapeText(t.value)); g(50, num(t.rot)); g(7, 'STANDARD');
            g(72, 1); g(11, num(t.p.x)); g(21, num(t.p.y)); g(31, 0);
          }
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
  function writeArs(doc) {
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
      if (e.type === 'room') {
        g(0, 'LWPOLYLINE'); g(100, 'AcDbEntity'); g(8, 'A-RUANG'); g(100, 'AcDbPolyline'); g(90, e.pts.length); g(70, 1);
        for (const p of e.pts) { g(10, num(p.x)); g(20, num(p.y)); }
        text('A-RUANG-NAMA', root.Arch.labelPoint(e.pts), e.h || 250, String(e.name || '').toUpperCase());
        rooms++;
      } else if (e.type === 'text' && KUSEN_RE.test(String(e.text).trim().toUpperCase())) {
        text('A-KUSEN', e.p, e.h, String(e.text).trim().toUpperCase()); kusen++;
      } else if (isAxisLine(e)) {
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
    let cols = 0, axes = 0;
    for (const e of doc.ents) {
      if (e.type === 'col') { ents.push(Object.assign({}, e, { layer: 'KOLOM' })); cols++; }
      else if (isAxisLine(e)) { ents.push(Object.assign({}, e, { layer: 'AS' })); axes++; }
      else if (e.gen === 'gridas' && (e.type === 'text' || e.type === 'circle')) ents.push(Object.assign({}, e, { layer: 'AS-BUBBLE' }));
    }
    const layers = [{ name: 'AS', color: 1, visible: true, ltype: 'CENTER' }, { name: 'AS-BUBBLE', color: 7, visible: true },
                    { name: 'KOLOM', color: 4, visible: true }];
    return { text: write({ layers, ents, dimUnits: doc.dimUnits }), cols, axes };
  }

  root.DXF = { write, writeArs, writeStr, layerName, escapeText, LTYPES, KUSEN_RE };
})(typeof window !== 'undefined' ? window : globalThis);

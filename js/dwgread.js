// Pembaca DWG lewat LibreDWG web (WASM, dimuat saat pertama dipakai). Global: DWGRead
// fromDb(db) → model mentah yang sama dengan DXFRead.parse; load(arrayBuffer) → Promise<model>
(function (root) {
  'use strict';

  const LIB = 'lib/libredwg';
  const deg = (r) => (r || 0) * 180 / Math.PI;
  const P = (p) => ({ x: (p && p.x) || 0, y: (p && p.y) || 0 });
  const neg = (e) => !!(e && e.z < 0);

  function plain(s) { return root.DXFRead.plainText(s || ''); }

  // warna objek LibreDWG: colorIndex 0 = ByBlock, 256 = ByLayer, 1–255 = ACI; color = true color 0xRRGGBB
  function ent(d) {
    const e = shape(d);
    if (e && d) {
      if (d.color != null && isFinite(d.color)) e.tc = d.color & 0xffffff;
      else if (d.colorIndex >= 0 && d.colorIndex < 256) e.col = d.colorIndex;
    }
    return e;
  }
  function shape(d) {
    const layer = d.layer || '0';
    let e = null;
    switch (d.type) {
      case 'LINE': e = { t: 'LINE', a: P(d.startPoint), b: P(d.endPoint) }; break;
      case 'LWPOLYLINE':
        // flag LibreDWG: 512 = tertutup
        e = { t: 'PLINE', pts: (d.vertices || []).map((v) => ({ x: v.x, y: v.y, b: v.bulge || 0 })), closed: !!((d.flag || 0) & 512) };
        break;
      case 'POLYLINE2D': case 'POLYLINE3D': {
        if ((d.flag || 0) & (16 | 64)) return null;
        const vs = (d.vertices || []).filter((v) => !((v.flag || 0) & 16));
        e = { t: 'PLINE', pts: vs.map((v) => ({ x: v.x, y: v.y, b: v.bulge || 0 })), closed: !!((d.flag || 0) & 1) };
        if (d.type === 'POLYLINE3D') return Object.assign(e, { layer });
        break;
      }
      case 'CIRCLE': e = { t: 'CIRCLE', c: P(d.center), r: d.radius }; break;
      case 'ARC': e = { t: 'ARC', c: P(d.center), r: d.radius, a0: deg(d.startAngle), a1: deg(d.endAngle) }; break;
      case 'ATTRIB': if ((d.flags || 0) & 1) return null; // fallthrough
      case 'TEXT': {
        const mc = (d.halign === 1 && d.valign === 2) || d.halign === 4;
        e = { t: 'TEXT', p: P(mc ? d.endPoint : d.startPoint), h: d.textHeight || 0, text: plain(d.text), rot: deg(d.rotation), mc };
        break;
      }
      case 'MTEXT': {
        const dir = d.direction;
        const rot = dir && (dir.x || dir.y) ? Math.atan2(dir.y, dir.x) * 180 / Math.PI : deg(d.rotation);
        return { t: 'MTEXT', layer, p: P(d.insertionPoint), h: d.textHeight || 0, lines: root.DXFRead.mtextLines(d.text || ''), rot, attach: d.attachmentPoint || 1 };
      }
      case 'INSERT':
        e = { t: 'INSERT', name: d.name, p: P(d.insertionPoint), sx: d.xScale || 1, sy: d.yScale || 1, rot: deg(d.rotation),
              cols: Math.max(1, d.columnCount || 1), rows: Math.max(1, d.rowCount || 1), cs: d.columnSpacing || 0, rs: d.rowSpacing || 0,
              attribs: (d.attribs || []).map((a) => ent(a)).filter(Boolean) };
        break;
      case 'DIMENSION':
        return d.name ? { t: 'INSERT', layer, name: d.name, p: null, sx: 1, sy: 1, rot: 0, cols: 1, rows: 1, cs: 0, rs: 0, attribs: [] } : null;
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const k = [d.corner1, d.corner2, d.corner3, d.corner4 || d.corner3].map(P);
        const pts = d.type === '3DFACE' ? k : [k[0], k[1], k[3], k[2]];
        if (Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y) < 1e-9) pts.pop();
        e = { t: 'PLINE', pts, closed: true };
        if (d.type === '3DFACE') return Object.assign(e, { layer });
        break;
      }
      case 'ELLIPSE': {
        // DXF ELLIPSE diterjemahkan ulang lewat DXFRead supaya satu rumus
        const r = { type: 'ELLIPSE', g: [[8, layer], [10, String(d.center.x)], [20, String(d.center.y)],
          [11, String(d.majorAxisEndPoint.x)], [21, String(d.majorAxisEndPoint.y)], [40, String(d.axisRatio)],
          [41, String(d.startAngle || 0)], [42, String(d.endAngle == null ? 2 * Math.PI : d.endAngle)],
          [230, String(d.extrusionDirection ? d.extrusionDirection.z : 1)]] };
        return root.DXFRead._raw(r, []);
      }
      case 'SPLINE': {
        const g = [[8, layer], [70, String(d.flag || 0)], [71, String(d.degree || 3)]];
        for (const k of d.knots || []) g.push([40, String(k)]);
        for (const p of d.controlPoints || []) g.push([10, String(p.x)], [20, String(p.y)]);
        for (const p of d.fitPoints || []) g.push([11, String(p.x)], [21, String(p.y)]);
        return root.DXFRead._raw({ type: 'SPLINE', g }, []);
      }
      default: return null;
    }
    e.layer = layer;
    if (neg(d.extrusionDirection)) root.DXFRead._mirrorOcs(e);
    return e;
  }

  function fromDb(db) {
    const model = { units: (db.header && db.header.INSUNITS) || null, layers: [], blocks: new Map(), ents: [], skipped: 0 };
    const T = db.tables || {};
    for (const l of (T.LAYER && T.LAYER.entries) || []) {
      const ci = Math.abs(l.colorIndex);
      const L = { name: l.name || '0', color: ci >= 1 && ci <= 255 ? ci : 7, visible: !l.off && !l.frozen && !(l.colorIndex < 0),
                  ltype: String(l.lineType || 'CONTINUOUS').toUpperCase() };
      if (!(ci >= 1 && ci <= 255) && l.color != null && l.color !== 0xffffff) L.tc = l.color & 0xffffff;   // layer true color
      model.layers.push(L);
    }
    const conv = (list) => {
      const out = [];
      for (const d of list || []) { const e = ent(d); if (e) out.push(e); else model.skipped++; }
      return out;
    };
    for (const b of (T.BLOCK_RECORD && T.BLOCK_RECORD.entries) || []) {
      if (/^\*(model|paper)_space/i.test(b.name || '')) continue;
      model.blocks.set(b.name, { name: b.name, base: P(b.basePoint), ents: conv(b.entities) });
    }
    model.ents = conv((db.entities || []).filter((d) => !d.isInPaperSpace));
    return model;
  }

  let libP = null;
  function lib() {
    if (!libP) {
      const base = new URL(LIB + '/', document.baseURI).href;
      libP = import(base + 'dist/libredwg-web.js')
        .then((m) => m.LibreDwg.create(base + 'wasm'))
        .catch((e) => { libP = null; throw e; });
    }
    return libP;
  }

  // type: 'dwg' | 'dxf' (DXF lewat LibreDWG hanya untuk uji)
  async function load(buf, type) {
    const L = await lib();
    const mod = await import(new URL(LIB + '/dist/libredwg-web.js', document.baseURI).href);
    const ft = type === 'dxf' ? mod.Dwg_File_Type.DXF : mod.Dwg_File_Type.DWG;
    const dwg = L.dwg_read_data(buf, ft);
    if (!dwg) throw new Error('File tidak terbaca');
    try { return fromDb(L.convert(dwg)); } finally { try { L.dwg_free(dwg); } catch (_) {} }
  }

  root.DWGRead = { fromDb, load };
})(typeof window !== 'undefined' ? window : globalThis);

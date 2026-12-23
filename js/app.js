// Sketsa DXF — UI, input, render, simpan. Bergantung pada Geom, DXF, Edit, GridAs, Arch, Space, View3D.
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const cv = $('#cv');
  const mainCtx = cv.getContext('2d');
  let ctx = mainCtx;   // diganti sementara ke kanvas cache saat merender lapisan gambar

  const KEY_DOC = 'sketchdxf.doc';
  const KEY_SET = 'sketchdxf.settings';
  const SNAP_PX = 14;          // toleransi snap di layar
  const HIT_PX = 14;           // toleransi pilih
  const MIN_PX = 3;            // objek lebih kecil dari ini dibuang
  // warna: palet AutoCAD lengkap dari js/aci.js (ACI.hex / ACI.of); pilihan cepat di daftar layer
  const PICK = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 30, 40, 50, 92, 130, 140, 150, 170, 210, 250, 252, 254];
  const layerHex = (L) => ACI.of(null, L);
  const HINTS = {
    line: 'Tarik pena untuk garis lurus, atau ketuk titik awal lalu ketik panjang di kotak bawah.',
    pline: 'Ketuk titik demi titik (atau ketik panjang). Ketuk titik terakhir lagi / Selesai untuk berhenti, ketuk titik awal untuk menutup.',
    rect: 'Tarik dari sudut ke sudut.',
    circle: 'Tarik dari pusat ke tepi lingkaran.',
    arc: 'Ketuk 3 titik: awal, titik lewat, akhir.',
    free: 'Coretan bebas. Coretan hampir lurus → garis, lingkaran kasar → lingkaran.',
    text: 'Ketuk tempat teks (titik kiri-bawah huruf). Edit: alat Pilih → ketuk teks dua kali.',
    dim: 'Dimensi: ketuk titik 1 dan titik 2, lalu ketuk letak garis dimensi.',
    erase: 'Gosokkan pena ke objek untuk menghapus. Tips: tahan tombol samping S Pen untuk menghapus dari alat apa pun.',
    select: 'Ketuk objek untuk menambah pilihan, tarik di area kosong untuk memilih kotak (kiri→kanan: di dalam, kanan→kiri: tersentuh).',
    trim: 'Trim: ketuk bagian garis yang mau dibuang (dibatasi garis yang memotongnya).',
    extend: 'Extend: ketuk dekat ujung garis yang mau diperpanjang sampai objek terdekat.',
    wall: 'Dinding: ketuk titik demi titik di sumbu dinding (atau ketik panjang). Ketuk titik terakhir lagi / Selesai untuk berhenti, ketuk titik awal untuk menutup.',
    room: 'Ruang: ketuk di dalam ruangan yang dibatasi dinding/garis, lalu beri nama.',
    col: 'Kolom: ketuk letak pusat kolom. Ukuran diketik di kotak bawah (mis. 300x300).',
    measure: 'Ukur: ketuk titik demi titik (jarak, total, luas bila ≥ 3 titik), atau ketuk di dalam ruang / polyline tertutup / lingkaran untuk luasnya.',
    ucs: 'Tampak (UCS): di denah, ketuk garis as / garis / dinding → bidang gambar berputar jadi tampak vertikal di garis itu.',
  };
  const HINT_3D = '3D: seret pena / 1 jari untuk memutar, 2 jari untuk geser & zoom. Tombol atas: pandangan cepat.';
  const TYPE_NAME = { line: 'Garis', pline: 'Polyline', circle: 'Lingkaran', arc: 'Busur', text: 'Teks', dim: 'Dimensi',
                      wall: 'Dinding', col: 'Kolom', room: 'Ruang' };
  const L_WALL = 'DINDING', L_ROOM = 'RUANG', L_COL = 'KOLOM';
  const LT_CYCLE = ['CONTINUOUS', 'CENTER', 'DASHED'];
  const LT_ICON = { CONTINUOUS: '—', CENTER: '-·-', DASHED: '- -' };

  // ---------- state ----------
  const newDoc = () => Space.migrate({ layers: [{ name: '0', color: 7, visible: true }], cur: '0', gridMm: 1000, dimUnits: 'mm', ents: [] });
  // ---------- tab file ----------
  // Indeks tab di localStorage (sketchdxf.tabs). Tab 't1' memakai kunci lama (sketchdxf.doc, IndexedDB 'doc'/'bg')
  // supaya gambar dari versi sebelum ada tab otomatis menjadi tab pertama.
  const KEY_TABS = 'sketchdxf.tabs';
  const dkey = (id) => (id === 't1' ? KEY_DOC : KEY_DOC + '.' + id);
  const ikey = (id) => (id === 't1' ? 'doc' : 'doc.' + id);
  const bkey = (id) => (id === 't1' ? 'bg' : 'bg.' + id);
  const tabIdx = (() => {
    const t = loadJSON(KEY_TABS);
    if (t && Array.isArray(t.list) && t.list.length && t.list.some((x) => x.id === t.active)) return t;
    return { active: 't1', seq: 2, list: [{ id: 't1', name: stamp() }] };
  })();
  const tabs = new Map(tabIdx.list.map((x) => [x.id, { id: x.id, name: x.name }]));   // keadaan tab tidak aktif
  let curTab = tabIdx.active;
  let doc = loadJSON(dkey(curTab)) || newDoc();
  // gambar besar (mis. DWG yang dibuka) disimpan di IndexedDB; localStorage hanya berisi penanda {idb:true}
  let bootIdb = !!(doc && doc.idb), docInIdb = bootIdb, idbSaveT = null;
  if (bootIdb) doc = newDoc();
  if (!doc.layers || !doc.ents) doc = newDoc();
  if (!doc.dimUnits) doc.dimUnits = 'mm';
  Space.migrate(doc);
  const settings = Object.assign({ snap: true, ortho: false, polar: true, grid: true, units: 'm', tool: 'line',
                                   textH: 250, textRot: 0, dimH: 200, offsetMm: 150, wallT: 150, colBx: 300, colBy: 300, straight: 50 },
                                 loadJSON(KEY_SET) || {});
  let tool = HINTS[settings.tool] ? settings.tool : 'line';
  let view = { ox: 60, oy: 400, s: 0.05 };   // s = px per mm; layar = (x*s+ox, oy-y*s)
  let undoStack = [], redoStack = [];
  let selIds = new Set();  // objek terpilih
  let sel = null;          // objek utama (terakhir dipilih)
  let draft = null;        // perintah / gambar yang sedang berjalan
  let hover = null;        // {pt, kind, raw} untuk penanda snap
  let lastId = null;       // objek terakhir yang dibuat
  let chain = null;        // titik awal garis berikutnya (alat Garis)
  let lastDir = 0;         // arah terakhir yang ditunjuk pena (derajat)
  let bgImg = null;        // foto latar (Image)
  let bgMode = null;       // 'cal' | 'move' | null
  let mode3d = false;      // tampilan 3D aktif
  let cam = null;          // kamera 3D
  let scene3d = null;      // adegan 3D (cache)
  let refsCache = null;    // rujukan samar bidang aktif (cache)
  let orbitLast = null;    // titik terakhir saat memutar 3D
  const views = {};        // tampilan 2D per bidang
  let nextId = doc.ents.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1;
  let W = 0, H = 0, dpr = 1;

  function loadJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }
  const BIG_DOC = 2e6;   // karakter JSON; di atas ini simpan ke IndexedDB
  function saveDoc() {
    if (bootIdb) return;                         // gambar besar masih dimuat: jangan timpa
    const s = JSON.stringify(doc);
    if (s.length < BIG_DOC) {
      try {
        localStorage.setItem(dkey(curTab), s);
        if (docInIdb) { docInIdb = false; clearTimeout(idbSaveT); idb.del(ikey(curTab)).catch(() => {}); }
        return;
      } catch (_) { /* penuh → IndexedDB */ }
    }
    docInIdb = true;
    clearTimeout(idbSaveT);
    idbSaveT = setTimeout(flushSave, 300);
  }
  // tulis gambar besar ke IndexedDB sekarang (juga saat aplikasi ditutup / ke latar belakang).
  // Penanda {idb:true} di localStorage baru ditulis SETELAH IndexedDB selesai menyimpan, supaya
  // aplikasi yang tertutup di tengah jalan tidak menunjuk ke gambar yang belum ada.
  let idbWrite = Promise.resolve();
  function flushSave() {
    if (!docInIdb || idbSaveT == null) return idbWrite;   // tidak ada yang tertunda: tunggu tulis yang berjalan
    clearTimeout(idbSaveT); idbSaveT = null;
    const s = JSON.stringify(doc), id = curTab;
    idbWrite = idbWrite.then(() => idb.set(ikey(id), s, 60000))
      // baca kecil sesudahnya baru berjalan setelah transaksi tulis benar-benar tersimpan (urutan transaksi IndexedDB)
      .then(() => idb.op('readonly', (st) => st.count(ikey(id)), 60000)).then(() => {
      const still = id === curTab ? docInIdb : !!(tabs.get(id) && tabs.get(id).docInIdb);
      if (still) { try { localStorage.setItem(dkey(id), '{"idb":true}'); } catch (_) {} }
    }).catch(() => toast('Gagal menyimpan otomatis'));
    return idbWrite;
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  function saveSettings() { settings.tool = tool; localStorage.setItem(KEY_SET, JSON.stringify(settings)); }

  // ---------- koordinat ----------
  const toWorld = (sx, sy) => ({ x: (sx - view.ox) / view.s, y: (view.oy - sy) / view.s });
  const toScreen = (p) => ({ x: p.x * view.s + view.ox, y: view.oy - p.y * view.s });
  function evPoint(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  const layerOf = (name) => doc.layers.find((l) => l.name === name) || doc.layers[0];
  const hiddenSet = () => new Set(doc.layers.filter((l) => !l.visible).map((l) => l.name));
  const curPlane = () => Space.plane(doc, doc.wp);
  const onLevel = () => Space.isLevel(curPlane());
  const inPlane = (e) => e.wp === doc.wp || (e.wp === '*' && onLevel());
  // objek yang tampil & bisa diedit di bidang aktif
  // daftar objek tampil, di-cache per versi isi gambar / bidang / layer tersembunyi (dipanggil tiap gerakan pena)
  let visMemo = null;
  const visibleEnts = () => {
    const h = hiddenSet(), k = entVer + '#' + doc.ents.length + '#' + doc.wp + '#' + onLevel() + '#' + [...h].join('|');
    if (visMemo && visMemo.doc === doc && visMemo.ents === doc.ents && visMemo.k === k) return visMemo.list;
    const list = doc.ents.filter((e) => inPlane(e) && !h.has(e.layer));
    visMemo = { doc, ents: doc.ents, k, list };
    return list;
  };
  // kotak batas tiap objek (cache per objek; dikosongkan saat dokumen berubah) → objek di luar layar dilewati,
  // snap hanya memeriksa objek dekat pena. Gambar DWG besar jadi ringan.
  let bbCache = new WeakMap();
  let entVer = 0;   // naik setiap isi gambar berubah (cache kotak batas & lapisan gambar)
  const resetBB = () => { bbCache = new WeakMap(); entVer++; };
  function bbOf(pts, m) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    return [x0 - m, y0 - m, x1 + m, y1 + m];
  }
  function entBB(e) {
    let b = bbCache.get(e);
    if (b) return b;
    try {
      switch (e.type) {
        case 'line': b = bbOf([e.a, e.b], 0); break;
        case 'pline': case 'room': b = bbOf(e.pts, 0); break;
        case 'wall': b = bbOf(e.pts, (e.t || 0) / 2); break;
        case 'circle': case 'arc': b = [e.c.x - e.r, e.c.y - e.r, e.c.x + e.r, e.c.y + e.r]; break;
        case 'text': b = bbOf(Geom.textCorners(e), 0); break;
        case 'col': b = bbOf(Arch.colCorners(e), 0); break;
        case 'dim': { const P = Geom.dimParts(e, doc.dimUnits); b = bbOf(P.lines.flat().concat(P.text ? [P.text.p] : []), (P.text ? P.text.h : 0) * 3); break; }
        default: b = [-Infinity, -Infinity, Infinity, Infinity];
      }
    } catch (_) { b = [-Infinity, -Infinity, Infinity, Infinity]; }
    if (!b.every((v) => !Number.isNaN(v))) b = [-Infinity, -Infinity, Infinity, Infinity];
    bbCache.set(e, b);
    return b;
  }
  const nearBB = (e, p, tol) => { const b = entBB(e); return p.x >= b[0] - tol && p.x <= b[2] + tol && p.y >= b[1] - tol && p.y <= b[3] + tol; };
  // rujukan samar (tidak tersimpan, ikut snap): denah → dinding/kolom lantai bawah; tampak → garis level, as, kolom/dinding terpotong
  function refs() {
    if (refsCache) return refsCache;
    const pl = curPlane(), h = hiddenSet(), out = [];
    if (Space.isLevel(pl)) {
      const below = Space.levels(doc).filter((l) => l.z < pl.z - 1e-9).pop();
      if (below) for (const e of doc.ents) {
        if (e.wp === below.id && (e.type === 'wall' || e.type === 'col') && !h.has(e.layer)) out.push(Object.assign(Geom.clone(e), { id: 'r' + e.id, ghost: true }));
      }
    } else if (pl) {
      Space.elevRefs(doc, pl).forEach((r, i) => { if (!(r.ref === 'axis' && h.has('AS'))) out.push(Object.assign(r, { id: 'r' + i, layer: r.ref === 'axis' ? 'AS' : '0', ghost: true })); });
      Space.elevGhosts(doc, pl).forEach((g, i) => { if (!h.has(g.layer)) out.push({ type: 'pline', closed: true, pts: g.pts, id: 'g' + i, layer: g.layer, ghost: g.kind }); });
    }
    return (refsCache = out);
  }
  const isAxisEnt = (e) => Space.isAxis(e);
  const entById = (id) => doc.ents.find((e) => e.id === id);
  const idxById = (id) => doc.ents.findIndex((e) => e.id === id);
  const angDeg = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;

  function ensureLayer(name, color, ltype) {
    let L = doc.layers.find((l) => l.name === name);
    if (!L) { L = { name, color, visible: true }; if (ltype) L.ltype = ltype; doc.layers.push(L); }
    return L;
  }

  // langkah grid kecil yang tampil (≥ 12 px), berbasis ukuran grid
  function minorStep() {
    const min = 12 / view.s;
    let best = Infinity;
    for (let n = -6; n <= 6; n++) for (const m of [1, 2, 5]) {
      const v = doc.gridMm * m * Math.pow(10, n);
      if (v >= min && v < best) best = v;
    }
    return best;
  }
  const roundStep = () => Math.max(1, minorStep() / 5);
  const roundTo = (v, st) => Math.round(v / st) * st;

  // ---------- snap ----------
  function snapPoint(raw, from, exclude) {
    const tol = SNAP_PX / view.s;
    if (settings.snap) {
      const ex = exclude instanceof Set ? exclude : new Set(exclude != null ? [exclude] : []);
      const pool = visibleEnts().concat(refs());
      const ents = pool.filter((e) => !ex.has(e.id) && nearBB(e, raw, tol));
      const s = Geom.findSnap(raw, ents, tol, null, hiddenSet());
      if (s) return s;
      const x = intSnap(raw, tol, ex);
      if (x) return x;
    }
    if (from && (settings.ortho || settings.polar)) {
      let p = Geom.constrainAngle(from, raw, settings.ortho ? 90 : 15);
      if (settings.grid) {
        const len = Geom.dist(from, p);
        if (len > 0) {
          const k = roundTo(len, roundStep()) / len;
          p = { x: from.x + (p.x - from.x) * k, y: from.y + (p.y - from.y) * k };
        }
      }
      return { pt: p, kind: 'polar' };
    }
    if (settings.grid) {
      const st = roundStep();
      return { pt: { x: roundTo(raw.x, st), y: roundTo(raw.y, st) }, kind: 'grid' };
    }
    return { pt: raw, kind: null };
  }
  // titik potong dua garis/sumbu dinding di dekat pena
  function intSnap(raw, tol, ex) {
    const segs = [];
    for (const e of visibleEnts().concat(refs())) {
      if ((ex && ex.has(e.id)) || !['line', 'pline', 'wall'].includes(e.type) || !nearBB(e, raw, tol)) continue;
      for (const P of Edit.prims(e)) if (P.k === 's' && Geom.segDist(raw, P.a, P.b) <= tol) segs.push(P);
      if (segs.length > 60) break;
    }
    let best = null;
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const A = segs[i];
      for (const t of Edit.lineHits(A.a, A.b, segs[j])) {
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        const q = { x: A.a.x + (A.b.x - A.a.x) * t, y: A.a.y + (A.b.y - A.a.y) * t };
        const d = Geom.dist(q, raw);
        if (d <= tol && (!best || d < best.d)) best = { d, pt: q, kind: 'int' };
      }
    }
    return best;
  }
  const constrainDir = (from, p) => (settings.ortho || settings.polar)
    ? angDeg(from, Geom.constrainAngle(from, p, settings.ortho ? 90 : 15)) : angDeg(from, p);

  // ---------- perubahan dokumen ----------
  function commit(fn) {
    undoStack.push(JSON.stringify(doc));
    // batasi memori undo (gambar besar): maks 100 langkah & ±60 juta karakter
    while (undoStack.length > 1 && (undoStack.length > 100 || undoStack.reduce((a, x) => a + x.length, 0) > 6e7)) undoStack.shift();
    redoStack = [];
    fn();
    resetBB();
    if (!Space.plane(doc, doc.wp)) doc.wp = Space.levels(doc)[0].id;
    refsCache = null; scene3d = null;
    saveDoc();
    refreshUI();
    render();
  }
  function prepEnt(e, layer) { e.id = nextId++; e.layer = layer || e.layer || doc.cur; e.wp = e.wp || doc.wp; return e; }
  function addEnt(e) {
    prepEnt(e, doc.cur);
    commit(() => doc.ents.push(e));
    lastId = e.id;
    if (e.type === 'line' && tool === 'line') { chain = e.b; lastDir = angDeg(e.a, e.b); }
    refreshUI();
    return e;
  }
  function undo() {
    if (draft) { cancelDraft(); return; }
    if (!undoStack.length) return toast('Tidak ada yang di-undo');
    redoStack.push(JSON.stringify(doc));
    const wp = doc.wp;
    doc = JSON.parse(undoStack.pop());
    afterDocSwap(wp); toast('Undo');
  }
  function redo() {
    if (!redoStack.length) return toast('Tidak ada yang di-redo');
    undoStack.push(JSON.stringify(doc));
    const wp = doc.wp;
    doc = JSON.parse(redoStack.pop());
    afterDocSwap(wp); toast('Redo');
  }
  // prevWp: bidang yang sedang dilihat sebelum undo/redo — tetap di bidang itu bila masih ada
  function afterDocSwap(prevWp) {
    if (prevWp && Space.plane(doc, prevWp)) doc.wp = prevWp;
    Space.migrate(doc);
    refsCache = null; scene3d = null; resetBB();
    if (prevWp && doc.wp !== prevWp) { chain = null; if (views[doc.wp]) Object.assign(view, views[doc.wp]); else fitAll(); }
    for (const id of [...selIds]) { const e = entById(id); if (!e || !inPlane(e)) selIds.delete(id); }
    if (sel != null && !selIds.has(sel)) sel = selIds.size ? [...selIds].pop() : null;
    if (lastId != null && !entById(lastId)) lastId = null;
    if (!doc.layers.find((l) => l.name === doc.cur)) doc.cur = doc.layers[0].name;
    saveDoc(); refreshUI(); render();
  }

  // ---------- pilihan ----------
  function clearSel() { selIds.clear(); sel = null; }
  function addSel(id) { selIds.add(id); sel = id; }
  const selEnts = () => [...selIds].map(entById).filter(Boolean);

  // ---------- satuan ----------
  function fmtLen(mm) {
    if (settings.units === 'mm') return (Math.abs(mm) < 10 ? mm.toFixed(1) : Math.round(mm).toString()) + ' mm';
    return (mm / 1000).toFixed(3) + ' m';
  }
  // angka bertanda dengan satuan opsional; satuan default = def
  function parseSigned(str, def) {
    const m = String(str == null ? '' : str).trim().replace(/,(?=\d)/, '.').match(/^([-+]?\d*\.?\d+)\s*(mm|cm|m)?$/i);
    if (!m) return null;
    const v = parseFloat(m[1]);
    const u = (m[2] || def || settings.units).toLowerCase();
    return u === 'm' ? v * 1000 : u === 'cm' ? v * 10 : v;
  }
  // meter untuk tinggi/elevasi; angka tanpa satuan > 100 dianggap mm (mis. "3500")
  function parseMeters(str) {
    const v = parseSigned(str, 'm');
    if (v == null) return null;
    return !/[a-z]/i.test(String(str)) && Math.abs(v) > 100000 ? v / 1000 : v;
  }
  function parseLen(str, def) { const v = parseSigned(str, def); return v > 0 ? v : null; }
  const unitLabel = () => settings.units;
  const toUnit = (mm) => settings.units === 'm' ? +(mm / 1000).toFixed(4) : +mm.toFixed(2);

  // input perintah: "4.5" | "4.5<30" | "@dx,dy" | "x,y"
  function parseCmdPoint(str, anchor) {
    const s = String(str).trim().replace(/\s+/g, '');
    if (!s) return null;
    let m = s.match(/^([^<]+)<([-+]?\d*\.?\d+)$/);
    if (m && anchor) {
      const L = parseLen(m[1]); if (!L) return null;
      return Geom.polar(anchor, L, parseFloat(m[2]));
    }
    m = s.match(/^(@)?([^,;]+)[,;]([^,;]+)$/);
    if (m) {
      const x = parseSigned(m[2]), y = parseSigned(m[3]);
      if (x == null || y == null) return null;
      if (m[1]) return anchor ? { x: anchor.x + x, y: anchor.y + y } : null;
      return { x, y };
    }
    const L = parseLen(s);
    return L && anchor ? Geom.polar(anchor, L, lastDir) : null;
  }

  // ---------- alat: pena ----------
  function onPenDown(raw, erasing) {
    if (erasing) {
      if (draft && draft.type !== 'erase') cancelDraft(true);
      draft = { type: 'erase', last: raw, hits: new Set(), trail: [raw] };
      eraseAlong(raw, raw);
      refreshUI(); render();
      return;
    }
    if (bgMode === 'move' && doc.bg) { draft = { type: 'bgmove', start: raw, orig: Object.assign({}, doc.bg) }; return; }
    if (bgMode === 'cal') return;                                 // titik ditambahkan saat pena diangkat
    if (draft && (draft.type === 'xform' || draft.type === 'offset')) return;
    switch (tool) {
      case 'line': case 'rect': {
        const s = snapPoint(raw);
        draft = { type: tool, a: s.pt, b: s.pt };
        hover = s;
        break;
      }
      case 'circle': {
        const s = snapPoint(raw);
        draft = { type: 'circle', c: s.pt, r: 0 };
        hover = s;
        break;
      }
      case 'free':
        draft = { type: 'free', pts: [raw] };
        break;
      case 'select': {
        const hit = hitAt(raw);
        if (hit) {
          const wasSel = selIds.size === 1 && sel === hit.id;
          addSel(hit.id);
          const orig = new Map(selEnts().map((e) => [e.id, Geom.clone(e)]));
          draft = { type: 'move', start: snapPoint(raw, null, selIds).pt, orig, moved: false, wasSel, hitId: hit.id };
        } else {
          draft = { type: 'window', a: raw, b: raw };
        }
        break;
      }
      default: break; // alat ketuk: diproses saat pena diangkat
    }
    refreshUI(); render();
  }

  function hitAt(raw) {
    const tol = HIT_PX / view.s;
    const h = hiddenSet();
    const ok = (e) => !h.has(e.layer) && Geom.hitTest(raw, e, tol);
    const rev = visibleEnts().slice().reverse();
    return rev.find((e) => e.type !== 'room' && e.type !== 'wall' && ok(e)) || rev.find((e) => e.type === 'wall' && ok(e))
      || rev.find((e) => e.type === 'room' && ok(e));
  }

  function onPenMove(raw, coalesced) {
    if (!draft) return onHover(raw);
    switch (draft.type) {
      case 'line': {
        const s = snapPoint(raw, draft.a); draft.b = s.pt; hover = s;
        if (Geom.dist(draft.a, draft.b) > 0) lastDir = angDeg(draft.a, draft.b);
        break;
      }
      case 'rect': { const s = snapPoint(raw); draft.b = s.pt; hover = s; break; }
      case 'circle': {
        const s = snapPoint(raw);
        let r = Geom.dist(draft.c, s.pt);
        if (s.kind === 'grid' || s.kind === null) r = settings.grid ? roundTo(Geom.dist(draft.c, raw), roundStep()) : Geom.dist(draft.c, raw);
        draft.r = r; hover = s; break;
      }
      case 'free': for (const p of coalesced) draft.pts.push(p); break;
      case 'erase':
        for (const p of coalesced) { eraseAlong(draft.last, p); draft.last = p; draft.trail.push(p); }
        if (draft.trail.length > 40) draft.trail.splice(0, draft.trail.length - 40);
        break;
      case 'move': {
        const s = snapPoint(raw, null, selIds);
        const dx = s.pt.x - draft.start.x, dy = s.pt.y - draft.start.y;
        if (dx || dy) {
          for (const [id, o] of draft.orig) { const i = idxById(id); if (i >= 0) doc.ents[i] = Geom.moveEnt(o, dx, dy); }
          entVer++;
          draft.moved = true;
        }
        hover = s; break;
      }
      case 'window': draft.b = raw; break;
      case 'bgmove':
        doc.bg.x = draft.orig.x + raw.x - draft.start.x;
        doc.bg.y = draft.orig.y + raw.y - draft.start.y;
        break;
      default: onHover(raw);
    }
    updateLive(); render();
  }

  function onPenUp(raw) {
    const px = (mm) => mm * view.s;
    if (draft && draft.type === 'erase') {
      const ids = draft.hits; draft = null;
      if (ids.size) {
        for (const id of ids) selIds.delete(id);
        if (!selIds.has(sel)) sel = null;
        commit(() => { doc.ents = doc.ents.filter((e) => !ids.has(e.id)); });
        toast(`${ids.size} objek dihapus`);
      }
      refreshUI(); render();
      return;
    }
    if (draft && draft.type === 'bgmove') {
      const moved = Object.assign({}, doc.bg);
      doc.bg = draft.orig; draft = null;
      commit(() => { doc.bg = moved; });
      return;
    }
    if (bgMode === 'cal') return bgCalTap(raw);
    if (draft && draft.type === 'xform') return xformTap(raw);
    if (draft && draft.type === 'offset') return offsetTap(raw);
    if ((tool === 'wall' || tool === 'room' || tool === 'col') && !onLevel()) { toast('Alat ini hanya di denah lantai — pilih denah di daftar bidang'); render(); return; }
    if (tool === 'pline' || tool === 'wall') return plineTap(raw);
    if (tool === 'room') return roomTap(raw);
    if (tool === 'col') return colTap(raw);
    if (tool === 'ucs') return ucsTap(raw);
    if (tool === 'arc') return arcTap(raw);
    if (tool === 'dim') return dimTap(raw);
    if (tool === 'measure') return measureTap(raw);
    if (tool === 'trim' || tool === 'extend') return trimExtendTap(raw);
    if (tool === 'erase') return;
    if (tool === 'text') { const s = snapPoint(raw); hover = null; openText(null, s.pt); render(); return; }
    const d = draft; draft = null;
    if (!d) { render(); return; }
    switch (d.type) {
      case 'line':
        if (px(Geom.dist(d.a, d.b)) >= MIN_PX) addEnt({ type: 'line', a: d.a, b: d.b });
        else { chain = d.a; toast('Titik awal dipasang — ketik panjang di kotak bawah'); }
        break;
      case 'rect': {
        const { a, b } = d;
        if (px(Math.abs(b.x - a.x)) >= MIN_PX && px(Math.abs(b.y - a.y)) >= MIN_PX)
          addEnt({ type: 'pline', closed: true, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] });
        break;
      }
      case 'circle':
        if (px(d.r) >= MIN_PX) addEnt({ type: 'circle', c: d.c, r: d.r });
        break;
      case 'free': finishFree(d.pts); break;
      case 'move': {
        if (d.moved) {
          const moved = [...d.orig.keys()].map((id) => Geom.clone(entById(id)));
          for (const [id, o] of d.orig) doc.ents[idxById(id)] = o;   // kembalikan agar undo menyimpan posisi lama
          commit(() => { for (const m of moved) doc.ents[idxById(m.id)] = m; });
        } else if (d.wasSel) {
          const e = entById(d.hitId);
          if (e && e.type === 'text') openText(e.id);
          else if (e && e.type === 'dim') editDimText(e.id);
          else if (e && e.type === 'room') renameRoom(e.id);
        }
        break;
      }
      case 'window': {
        if (Geom.dist(d.a, d.b) * view.s < 6) { clearSel(); break; }
        const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x);
        const y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y);
        const inside = (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
        const crossing = d.b.x < d.a.x;
        const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
        const tol = 1 / view.s;
        let n = 0;
        for (const e of visibleEnts()) {
          const pts = entPoints(e);
          const ok = crossing
            ? pts.some(inside) || corners.some((c, i) => Geom.segHitsEnt(c, corners[(i + 1) % 4], e, tol))
            : pts.every(inside);
          if (ok) { addSel(e.id); n++; }
        }
        toast(`${n} objek dipilih`);
        break;
      }
    }
    hover = null;
    refreshUI(); render();
  }

  // titik-titik representatif sebuah objek (untuk pilih kotak & zoom semua)
  function entPoints(e) {
    switch (e.type) {
      case 'line': return [e.a, e.b];
      case 'pline': return e.pts;
      case 'circle': return [0, 90, 180, 270].map((a) => Geom.polar(e.c, e.r, a));
      case 'arc': {
        const span = Geom.norm360(e.a1 - e.a0), out = [];
        for (let k = 0; k <= 8; k++) out.push(Geom.polar(e.c, e.r, e.a0 + span * k / 8));
        return out;
      }
      case 'text': return Geom.textCorners(e);
      case 'dim': return Geom.dimParts(e, doc.dimUnits).lines.flat();
      case 'wall': case 'room': return e.pts;
      case 'col': return Arch.colCorners(e);
      default: return [];
    }
  }

  // tingkat kelurusan tangan bebas (penggeser Lurus 0–100%)
  const straightened = (pts) => Geom.straighten(pts, settings.straight, { px: 1 / view.s, polar: settings.polar || settings.ortho, closePx: SNAP_PX });
  function finishFree(pts) {
    if (pts.length < 2) return;
    let len = 0; for (let i = 1; i < pts.length; i++) len += Geom.dist(pts[i - 1], pts[i]);
    if (len * view.s < MIN_PX) return;
    const circ = Geom.recognizeCircle(pts);
    if (circ) {
      const sn = settings.snap && Geom.findSnap(circ.c, visibleEnts().concat(refs()), SNAP_PX / view.s, null, hiddenSet());
      const c = sn ? sn.pt : circ.c;
      const r = settings.grid ? Math.max(roundStep(), roundTo(circ.r, roundStep())) : circ.r;
      addEnt({ type: 'circle', c, r }); toast('Lingkaran dikenali');
      return;
    }
    const r = straightened(pts);
    if (r.kind === 'line') {
      const a = snapPoint(r.a).pt;
      const b = snapPoint(r.b, a).pt;
      if (Geom.dist(a, b) * view.s >= MIN_PX) addEnt({ type: 'line', a, b });
      return;
    }
    addEnt({ type: 'pline', closed: r.closed, pts: r.pts });
  }

  function plineTap(raw) {
    const tolMm = SNAP_PX / view.s;
    if (!draft) {
      draft = { type: tool === 'wall' ? 'wall' : 'pline', pts: [snapPoint(raw).pt] };
    } else {
      const last = draft.pts[draft.pts.length - 1];
      const s = snapPoint(raw, last);
      if (Geom.dist(raw, last) <= tolMm) return finishPline(false);
      if (draft.pts.length >= 3 && Geom.dist(s.pt, draft.pts[0]) <= tolMm) return finishPline(true);
      lastDir = angDeg(last, s.pt);
      draft.pts.push(s.pt);
    }
    hover = null; updateLive(); refreshUI(); render();
  }
  function finishPline(closed) {
    const d = draft; draft = null;
    if (d && d.type === 'wall') return finishWall(d.pts, closed);
    if (d && d.type === 'pline' && d.pts.length >= 2) {
      if (d.pts.length === 2 && !closed) addEnt({ type: 'line', a: d.pts[0], b: d.pts[1] });
      else addEnt({ type: 'pline', closed, pts: d.pts });
    }
    refreshUI(); render();
  }

  // ---------- dinding / ruang / kolom ----------
  function finishWall(pts, closed) {
    if (pts.length >= 2) {
      const L = ensureLayer(L_WALL, 7);
      const others = doc.ents.filter((e) => e.type === 'wall' && e.layer === L.name && e.wp === doc.wp);
      const { wall, removed } = Arch.mergeWall({ type: 'wall', pts, closed: closed && pts.length >= 3, t: settings.wallT }, others, 1);
      prepEnt(wall, L.name);
      const rm = new Set(removed);
      commit(() => { doc.ents = doc.ents.filter((e) => !rm.has(e.id)); doc.ents.push(wall); });
      lastId = wall.id;
      if (removed.length) toast(wall.closed ? 'Dinding tersambung & tertutup' : 'Dinding tersambung');
    }
    refreshUI(); render();
  }
  // garis batas untuk deteksi ruang: sumbu dinding, garis, polyline (bukan as/dimensi/teks)
  function roomSegs() {
    const out = [];
    for (const e of visibleEnts()) {
      if (e.gen === 'gridas' || isAxisEnt(e)) continue;
      if (e.type === 'wall') out.push(...Arch.segsOf(e.pts, e.closed));
      else if (e.type === 'line') out.push([e.a, e.b]);
      else if (e.type === 'pline') out.push(...Arch.segsOf(e.pts, e.closed));
    }
    return out;
  }
  const areaTxt = (pts) => (Math.abs(Arch.area(pts)) / 1e6).toFixed(2) + ' m²';
  function roomTap(raw) {
    const pts = Arch.findRoom(raw, roomSegs(), 1);
    if (!pts) return toast('Tidak ada ruang tertutup di sini — pastikan dinding/garis saling bertemu');
    const same = doc.ents.find((e) => e.type === 'room' && e.wp === doc.wp && Math.abs(Arch.area(e.pts) - Arch.area(pts)) < 1 && Arch.inside(raw, e.pts));
    if (same) return renameRoom(same.id);
    const n = doc.ents.filter((e) => e.type === 'room').length + 1;
    const ans = prompt(`Nama ruang (luas ${areaTxt(pts)}):`, 'RUANG ' + n);
    if (ans == null) return;
    const name = ans.replace(/[\r\n\t]+/g, ' ').trim() || 'RUANG ' + n;
    ensureLayer(L_ROOM, 5);
    const e = prepEnt({ type: 'room', pts, name, lp: Arch.labelPoint(pts), h: settings.textH }, L_ROOM);
    commit(() => doc.ents.push(e));
    lastId = e.id;
    toast(`${name} · ${areaTxt(pts)}`);
  }
  function renameRoom(id) {
    const e = entById(id); if (!e) return;
    const ans = prompt(`Nama ruang (luas ${areaTxt(e.pts)}):`, e.name || '');
    if (ans == null) return;
    const name = ans.replace(/[\r\n\t]+/g, ' ').trim();
    if (!name) return toast('Nama kosong — tidak diubah');
    const i = idxById(id);
    commit(() => { doc.ents[i] = Object.assign(Geom.clone(e), { name }); });
  }
  function parseColSize(str) {
    const m = String(str || '').trim().toLowerCase().replace(/,/g, '.').match(/^(\d*\.?\d+)\s*(?:[x×*]\s*(\d*\.?\d+))?$/);
    if (!m) return null;
    const bx = parseFloat(m[1]), by = m[2] ? parseFloat(m[2]) : bx;
    return bx > 0 && by > 0 ? { bx, by } : null;
  }
  const colSizeTxt = () => `${settings.colBx}x${settings.colBy}`;
  const hasColAt = (c) => doc.ents.some((e) => e.type === 'col' && e.wp === doc.wp && Geom.dist(e.c, c) < 1);
  function colTap(raw) {
    const c = snapPoint(raw).pt;
    if (hasColAt(c)) return toast('Sudah ada kolom di titik ini');
    ensureLayer(L_COL, 4);
    const e = prepEnt({ type: 'col', c, bx: settings.colBx, by: settings.colBy, rot: 0 }, L_COL);
    commit(() => doc.ents.push(e));
    lastId = e.id; hover = null;
    toast(`Kolom ${colSizeTxt()}`);
  }
  function colsAtGrid(size) {
    const axes = visibleEnts().filter(isAxisEnt);
    if (axes.length < 2) return toast('Belum ada garis as (buat grid as dulu)');
    const pts = Arch.gridIntersections(axes, 1).filter((q) => !hasColAt(q));
    if (!pts.length) return toast('Semua perpotongan as sudah berkolom');
    ensureLayer(L_COL, 4);
    const ents = pts.map((c) => prepEnt({ type: 'col', c, bx: size.bx, by: size.by, rot: 0 }, L_COL));
    commit(() => doc.ents.push(...ents));
    toast(`${ents.length} kolom ${size.bx}x${size.by} dipasang`);
  }

  // ---------- bidang gambar: lantai & tampak ----------
  function setPlane(id, fit) {
    const pl = Space.plane(doc, id);
    if (!pl) return;
    const prev = curPlane();
    cancelDraft(true); clearSel(); chain = null; hover = null;
    views[doc.wp] = Object.assign({}, view);
    doc.wp = id; refsCache = null;
    saveDoc();
    if (views[id] && !fit) Object.assign(view, views[id]);
    else if (!(fit || !Space.isLevel(pl) || !Space.isLevel(prev))) { /* lantai → lantai: tampilan sama */ }
    else fitAll();
    toast(Space.label(pl));
    refreshUI(); render();
  }
  function ucsTap(raw) {
    if (!onLevel()) return toast('Pilih denah dulu di daftar bidang, lalu ketuk garis/as');
    const e = hitAt(raw);
    let a = null, b = null;
    if (e && e.type === 'line') { a = e.a; b = e.b; }
    else if (e && (e.type === 'wall' || e.type === 'pline')) {
      let best = Infinity;
      for (const [p, q] of Arch.segsOf(e.pts, e.closed)) { const d = Geom.segDist(raw, p, q); if (d < best) { best = d; a = p; b = q; } }
    }
    if (!a || Geom.dist(a, b) < 1) return toast('Ketuk garis as, garis, atau dinding di denah');
    const horiz = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    if ((horiz && a.x > b.x) || (!horiz && a.y > b.y)) [a, b] = [b, a];      // dibaca kiri → kanan
    const same = Space.elevs(doc).find((p) => Geom.dist(p.a, a) < 1 && Geom.dist(p.b, b) < 1);
    if (same) return setPlane(same.id, true);
    const lab = e.type === 'line' && Space.isAxis(e) ? Space.axisLabel(doc, e) : '';
    let name = lab ? `Tampak as ${lab}` : `Tampak ${Space.elevs(doc).length + 1}`;
    while (doc.planes.some((p) => p.name === name)) name += "'";
    const pl = { id: Space.newId(doc, 'elev'), kind: 'elev', name, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
    commit(() => doc.planes.push(pl));
    setPlane(pl.id, true);
  }

  function arcTap(raw) {
    const s = snapPoint(raw);
    if (!draft) draft = { type: 'arc', pts: [s.pt] };
    else {
      draft.pts.push(s.pt);
      if (draft.pts.length === 3) {
        const a = Geom.arcFrom3(...draft.pts);
        draft = null;
        if (a && a.r * view.s >= MIN_PX) addEnt({ type: 'arc', c: a.c, r: a.r, a0: a.a0, a1: a.a1 });
        else toast('Tiga titik segaris — busur dibatalkan');
      }
    }
    hover = null; refreshUI(); render();
  }

  // ---------- dimensi ----------
  function dimOffset(a, b, p) {
    const L = Geom.dist(a, b);
    if (L === 0) return 0;
    const n = { x: -(b.y - a.y) / L, y: (b.x - a.x) / L };
    const off = (p.x - a.x) * n.x + (p.y - a.y) * n.y;
    return settings.grid ? roundTo(off, roundStep()) : off;
  }
  function dimTap(raw) {
    if (!draft || draft.type !== 'dim') {
      draft = { type: 'dim', pts: [snapPoint(raw).pt] };
    } else if (draft.pts.length === 1) {
      const s = snapPoint(raw, draft.pts[0]);
      if (Geom.dist(s.pt, draft.pts[0]) * view.s < MIN_PX) return;
      draft.pts.push(s.pt);
    } else {
      const [a, b] = draft.pts;
      let off = dimOffset(a, b, raw);
      if (off === 0) off = settings.dimH * 2;
      draft = null;
      addEnt({ type: 'dim', a, b, off, h: settings.dimH, text: '' });
    }
    hover = null; refreshUI(); render();
  }
  function editDimText(id) {
    const e = entById(id); if (!e) return;
    const auto = Geom.dimLabel(Object.assign({}, e, { text: '' }), doc.dimUnits);
    const ans = prompt(`Teks dimensi (kosongkan = otomatis "${auto}"):`, e.text || '');
    if (ans == null) return;
    const i = idxById(id);
    commit(() => { doc.ents[i] = Object.assign(Geom.clone(e), { text: ans.replace(/[\r\n\t]+/g, ' ').trim() }); });
  }

  // ---------- penghapus ----------
  function eraseAlong(p, q) {
    const tol = HIT_PX / view.s;
    for (const e of visibleEnts()) {
      if (draft.hits.has(e.id)) continue;
      if (Geom.segHitsEnt(p, q, e, tol)) draft.hits.add(e.id);
    }
  }

  // ---------- trim / extend ----------
  function trimExtendTap(raw) {
    const e = hitAt(raw);
    if (!e) return toast('Ketuk tepat pada garis');
    const others = visibleEnts().filter((o) => o.id !== e.id);
    if (tool === 'trim') {
      const res = Edit.trimAt(e, raw, others);
      if (res == null) return toast('Objek ini tidak bisa di-trim');
      const i = idxById(e.id);
      commit(() => { doc.ents.splice(i, 1, ...res.map((r) => prepEnt(Object.assign(r, { layer: e.layer })))); });
      selIds.delete(e.id);
      toast(res.length ? 'Trim' : 'Tidak ada pemotong — objek dihapus');
    } else {
      const res = Edit.extendAt(e, raw, others);
      if (!res) return toast(e.type === 'line' ? 'Tidak ada objek di depan ujung garis' : 'Extend hanya untuk garis');
      const i = idxById(e.id);
      commit(() => { doc.ents[i] = res; });
      toast('Extend');
    }
  }

  // ---------- copy / pindah / rotate / mirror ----------
  const XF_LABEL = { copy: 'Copy', move: 'Pindah', rotate: 'Rotate', mirror: 'Mirror' };
  const XF_HINT = {
    copy: ['Copy: ketuk titik dasar.', 'Copy: ketuk tujuan (atau ketik jarak). Bisa berulang, tekan Selesai bila cukup.'],
    move: ['Pindah: ketuk titik dasar.', 'Pindah: ketuk tujuan (atau ketik jarak).'],
    rotate: ['Rotate: ketuk titik pusat putar.', 'Rotate: ketuk arah sudut, atau ketik sudut (derajat, berlawanan jarum jam).'],
    mirror: ['Mirror: ketuk titik pertama garis cermin.', 'Mirror: ketuk titik kedua garis cermin. Asli tetap ada.'],
  };
  function startXform(op) {
    if (!selIds.size) return;
    closePanels();
    draft = { type: 'xform', op, ids: [...selIds], pts: [], copies: 0 };
    hover = null; refreshUI(); render();
  }
  function xformResult(d, p) {
    const base = d.pts[0];
    const src = d.ids.map(entById).filter(Boolean);
    switch (d.op) {
      case 'copy': case 'move': return src.map((e) => Geom.moveEnt(e, p.x - base.x, p.y - base.y));
      case 'rotate': return src.map((e) => Edit.rotateEnt(e, base, p.ang));
      case 'mirror': return src.map((e) => Edit.mirrorEnt(e, base, p));
    }
    return [];
  }
  function xformTap(raw) {
    const d = draft;
    if (!d.pts.length) { d.pts.push(snapPoint(raw).pt); hover = null; refreshUI(); render(); return; }
    const s = snapPoint(raw, d.pts[0]).pt;
    if (d.op === 'rotate') return applyXform({ ang: constrainDir(d.pts[0], raw) });
    if (Geom.dist(s, d.pts[0]) * view.s < MIN_PX) return;
    applyXform(s);
  }
  function applyXform(p) {
    const d = draft;
    const res = xformResult(d, p);
    if (!res.length) { draft = null; refreshUI(); render(); return; }
    if (d.op === 'move' || d.op === 'rotate') {
      commit(() => { for (const r of res) doc.ents[idxById(r.id)] = r; });
      draft = null;
    } else {
      const added = res.map((r) => prepEnt(r, r.layer));
      commit(() => doc.ents.push(...added));
      if (d.op === 'copy') { d.copies++; toast(`${d.copies} salinan`); }
      else { draft = null; clearSel(); added.forEach((a) => addSel(a.id)); toast('Mirror selesai (asli tetap ada)'); }
    }
    hover = null; refreshUI(); render();
  }

  // ---------- offset ----------
  function startOffset() {
    const e = sel != null ? entById(sel) : null;
    if (!e || !['line', 'pline', 'circle', 'arc'].includes(e.type)) return toast('Offset untuk garis, polyline, lingkaran, busur');
    draft = { type: 'offset', id: e.id };
    hover = null; refreshUI(); render();
    setTimeout(() => { $('#cmdIn').value = toUnit(settings.offsetMm); }, 0);
  }
  function offsetTap(raw) {
    const d = parseLen($('#cmdIn').value);
    if (!d) return toast('Isi jarak offset di kotak bawah');
    settings.offsetMm = d; saveSettings();
    const e = entById(draft.id);
    const o = e && Edit.offsetEnt(e, d, raw);
    if (!o) return toast('Offset tidak bisa (jarak terlalu besar?)');
    prepEnt(o, e.layer);
    commit(() => doc.ents.push(o));
    draft = null; clearSel(); addSel(o.id);
    toast(`Offset ${fmtLen(d)}`);
    refreshUI(); render();
  }

  // ---------- input ketik (panjang / koordinat / sudut) ----------
  function cmdContext() {
    if (bgMode) return null;
    if (draft && draft.type === 'offset') return { label: 'Jarak offset', ph: toUnit(settings.offsetMm) };
    if (draft && draft.type === 'xform') {
      if (!draft.pts.length) return null;
      if (draft.op === 'rotate') return { label: 'Sudut °', ph: '90' };
      if (draft.op === 'mirror') return null;
      return { label: 'Jarak', ph: '4.5  /  @2,1' };
    }
    if (tool === 'pline' || tool === 'wall') return { label: draft && (draft.type === 'pline' || draft.type === 'wall') ? 'Panjang' : 'Titik x,y', ph: '4.5  /  4.5<30  /  @2,1' };
    if (tool === 'col') return { label: 'Ukuran kolom', ph: colSizeTxt() };
    if (tool === 'line' && !(draft && draft.type === 'line')) return { label: chain ? 'Panjang' : 'Titik x,y', ph: chain ? '4.5  /  4.5<30  /  @2,1' : '0,0' };
    return null;
  }
  function cmdAnchor() {
    if (draft && (draft.type === 'pline' || draft.type === 'wall')) return draft.pts[draft.pts.length - 1];
    if (draft && draft.type === 'xform') return draft.pts[0];
    if (tool === 'line') return chain;
    return null;
  }
  function cmdSubmit() {
    const inp = $('#cmdIn');
    const val = inp.value.trim();
    if (!val) return;
    if (draft && draft.type === 'offset') {
      const d = parseLen(val); if (!d) return toast('Jarak tidak valid');
      settings.offsetMm = d; saveSettings(); toast('Sekarang ketuk sisi offset');
      return;
    }
    if (tool === 'col' && !draft) {
      const sz = parseColSize(val);
      if (!sz) return toast('Format ukuran: 300x300 (mm)');
      settings.colBx = sz.bx; settings.colBy = sz.by; saveSettings();
      inp.value = ''; refreshUI();
      return toast(`Ukuran kolom ${colSizeTxt()} — ketuk letak kolom`);
    }
    if (draft && draft.type === 'xform' && draft.op === 'rotate') {
      const a = parseFloat(val.replace(',', '.'));
      if (!isFinite(a)) return toast('Sudut tidak valid');
      inp.value = '';
      return applyXform({ ang: a });
    }
    const anchor = cmdAnchor();
    const p = parseCmdPoint(val, anchor);
    if (!p) return toast(anchor ? 'Format: 4.5  |  4.5<30  |  @2,1  |  x,y' : 'Ketuk titik awal dulu, atau ketik x,y');
    inp.value = '';
    if (draft && draft.type === 'xform') return applyXform(p);
    if (tool === 'wall' && !onLevel()) return toast('Dinding hanya di denah lantai');
    if (tool === 'pline' || tool === 'wall') {
      const dt = tool === 'wall' ? 'wall' : 'pline';
      if (!draft || draft.type !== dt) draft = { type: dt, pts: [p] };
      else { lastDir = angDeg(anchor, p); draft.pts.push(p); }
      refreshUI(); render(); return;
    }
    if (tool === 'line') {
      if (!anchor) { chain = p; toast('Titik awal dipasang'); refreshUI(); render(); return; }
      if (Geom.dist(anchor, p) === 0) return;
      lastDir = angDeg(anchor, p);
      addEnt({ type: 'line', a: anchor, b: p });
    }
  }

  function onHover(raw) {
    let from = null;
    if (draft && (draft.type === 'pline' || draft.type === 'wall')) from = draft.pts[draft.pts.length - 1];
    if (draft && draft.type === 'dim' && draft.pts.length === 1) from = draft.pts[0];
    if (draft && draft.type === 'xform' && draft.pts.length) from = draft.pts[0];
    if (!draft && tool === 'line' && chain) from = chain;
    if ((draft && draft.type === 'dim' && draft.pts.length === 2) || (draft && draft.type === 'offset') || bgMode === 'cal') {
      hover = { pt: raw, kind: null, raw }; updateCoord(raw); render(); return;
    }
    if (!draft && (tool === 'select' || tool === 'erase' || tool === 'trim' || tool === 'extend' || tool === 'room')) hover = null;
    else {
      hover = snapPoint(raw, from);
    }
    if (hover) hover.raw = raw;
    if (from && hover && Geom.dist(from, hover.pt) > 0) lastDir = constrainDir(from, raw);
    updateCoord(raw);
    updateLive(); render();
  }

  // ---------- input pointer ----------
  const touches = new Map();
  let penId = null, mousePan = null, gest = null, tapSess = null;

  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur && document.activeElement.id !== 'cmdIn') document.activeElement.blur();
    closePanels(true);
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    if (e.pointerType === 'touch') return touchDown(e);
    if (mode3d) { penId = e.pointerId; orbitLast = evPoint(e); return; }
    if (e.pointerType === 'mouse' && e.button === 1) { mousePan = evPoint(e); return; }
    if (e.pointerType === 'mouse' && e.button === 2) { finishDraftOrCancel(); return; }
    // tombol samping S Pen (button 2 / buttons&2) atau ujung penghapus (button 5 / buttons&32)
    const penButton = e.pointerType === 'pen' && (e.button === 2 || e.button === 5 || (e.buttons & 34) !== 0);
    if (e.button !== 0 && !penButton) return;
    penId = e.pointerId;
    tapSess = null; gest = null;
    const p = evPoint(e);
    onPenDown(toWorld(p.x, p.y), tool === 'erase' || penButton);
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return touchMove(e);
    const p = evPoint(e);
    if (mode3d) {
      if (e.pointerId === penId && orbitLast) { orbit3d(p.x - orbitLast.x, p.y - orbitLast.y); orbitLast = p; }
      return;
    }
    if (mousePan) {
      view.ox += p.x - mousePan.x; view.oy += p.y - mousePan.y; mousePan = p; render(); return;
    }
    const raw = toWorld(p.x, p.y);
    updateCoord(raw);
    if (e.pointerId === penId) {
      const list = (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).map((ce) => { const q = evPoint(ce); return toWorld(q.x, q.y); });
      onPenMove(raw, list.length ? list : [raw]);
    } else onHover(raw);
  });
  const penEnd = (e) => {
    if (e.pointerType === 'touch') return touchUp(e);
    if (mousePan) { mousePan = null; return; }
    if (mode3d) { if (e.pointerId === penId) { penId = null; orbitLast = null; } return; }
    if (e.pointerId !== penId) return;
    penId = null;
    const p = evPoint(e);
    if (e.type === 'pointercancel') { cancelDraft(); return; }
    onPenUp(toWorld(p.x, p.y));
  };
  cv.addEventListener('pointerup', penEnd);
  cv.addEventListener('pointercancel', penEnd);
  cv.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && penId == null) { hover = null; render(); } });

  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (mode3d) return zoom3d(evPoint(e), Math.pow(1.0015, -e.deltaY));
    zoomAt(evPoint(e), Math.pow(1.0015, -e.deltaY));
  }, { passive: false });

  function zoomAt(p, k) {
    const w = toWorld(p.x, p.y);
    view.s = Math.min(50, Math.max(1e-4, view.s * k));
    view.ox = p.x - w.x * view.s;
    view.oy = p.y + w.y * view.s;
    render();
  }

  function touchDown(e) {
    const p = evPoint(e);
    touches.set(e.pointerId, p);
    if (penId != null) return;                       // telapak tangan saat menulis
    if (!tapSess) tapSess = { t0: performance.now(), max: 0, moved: false, start: new Map() };
    tapSess.start.set(e.pointerId, p);
    tapSess.max = Math.max(tapSess.max, touches.size);
    gest = null;
  }
  function touchMove(e) {
    if (!touches.has(e.pointerId)) return;
    const p = evPoint(e);
    touches.set(e.pointerId, p);
    if (penId != null) return;
    if (tapSess) {
      const s = tapSess.start.get(e.pointerId);
      if (s && Math.hypot(p.x - s.x, p.y - s.y) > 12) tapSess.moved = true;
    }
    if (touches.size < 2) {
      if (mode3d && tapSess && tapSess.moved && tapSess.max === 1) {
        if (orbitLast) orbit3d(p.x - orbitLast.x, p.y - orbitLast.y);
        orbitLast = p;
      }
      return;
    }
    const [a, b] = [...touches.values()];
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    if (mode3d && gest && tapSess && tapSess.moved) {
      const k = d / gest.d;
      cam.ox = c.x - (gest.c.x - cam.ox) * k; cam.oy = c.y - (gest.c.y - cam.oy) * k; cam.s *= k;
      render();
    } else if (gest && tapSess && tapSess.moved) {
      const w = toWorld(gest.c.x, gest.c.y);
      view.s = Math.min(50, Math.max(1e-4, view.s * d / gest.d));
      view.ox = c.x - w.x * view.s;
      view.oy = c.y + w.y * view.s;
      render();
    }
    gest = { c, d };
  }
  function touchUp(e) {
    touches.delete(e.pointerId);
    if (mode3d) orbitLast = null;
    gest = null;
    if (touches.size > 0 || !tapSess) return;
    const s = tapSess; tapSess = null;
    if (penId != null || s.moved || performance.now() - s.t0 > 350) return;
    if (s.max === 2) undo();
    else if (s.max === 3) redo();
  }

  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'Escape') { cancelDraft(); clearSel(); refreshUI(); render(); }
    else if (e.key === 'Enter') finishDraftOrCancel();
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSel();
  });

  function cancelDraft(silent) {
    if (draft && draft.type === 'move') for (const [id, o] of draft.orig) { const i = idxById(id); if (i >= 0) doc.ents[i] = o; }
    if (draft && draft.type === 'bgmove') doc.bg = draft.orig;
    draft = null; bgMode = null; hover = null;
    if (!silent) { refreshUI(); render(); }
  }
  function finishDraftOrCancel() {
    if (draft && (draft.type === 'pline' || draft.type === 'wall')) finishPline(false);
    else cancelDraft();
  }

  // ---------- foto latar ----------
  const idb = {
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('sketchdxf', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('kv');
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
    },
    async op(mode, fn, ms = 4000) {
      const work = (async () => {
        const db = await this.open();
        return new Promise((res, rej) => {
          const tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'));
          // tulis: baru selesai setelah transaksi tersimpan (complete), bukan sekadar request sukses
          req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error);
        });
      })();
      // jangan sampai aplikasi tertahan bila penyimpanan browser tidak merespons
      return Promise.race([work, new Promise((_, rej) => setTimeout(() => rej(new Error('idb timeout')), ms))]);
    },
    get(k, ms) { return this.op('readonly', (s) => s.get(k), ms); },
    set(k, v, ms) { return this.op('readwrite', (s) => s.put(v, k), ms); },
    del(k) { return this.op('readwrite', (s) => s.delete(k)); },
  };
  function loadImage(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
  }
  async function setPhotoFile(file) {
    try {
      const url = URL.createObjectURL(file);
      const im = await loadImage(url);
      URL.revokeObjectURL(url);
      const k = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.85);
      bgImg = await loadImage(data);
      try { await idb.set(bkey(curTab), data); } catch (_) { toast('Foto tidak bisa disimpan permanen di browser ini'); }
      const wMm = (W * 0.8) / view.s, hMm = wMm * c.height / c.width;
      const ctr = toWorld(W / 2, H / 2);
      commit(() => { doc.bg = { x: ctr.x - wMm / 2, y: ctr.y - hMm / 2, w: wMm, h: hMm, rot: 0, opacity: 0.6, visible: true }; });
      toast('Foto dipasang — lanjutkan dengan Skala (2 titik)');
      refreshPhotoPanel();
    } catch (err) {
      toast('Gagal membuka foto');
    }
  }
  async function restorePhoto() {
    if (!doc.bg) return;
    const id = curTab;
    try { const data = await idb.get(bkey(id)); if (data && id === curTab) { bgImg = await loadImage(data); render(); } } catch (_) {}
  }
  function bgCalTap(raw) {
    if (!draft || draft.type !== 'bgcal') { draft = { type: 'bgcal', pts: [raw] }; refreshUI(); render(); return; }
    const [p1] = draft.pts, p2 = raw;
    const d = Geom.dist(p1, p2);
    if (d * view.s < 10) return;
    draft.pts.push(p2); render();
    const ans = prompt(`Ukuran sebenarnya antara 2 titik itu (${unitLabel()}). Sekarang terbaca ${fmtLen(d)}:`, '');
    const L = ans == null ? null : parseLen(ans);
    if (!L) { draft = null; bgMode = null; refreshUI(); render(); if (ans != null) toast('Ukuran tidak valid'); return; }
    const a = angDeg(p1, p2);
    const target = Math.round(a / 90) * 90;
    const straighten = Math.abs(a - target) > 0.2 && confirm(`Luruskan foto supaya garis itu tepat ${((target % 180) + 180) % 180 === 0 ? 'horizontal' : 'vertikal'}? (miring ${(a - target).toFixed(1)}°)`);
    const k = L / d, dRot = straighten ? target - a : 0;
    const b = doc.bg;
    const anchor = Edit.rotPt({ x: p1.x + (b.x - p1.x) * k, y: p1.y + (b.y - p1.y) * k }, p1, dRot);
    commit(() => { doc.bg = Object.assign({}, b, { x: anchor.x, y: anchor.y, w: b.w * k, h: b.h * k, rot: Geom.norm360((b.rot || 0) + dRot) }); });
    draft = null; bgMode = null;
    toast(`Skala foto diatur (×${k.toFixed(3)})`);
    refreshUI(); render();
  }
  function refreshPhotoPanel() {
    const has = !!(doc.bg && bgImg);
    ['#phCal', '#phMove', '#phToggle', '#phDel', '#phOp'].forEach((s) => { $(s).disabled = !has; });
    $('#phToggle').textContent = doc.bg && doc.bg.visible === false ? 'Tampilkan' : 'Sembunyikan';
    if (doc.bg) $('#phOp').value = doc.bg.opacity;
  }

  // ---------- 3D ----------
  const scene = () => scene3d || (scene3d = View3D.scene(doc, hiddenSet(), (ln) => layerHex(layerOf(ln))));
  function set3d(on) {
    if (on === mode3d) return;
    cancelDraft(true); clearSel(); closePanels(); chain = null; hover = null;
    mode3d = on;
    if (on && !cam) { cam = View3D.preset('iso'); View3D.fit(scene(), cam, W, H); }
    refreshUI(); render();
  }
  function orbit3d(dx, dy) { View3D.orbit(cam, -dx * 0.4, dy * 0.4, W, H); render(); }
  function zoom3d(p, k) { cam.ox = p.x - (p.x - cam.ox) * k; cam.oy = p.y - (p.y - cam.oy) * k; cam.s *= k; render(); }

  // ---------- render ----------
  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = cv.getBoundingClientRect();
    const first = W === 0;
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    if (first) { view.oy = H - 60; if (doc.ents.length) fitAll(); }
    render();
  }
  window.addEventListener('resize', resize);

  let raf = 0;
  function render() { if (!raf) raf = requestAnimationFrame(draw); }

  function setLtype(L) {
    const t = L && L.ltype && DXF.LTYPES[L.ltype];
    if (!t || !t.pat.length) { ctx.setLineDash([]); return; }
    const px = t.pat.map((v) => Math.max(1.5, Math.abs(v) * view.s));
    const total = t.pat.reduce((s, v) => s + Math.abs(v), 0) * view.s;
    ctx.setLineDash(total < 10 ? [] : px);
  }

  // ---------- lapisan gambar (cache) ----------
  // Gambar diam dirender sekali ke kanvas tersembunyi; gerakan pena (snap, pratinjau) hanya menempelkannya lalu
  // menggambar pilihan/pratinjau di atasnya. Saat geser/zoom gambar besar: kanvas cache ditransformasi dulu,
  // dirender ulang tajam setelah tampilan diam 150 ms.
  let base = null, baseCtx = null, baseKey = '', baseVk = '', baseView = null, baseMs = 0, settleT = null;
  function sceneKey() {
    const er = draft && draft.type === 'erase' ? draft.hits.size : 0;
    return [entVer, doc.ents.length, doc.wp, doc.gridMm, doc.dimUnits, settings.units, er, bgImg ? 1 : 0, doc.bg ? JSON.stringify(doc.bg) : '',
      doc.layers.map((l) => l.name + ':' + l.color + ':' + (l.tc == null ? '' : l.tc) + ':' + (l.ltype || '') + ':' + (l.visible !== false)).join('|'),
      W, H, dpr].join('#');
  }
  function draw() {
    raf = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (mode3d) { View3D.draw(ctx, scene(), cam, W, H); return; }
    if (!base || base.width !== cv.width || base.height !== cv.height) {
      base = document.createElement('canvas'); base.width = cv.width; base.height = cv.height; baseCtx = base.getContext('2d'); baseKey = '';
    }
    const key = sceneKey(), vk = view.ox + ',' + view.oy + ',' + view.s;
    if (key === baseKey && vk === baseVk) blitBase();
    else if (key === baseKey && baseMs > 25 && baseView) {
      // hanya tampilan yang berubah pada gambar berat: pratinjau cepat dari cache, render tajam setelah diam
      const k = view.s / baseView.s;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1b1f25'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (view.ox - baseView.ox * k), dpr * (view.oy - baseView.oy * k));
      ctx.drawImage(base, 0, 0, base.width / dpr, base.height / dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      clearTimeout(settleT); settleT = setTimeout(() => { baseKey = ''; render(); }, 150);
    } else {
      const t0 = performance.now();
      ctx = baseCtx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      try { drawScene(); } finally { ctx = mainCtx; }
      baseMs = performance.now() - t0; baseKey = key; baseVk = vk; baseView = Object.assign({}, view);
      blitBase();
    }
    drawOverlay();
  }
  function blitBase() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(base, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  function drawScene() {
    ctx.fillStyle = '#1b1f25';
    ctx.fillRect(0, 0, W, H);
    drawGrid();
    drawPhoto();
    const h = hiddenSet();
    const fade = (e) => { ctx.globalAlpha = draft && draft.type === 'erase' && draft.hits.has(e.id) ? 0.25 : 1; };
    const vis = visibleEnts();
    drawRefs();
    for (const e of vis) if (e.type === 'room') { fade(e); drawRoom(e, ACI.of(e, layerOf(e.layer))); }
    drawWalls(vis.filter((e) => e.type === 'wall'), fade);
    ctx.globalAlpha = 1;
    // objek di luar layar dilewati; garis/polyline/lingkaran/busur dikumpulkan per (warna, jenis garis, transparansi)
    // lalu di-stroke sekali — jauh lebih cepat untuk gambar besar
    const LM = new Map(doc.layers.map((l) => [l.name, l]));
    const m = 2 / view.s, tl = toWorld(0, 0), br = toWorld(W, H);
    const X0 = tl.x - m, X1 = br.x + m, Y0 = br.y - m, Y1 = tl.y + m, px1 = 1 / view.s;
    const groups = new Map();
    const group = (col, L, alpha) => {
      const k = col + '|' + (L.ltype || '') + '|' + alpha;
      let g = groups.get(k);
      if (!g) groups.set(k, g = { col, L, alpha, ents: [], dots: [], ticks: [] });
      return g;
    };
    for (const e of vis) {
      if (e.type === 'room' || e.type === 'wall') continue;
      const b = entBB(e);
      if (b[2] < X0 || b[0] > X1 || b[3] < Y0 || b[1] > Y1) continue;
      const L = LM.get(e.layer) || doc.layers[0];
      const col = ACI.of(e, L);
      const alpha = draft && draft.type === 'erase' && draft.hits.has(e.id) ? 0.25 : 1;
      const tiny = b[2] - b[0] < px1 && b[3] - b[1] < px1;
      if (e.type === 'text') {
        const hp = e.h * view.s;
        if (hp >= 3) { ctx.globalAlpha = alpha; drawText(e, col); ctx.globalAlpha = 1; }
        else if (hp >= 0.4) group(col, L, alpha).ticks.push(e);   // teks sangat kecil: garis tipis selebar teks
        continue;
      }
      if (tiny && e.type !== 'col') { group(col, L, alpha).dots.push(b); continue; }
      if (e.type === 'dim') { ctx.globalAlpha = alpha; drawDim(e, col); ctx.globalAlpha = 1; continue; }
      if (e.type === 'col') { ctx.globalAlpha = alpha; drawCol(e, col); ctx.globalAlpha = 1; continue; }
      group(col, L, alpha).ents.push(e);
    }
    // sambungan/ujung bulat mahal untuk ratusan ribu titik; pada tebal 1,6 px tidak terlihat bedanya
    ctx.lineJoin = 'bevel'; ctx.lineCap = 'butt';
    for (const g of groups.values()) {
      ctx.globalAlpha = g.alpha; ctx.strokeStyle = g.col;
      if (g.ents.length) {
        setLtype(g.L); ctx.lineWidth = 1.6; ctx.beginPath();
        for (const e of g.ents) tracePath(e, true);
        ctx.stroke(); ctx.setLineDash([]);
      }
      if (g.dots.length || g.ticks.length) {
        ctx.lineWidth = 1.2; ctx.beginPath();
        for (const b of g.dots) { const s0 = toScreen({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 }); ctx.moveTo(s0.x - 0.6, s0.y); ctx.lineTo(s0.x + 0.6, s0.y); }
        for (const e of g.ticks) { const k = Geom.textCorners(e), a = toScreen(k[0]), c = toScreen(k[1]); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); }
        ctx.save(); ctx.globalAlpha *= 0.6; ctx.stroke(); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawOverlay() {
    const h = hiddenSet();
    for (const id of selIds) {
      const e = entById(id);
      if (!e || h.has(e.layer)) continue;
      ctx.setLineDash([8, 5]);
      if (e.type === 'text') { drawText(e, '#ffa62b'); strokeEnt({ type: 'pline', closed: true, pts: Geom.textCorners(e) }, '#ffa62b', 1.5); }
      else if (e.type === 'room') { ctx.setLineDash([]); drawRoom(e, '#ffa62b', true); }
      else if (e.type === 'dim') { ctx.setLineDash([]); drawDim(e, '#ffa62b', 2.5); }
      else strokeEnt(e, '#ffa62b', 3);
      ctx.setLineDash([]);
      if (selIds.size <= 20) grips(e);
    }
    drawDraft();
    drawSnapMarker();
  }

  // rujukan samar bidang aktif
  function drawRefs() {
    const R = refs();
    if (!R.length) return;
    const pl = curPlane();
    ctx.save();
    if (Space.isLevel(pl)) {
      drawWalls(R.filter((e) => e.type === 'wall'), () => { ctx.globalAlpha = 0.28; });
      ctx.globalAlpha = 0.3;
      for (const e of R) if (e.type === 'col') drawCol(e, '#9aa3ad');
    } else {
      ctx.font = '600 12px system-ui, sans-serif';
      for (const e of R) {
        if (e.ref === 'level' || e.ref === 'axis') {
          ctx.globalAlpha = 0.55;
          ctx.setLineDash(e.ref === 'axis' ? [12, 4, 2, 4] : [6, 4]);
          strokeEnt(e, e.ref === 'axis' ? ACI.hex(1) : '#9aa3ad', 1);
          ctx.setLineDash([]);
          ctx.globalAlpha = 0.9; ctx.fillStyle = e.ref === 'axis' ? '#ff8a80' : '#c7c7cc';
          if (e.ref === 'level') {
            const s0 = toScreen(e.a);
            ctx.fillText(`${e.label}  ${e.a.y >= 0 ? '+' : '−'}${(Math.abs(e.a.y) / 1000).toFixed(2)}`, Math.max(4, s0.x + 4), s0.y - 5);
          } else if (e.label) {
            const s1 = toScreen(e.b);
            ctx.fillText(e.label, s1.x - 4, Math.max(14, s1.y + 14));
          }
        } else {
          ctx.globalAlpha = 0.45;
          pathEnt(e); ctx.fillStyle = e.ghost === 'col' ? '#9aa3ad40' : '#9aa3ad1c'; ctx.fill();
          strokeEnt(e, '#9aa3ad', 1.2);
        }
      }
    }
    ctx.restore();
  }

  function drawPhoto() {
    const b = doc.bg;
    if (!b || !bgImg || b.visible === false) return;
    const s = toScreen({ x: b.x, y: b.y });
    ctx.save();
    ctx.globalAlpha = b.opacity == null ? 0.6 : b.opacity;
    ctx.translate(s.x, s.y);
    ctx.rotate(-(b.rot || 0) * Math.PI / 180);
    ctx.drawImage(bgImg, 0, -b.h * view.s, b.w * view.s, b.h * view.s);
    ctx.restore();
  }

  function drawGrid() {
    const minor = minorStep();
    const major = doc.gridMm >= minor * 2 ? doc.gridMm : minor * 5;
    const tl = toWorld(0, 0), br = toWorld(W, H);
    const lines = (step, color) => {
      ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = Math.ceil(tl.x / step) * step; x <= br.x; x += step) {
        const sx = Math.round(x * view.s + view.ox) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, H);
      }
      for (let y = Math.ceil(br.y / step) * step; y <= tl.y; y += step) {
        const sy = Math.round(view.oy - y * view.s) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(W, sy);
      }
      ctx.stroke();
    };
    lines(minor, '#232831');
    if (major * view.s >= 24) lines(major, '#2e3541');
    const o = toScreen({ x: 0, y: 0 });
    ctx.strokeStyle = '#4a2a2e'; ctx.beginPath(); ctx.moveTo(0, o.y + 0.5); ctx.lineTo(W, o.y + 0.5); ctx.stroke();
    ctx.strokeStyle = '#2a4a32'; ctx.beginPath(); ctx.moveTo(o.x + 0.5, 0); ctx.lineTo(o.x + 0.5, H); ctx.stroke();
  }

  function pathEnt(e) { ctx.beginPath(); tracePath(e, false); }
  // lintasan objek ke path aktif (tanpa beginPath, bisa digabung banyak objek). thin: titik polyline yang
  // jaraknya < 0,7 px dilewati (gambar besar saat zoom jauh)
  function tracePath(e, thin) {
    switch (e.type) {
      case 'line': { const a = toScreen(e.a), b = toScreen(e.b); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); break; }
      case 'pline': {
        const n = e.pts.length;
        let lx = 0, ly = 0;
        for (let i = 0; i < n; i++) {
          const p = e.pts[i], x = p.x * view.s + view.ox, y = view.oy - p.y * view.s;
          if (!i) { ctx.moveTo(x, y); lx = x; ly = y; continue; }
          if (thin && i < n - 1 && Math.abs(x - lx) < 0.7 && Math.abs(y - ly) < 0.7) continue;
          ctx.lineTo(x, y); lx = x; ly = y;
        }
        if (e.closed) ctx.closePath();
        break;
      }
      case 'circle': { const c = toScreen(e.c), r = e.r * view.s; ctx.moveTo(c.x + r, c.y); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); break; }
      case 'wall': case 'room': case 'col': {
        const pts = e.type === 'col' ? Arch.colCorners(e) : e.pts;
        pts.forEach((p, i) => { const s = toScreen(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
        if (e.closed || e.type !== 'wall') ctx.closePath();
        break;
      }
      case 'arc': {
        const c = toScreen(e.c), r = e.r * view.s, a0 = -e.a0 * Math.PI / 180;
        ctx.moveTo(c.x + r * Math.cos(a0), c.y + r * Math.sin(a0));
        ctx.arc(c.x, c.y, r, a0, -e.a1 * Math.PI / 180, true);
        break;
      }
    }
  }
  function strokeEnt(e, color, w) {
    if (e.type === 'text') return drawText(e, color);
    if (e.type === 'dim') return drawDim(e, color, w);
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    pathEnt(e); ctx.stroke();
  }
  function drawText(e, color) {
    const px = e.h * view.s;
    if (px < 1.5) return;
    const s = toScreen(e.p);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(-(e.rot || 0) * Math.PI / 180);
    ctx.fillStyle = color;
    ctx.textAlign = e.align === 'mc' ? 'center' : 'left';
    ctx.textBaseline = e.align === 'mc' ? 'middle' : 'alphabetic';
    ctx.font = `${px / 0.72}px Arial, Helvetica, sans-serif`;   // tinggi huruf kapital ≈ 0.72 × font-size
    ctx.fillText(e.text, 0, e.align === 'mc' ? px * 0.05 : 0);
    ctx.restore();
  }
  // dinding: isi tipis + garis muka (pertemuan T dirapikan oleh Arch.wallFaces)
  function drawWalls(walls, fade) {
    if (!walls.length) return;
    for (const w of walls) {
      fade(w);
      const col = ACI.of(w, layerOf(w.layer));
      ctx.save(); ctx.globalAlpha *= 0.16; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, w.t * view.s);
      ctx.lineJoin = 'miter'; ctx.lineCap = 'butt'; pathEnt(w); ctx.stroke(); ctx.restore();
    }
    const byId = new Map(walls.map((w) => [w.id, w]));
    let faces = [];
    try { faces = Arch.wallFaces(walls, 1); } catch (_) { faces = []; }
    ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (const f of faces) {
      const w = byId.get(f.wallId); if (!w) continue;
      fade(w);
      ctx.strokeStyle = ACI.of(w, layerOf(w.layer));
      const a = toScreen(f.a), b = toScreen(f.b);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function drawCol(e, col) {
    ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 1.2;
    pathEnt(e); ctx.save(); ctx.globalAlpha *= 0.55; ctx.fill(); ctx.restore(); ctx.stroke();
    const c = toScreen(e.c);
    ctx.beginPath(); ctx.moveTo(c.x - 3, c.y); ctx.lineTo(c.x + 3, c.y); ctx.moveTo(c.x, c.y - 3); ctx.lineTo(c.x, c.y + 3); ctx.stroke();
  }
  function drawRoom(e, col, selected) {
    pathEnt(e);
    if (!selected) { ctx.save(); ctx.globalAlpha *= 0.08; ctx.fillStyle = col; ctx.fill(); ctx.restore(); }
    else { ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.setLineDash([8, 5]); ctx.stroke(); ctx.setLineDash([]); }
    const th = e.h || 250;
    const lp = e.lp || Arch.labelPoint(e.pts);
    drawText({ p: lp, text: e.name || '', h: th, rot: 0, align: 'mc' }, col);
    drawText({ p: { x: lp.x, y: lp.y - 1.6 * th }, text: areaTxt(e.pts), h: th * 0.7, rot: 0, align: 'mc' }, col);
  }
  function drawDim(e, color, w = 1.2) {
    const parts = Geom.dimParts(e, doc.dimUnits);
    ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'butt';
    ctx.beginPath();
    for (const [a, b] of parts.lines) { const p = toScreen(a), q = toScreen(b); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
    ctx.stroke();
    const t = parts.text;
    if (!t || t.h * view.s < 1.5) return;
    const s = toScreen(t.p);
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(-t.rot * Math.PI / 180);
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `${t.h * view.s / 0.72}px Arial, Helvetica, sans-serif`;
    ctx.fillText(t.value, 0, 0);
    ctx.restore();
  }
  function grips(e) {
    const pts = e.type === 'line' || e.type === 'dim' ? [e.a, e.b] : (e.type === 'pline' || e.type === 'wall' || e.type === 'room') ? e.pts : e.type === 'text' ? [e.p] : [e.c];
    ctx.fillStyle = '#2f6fdb';
    for (const p of pts) { const s = toScreen(p); ctx.fillRect(s.x - 4, s.y - 4, 8, 8); }
  }

  function drawDraft() {
    const col = layerHex(layerOf(doc.cur));
    const d = draft;
    let tip = null;
    const dashed = (a, b, c = '#888', w = 1) => { ctx.setLineDash([6, 4]); strokeEnt({ type: 'line', a, b }, c, w); ctx.setLineDash([]); };
    if (!d) {
      if (tool === 'col' && hover && hover.pt) {
        ctx.setLineDash([5, 4]);
        strokeEnt({ type: 'col', c: hover.pt, bx: settings.colBx, by: settings.colBy, rot: 0 }, ACI.hex(4), 1.4);
        ctx.setLineDash([]);
      }
      if (tool === 'line' && chain) {
        dot(chain, '#30d158');
        if (hover && hover.pt) { dashed(chain, hover.pt, col, 1.2); tip = { at: hover.pt, text: `${fmtLen(Geom.dist(chain, hover.pt))}  ${angleTxt(chain, hover.pt)}` }; }
      }
      if (tip) label(tip.at, tip.text);
      return;
    }
    switch (d.type) {
      case 'line':
        strokeEnt({ type: 'line', a: d.a, b: d.b }, col, 1.6);
        tip = { at: d.b, text: `${fmtLen(Geom.dist(d.a, d.b))}  ${angleTxt(d.a, d.b)}` };
        break;
      case 'rect': {
        const { a, b } = d;
        strokeEnt({ type: 'pline', closed: true, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, col, 1.6);
        tip = { at: b, text: `${fmtLen(Math.abs(b.x - a.x))} × ${fmtLen(Math.abs(b.y - a.y))}` };
        break;
      }
      case 'circle':
        strokeEnt({ type: 'circle', c: d.c, r: d.r }, col, 1.6);
        dashed(d.c, { x: d.c.x + d.r, y: d.c.y });
        tip = { at: { x: d.c.x + d.r, y: d.c.y }, text: `R ${fmtLen(d.r)}` };
        break;
      case 'free': {
        ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath();
        d.pts.forEach((p, i) => { const s = toScreen(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
        if (settings.straight > 0) ctx.globalAlpha = 0.35;
        ctx.stroke(); ctx.globalAlpha = 1;
        // pratinjau hasil kelurusan
        const pv = settings.straight > 0 && d.pts.length > 1 ? straightened(d.pts) : null;
        if (pv) {
          ctx.setLineDash([8, 5]);
          if (pv.kind === 'line') strokeEnt({ type: 'line', a: pv.a, b: pv.b }, col, 1.8);
          else strokeEnt({ type: 'pline', closed: pv.closed, pts: pv.pts }, col, 1.8);
          ctx.setLineDash([]);
        }
        break;
      }
      case 'pline': {
        strokeEnt({ type: 'pline', closed: false, pts: d.pts }, col, 1.6);
        const last = d.pts[d.pts.length - 1];
        if (hover) {
          dashed(last, hover.pt, col, 1.2);
          tip = { at: hover.pt, text: `${fmtLen(Geom.dist(last, hover.pt))}  ${angleTxt(last, hover.pt)}` };
        }
        dot(d.pts[0], '#30d158');
        break;
      }
      case 'wall': {
        const pts = hover && hover.pt ? d.pts.concat([hover.pt]) : d.pts;
        if (pts.length >= 2) {
          ctx.globalAlpha = 0.7; drawWalls([{ type: 'wall', id: -1, layer: L_WALL, pts, closed: false, t: settings.wallT }], () => { ctx.globalAlpha = 0.7; });
          ctx.globalAlpha = 1;
        }
        ctx.setLineDash([6, 4]); strokeEnt({ type: 'pline', closed: false, pts }, '#888', 1); ctx.setLineDash([]);
        const last = d.pts[d.pts.length - 1];
        if (hover) tip = { at: hover.pt, text: `${fmtLen(Geom.dist(last, hover.pt))}  ${angleTxt(last, hover.pt)}  t=${settings.wallT}` };
        dot(d.pts[0], '#30d158');
        break;
      }
      case 'arc': {
        d.pts.forEach((p) => dot(p, col));
        if (hover) {
          if (d.pts.length === 1) dashed(d.pts[0], hover.pt);
          else {
            const a = Geom.arcFrom3(d.pts[0], d.pts[1], hover.pt);
            if (a) { ctx.setLineDash([6, 4]); strokeEnt({ type: 'arc', ...a }, col, 1.4); ctx.setLineDash([]); tip = { at: hover.pt, text: `R ${fmtLen(a.r)}` }; }
          }
        }
        break;
      }
      case 'dim': {
        d.pts.forEach((p) => dot(p, col));
        if (hover && d.pts.length === 1) {
          dashed(d.pts[0], hover.pt);
          tip = { at: hover.pt, text: fmtLen(Geom.dist(d.pts[0], hover.pt)) };
        } else if (hover && d.pts.length === 2) {
          const [a, b] = d.pts;
          drawDim({ type: 'dim', a, b, off: dimOffset(a, b, hover.pt) || settings.dimH * 2, h: settings.dimH, text: '' }, col);
        }
        break;
      }
      case 'erase': {
        ctx.strokeStyle = '#ff6b6b88'; ctx.lineWidth = HIT_PX * 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath();
        d.trail.forEach((p, i) => { const s = toScreen(p); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
        if (d.trail.length === 1) { const s = toScreen(d.trail[0]); ctx.lineTo(s.x + 0.1, s.y); }
        ctx.stroke();
        break;
      }
      case 'window': {
        const a = toScreen(d.a), b = toScreen(d.b);
        const crossing = d.b.x < d.a.x;
        ctx.fillStyle = crossing ? '#30d15822' : '#2f6fdb22';
        ctx.strokeStyle = crossing ? '#30d158' : '#2f6fdb';
        ctx.lineWidth = 1; ctx.setLineDash(crossing ? [6, 4] : []);
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.setLineDash([]);
        break;
      }
      case 'xform': {
        if (!d.pts.length) break;
        const base = d.pts[0];
        dot(base, '#30d158');
        if (hover && hover.pt) {
          let p = hover.pt;
          if (d.op === 'rotate') p = { ang: constrainDir(base, hover.raw || hover.pt) };
          if (d.op === 'rotate' || Geom.dist(base, hover.pt) > 0) {
            ctx.globalAlpha = 0.6; ctx.setLineDash([6, 4]);
            for (const g of xformResult(d, p)) strokeEnt(g, '#7fb2ff', 1.4);
            ctx.setLineDash([]); ctx.globalAlpha = 1;
          }
          dashed(base, hover.pt);
          tip = d.op === 'rotate' ? { at: hover.pt, text: `${p.ang.toFixed(1)}°` }
            : { at: hover.pt, text: `${fmtLen(Geom.dist(base, hover.pt))}  ${angleTxt(base, hover.pt)}` };
        }
        break;
      }
      case 'offset': {
        const e = entById(d.id);
        const dd = parseLen($('#cmdIn').value);
        if (e && dd && hover) {
          const o = Edit.offsetEnt(e, dd, hover.pt);
          if (o) { ctx.setLineDash([6, 4]); strokeEnt(o, '#7fb2ff', 1.4); ctx.setLineDash([]); }
        }
        break;
      }
      case 'measure': {
        const MC = '#ffd60a';
        if (d.obj) {
          pathEnt(d.obj.ent.type === 'room' ? { type: 'pline', pts: d.obj.ent.pts, closed: true } : d.obj.ent);
          ctx.save(); ctx.globalAlpha = 0.18; ctx.fillStyle = MC; ctx.fill(); ctx.restore();
          ctx.strokeStyle = MC; ctx.lineWidth = 2.5; ctx.stroke();
          break;
        }
        const pts = d.pts.slice();
        if (pts.length >= 3) { pathEnt({ type: 'pline', pts, closed: true }); ctx.save(); ctx.globalAlpha = 0.12; ctx.fillStyle = MC; ctx.fill(); ctx.restore(); }
        if (pts.length >= 2) strokeEnt({ type: 'pline', pts, closed: false }, MC, 2);
        pts.forEach((p) => dot(p, MC));
        for (let i = 1; i < pts.length; i++) label({ x: (pts[i - 1].x + pts[i].x) / 2, y: (pts[i - 1].y + pts[i].y) / 2 }, fmtLen(Geom.dist(pts[i - 1], pts[i])));
        const last = pts[pts.length - 1];
        if (last && hover && hover.pt) { dashed(last, hover.pt, MC, 1.5); tip = { at: hover.pt, text: `${fmtLen(Geom.dist(last, hover.pt))}  ${angleTxt(last, hover.pt)}` }; }
        break;
      }
      case 'bgcal': {
        d.pts.forEach((p) => dot(p, '#ff4fd8'));
        const end = d.pts[1] || (hover && hover.pt);
        if (end) { dashed(d.pts[0], end, '#ff4fd8', 2); tip = { at: end, text: fmtLen(Geom.dist(d.pts[0], end)) }; }
        break;
      }
      case 'move': {
        if (selIds.size === 1) {
          const e = entById(sel);
          if (e && e.type === 'line') tip = { at: e.b, text: fmtLen(Geom.dist(e.a, e.b)) };
        }
        break;
      }
    }
    if (tip) label(tip.at, tip.text);
  }
  function dot(p, c) { const s = toScreen(p); ctx.fillStyle = c; ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill(); }
  function angleTxt(a, b) { return Geom.norm360(angDeg(a, b)).toFixed(1) + '°'; }
  function label(at, text) {
    const s = toScreen(at);
    ctx.font = '600 13px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 12;
    let x = s.x + 18, y = s.y - 34;
    if (x + w > W - 4) x = s.x - w - 18;
    if (y < 4) y = s.y + 18;
    ctx.fillStyle = '#000c'; ctx.fillRect(x, y, w, 22);
    ctx.fillStyle = '#fff'; ctx.fillText(text, x + 6, y + 15);
  }

  function drawSnapMarker() {
    if (!hover || !hover.pt) return;
    const s = toScreen(hover.pt);
    if (!hover.kind || hover.kind === 'grid' || hover.kind === 'polar') {
      if (tool === 'select' && !draft) return;
      ctx.strokeStyle = '#9aa3ad'; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(s.x - 6, s.y); ctx.lineTo(s.x + 6, s.y); ctx.moveTo(s.x, s.y - 6); ctx.lineTo(s.x, s.y + 6); ctx.stroke();
      return;
    }
    ctx.strokeStyle = '#30d158'; ctx.lineWidth = 2; ctx.beginPath();
    if (hover.kind === 'end') ctx.rect(s.x - 7, s.y - 7, 14, 14);
    else if (hover.kind === 'mid') { ctx.moveTo(s.x, s.y - 8); ctx.lineTo(s.x + 8, s.y + 6); ctx.lineTo(s.x - 8, s.y + 6); ctx.closePath(); }
    else if (hover.kind === 'center') ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
    else if (hover.kind === 'int') { ctx.moveTo(s.x - 7, s.y - 7); ctx.lineTo(s.x + 7, s.y + 7); ctx.moveTo(s.x + 7, s.y - 7); ctx.lineTo(s.x - 7, s.y + 7); }
    ctx.stroke();
  }

  function fitAll() {
    const pts = [];
    for (const e of visibleEnts().concat(refs())) for (const p of entPoints(e)) pts.push(p);
    if (doc.bg && bgImg && doc.bg.visible !== false) {
      const b = doc.bg;
      [[0, 0], [b.w, 0], [b.w, b.h], [0, b.h]].forEach(([u, v]) => pts.push(Edit.rotPt({ x: b.x + u, y: b.y + v }, { x: b.x, y: b.y }, b.rot || 0)));
    }
    if (!pts.length) { view.s = 0.05; view.ox = 60; view.oy = H - 60; render(); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;   // tanpa Math.min(...): gambar besar
    for (const p of pts) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1);
    view.s = Math.min((W - 80) / w, (H - 80) / h, 50);
    view.ox = W / 2 - (x0 + w / 2) * view.s;
    view.oy = H / 2 + (y0 + h / 2) * view.s;
    render();
  }

  // ---------- UI ----------
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 1600);
  }
  function updateCoord(w) {
    const pl = curPlane();
    const g = pl ? Space.toWorld(pl, w) : { x: w.x, y: w.y, z: 0 };
    $('#coord').innerHTML = `X <b>${fmtLen(g.x)}</b>  Y <b>${fmtLen(g.y)}</b>  Z <b>${fmtLen(g.z)}</b>`;
  }
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function updateLive() {
    let t = '';
    if (selIds.size === 1) {
      const e = entById(sel);
      if (e) t = `${TYPE_NAME[e.type] || e.type} · ` +
        (e.type === 'circle' ? `R ${fmtLen(e.r)}` : e.type === 'text' ? `tinggi ${fmtLen(e.h)}`
          : e.type === 'room' ? `${escapeHtml(e.name || '')} · ${areaTxt(e.pts)}`
          : e.type === 'col' ? `${Math.round(e.bx)}×${Math.round(e.by)} mm · tinggi ${fmtLen(Space.height(doc, e))}${e.hgt > 0 ? '' : ' (otomatis)'}`
          : e.type === 'wall' ? `tebal ${Math.round(e.t)} mm · panjang ${fmtLen(Geom.entLength(e))} · tinggi ${fmtLen(Space.height(doc, e))}${e.hgt > 0 ? '' : ' (otomatis)'}`
          : `panjang ${fmtLen(Geom.entLength(e))}`) +
        ` · layer ${escapeHtml(e.layer)}`;
    } else if (selIds.size > 1) t = `${selIds.size} objek dipilih`;
    else if (draft && (draft.type === 'pline' || draft.type === 'wall')) t = `${draft.pts.length} titik`;
    $('#live').innerHTML = t ? `<b>${t}</b>` : `step ${fmtLen(roundStep())}`;
  }

  function currentHint() {
    if (mode3d) return HINT_3D;
    if (bgMode === 'cal') return 'Skala foto: ketuk 2 titik di foto yang jaraknya Anda tahu.';
    if (bgMode === 'move') return 'Geser foto: tarik dengan pena. Tekan Selesai bila cukup.';
    if (draft && draft.type === 'xform') return XF_HINT[draft.op][draft.pts.length ? 1 : 0];
    if (draft && draft.type === 'offset') return 'Offset: isi jarak di kotak bawah, lalu ketuk sisi tujuan offset.';
    return HINTS[tool];
  }

  function refreshUI() {
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
    document.querySelectorAll('[data-tg]').forEach((b) => b.classList.toggle('on', !!settings[b.dataset.tg]));
    const L = layerOf(doc.cur);
    $('#layerBtn .sw').style.background = layerHex(L);
    $('#hint').textContent = currentHint();

    const busy = draft && (draft.type === 'xform' || draft.type === 'offset');
    const one = selIds.size === 1 ? entById(sel) : null;
    $('#selBar').classList.toggle('hidden', !selIds.size || tool !== 'select' || !!busy || mode3d);
    const sels = selEnts();
    $('#selLevel').classList.toggle('hidden', !onLevel() || Space.levels(doc).length < 2 || !sels.length || sels.some((e) => e.wp === '*'));
    $('#selHgt').classList.toggle('hidden', !sels.length || !sels.every((e) => e.type === 'wall' || e.type === 'col'));
    $('#v3Bar').classList.toggle('hidden', !mode3d);
    $('#float').classList.toggle('hidden', mode3d);
    $('#view3dBtn').classList.toggle('on', mode3d);
    const ps = $('#planeSel');
    const planesSorted = Space.levels(doc).slice().reverse().concat(Space.elevs(doc));
    const pkey = planesSorted.map((p) => p.id + ':' + Space.label(p)).join('\u0000');
    if (ps.dataset.key !== pkey) {
      ps.innerHTML = '';
      planesSorted.forEach((p) => { const o = document.createElement('option'); o.value = p.id; o.textContent = Space.label(p); ps.appendChild(o); });
      ps.dataset.key = pkey;
    }
    ps.value = doc.wp;
    $('#selCount').textContent = selIds.size > 1 ? `${selIds.size} objek` : '';
    if (!$('#propPanel').classList.contains('hidden')) buildProps();
    $('#selLen').textContent = one && one.type === 'circle' ? 'Radius' : 'Panjang';
    $('#selLen').classList.toggle('hidden', !one || !(one.type === 'line' || one.type === 'circle'));
    $('#selText').classList.toggle('hidden', !one || !['text', 'dim', 'room'].includes(one.type));
    $('#selText').textContent = one && one.type === 'dim' ? 'Teks dimensi' : one && one.type === 'room' ? 'Nama ruang' : 'Edit teks';
    $('#selOff').classList.toggle('hidden', !one || !['line', 'pline', 'circle', 'arc'].includes(one.type));

    const ls = $('#layerSel');
    const want = doc.layers.map((l) => l.name).join('\u0000');
    if (ls.dataset.names !== want) {
      ls.innerHTML = '';
      doc.layers.forEach((l) => { const o = document.createElement('option'); o.value = l.name; o.textContent = l.name; ls.appendChild(o); });
      ls.dataset.names = want;
    }
    ls.value = doc.cur;

    const canFinish = (draft && (draft.type === 'pline' || draft.type === 'wall') && draft.pts.length >= 2) || (draft && draft.type === 'xform' && draft.op === 'copy' && draft.copies > 0) || bgMode === 'move';
    const cancellable = (draft && ['pline', 'wall', 'arc', 'dim', 'xform', 'offset', 'bgcal', 'measure'].includes(draft.type)) || bgMode === 'cal' || (tool === 'line' && chain && !draft);
    $('#doneBtn').classList.toggle('hidden', !canFinish);
    $('#cancelBtn').classList.toggle('hidden', !cancellable || (bgMode === 'move'));
    const last = lastId != null ? entById(lastId) : null;
    $('#lenBtn').classList.toggle('hidden', !(['line', 'pline', 'rect', 'circle', 'arc', 'free', 'dim', 'text'].includes(tool) && !draft && last && (last.type === 'line' || last.type === 'circle')));
    $('#lenBtn').textContent = last && last.type === 'circle' ? 'Ubah radius terakhir' : 'Ubah panjang terakhir';

    const cmd = mode3d ? null : cmdContext();
    $('#cmdBar').classList.toggle('hidden', !cmd);
    if (cmd) { $('#cmdLabel').textContent = cmd.label; $('#cmdIn').placeholder = cmd.ph; }
    $('#wallTLabel').classList.toggle('hidden', tool !== 'wall');
    $('#freeBar').classList.toggle('hidden', tool !== 'free' || mode3d);
    $('#measureBar').classList.toggle('hidden', tool !== 'measure' || mode3d);
    if (tool === 'measure') showMeasure();
    $('#straight').value = String(settings.straight); $('#straightVal').textContent = settings.straight + '%';
    if (tool === 'wall') $('#wallT').value = String(settings.wallT);

    $('#undo').disabled = !undoStack.length && !draft;
    $('#redo').disabled = !redoStack.length;
    updateLive();
  }

  function editLength(id) {
    const e = entById(id);
    if (!e) return;
    const isC = e.type === 'circle';
    const cur = isC ? e.r : Geom.dist(e.a, e.b);
    const ans = prompt(`${isC ? 'Radius' : 'Panjang garis'} (${unitLabel()}) — boleh tulis "4500mm" / "4.5m":`, toUnit(cur));
    if (ans == null) return;
    const mm = parseLen(ans);
    if (!mm) return toast('Angka tidak valid');
    const i = idxById(id);
    commit(() => { doc.ents[i] = isC ? Object.assign(Geom.clone(e), { r: mm }) : Geom.setLineLength(e, mm); });
    toast(`${isC ? 'Radius' : 'Panjang'} = ${fmtLen(mm)}`);
  }

  function deleteSel() {
    if (!selIds.size) return;
    const ids = new Set(selIds); clearSel();
    commit(() => { doc.ents = doc.ents.filter((e) => !ids.has(e.id)); });
  }

  // toolbar
  document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => {
    cancelDraft(true);
    tool = b.dataset.tool; chain = null;
    if (tool !== 'select') clearSel();
    saveSettings(); refreshUI(); render();
  }));
  document.querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.tg;
    settings[k] = !settings[k];
    if (k === 'ortho' && settings.ortho) settings.polar = false;
    if (k === 'polar' && settings.polar) settings.ortho = false;
    saveSettings(); refreshUI(); render();
  }));
  $('#undo').onclick = undo;
  $('#redo').onclick = redo;
  $('#fit').onclick = fitAll;
  $('#doneBtn').onclick = () => {
    if (draft && (draft.type === 'pline' || draft.type === 'wall')) return finishPline(false);
    cancelDraft();
  };
  $('#cancelBtn').onclick = () => { if (tool === 'line' && !draft) chain = null; cancelDraft(); };
  $('#lenBtn').onclick = () => editLength(lastId);
  $('#selLen').onclick = () => editLength(sel);
  $('#selProp').onclick = () => togglePanel('#propPanel', () => buildProps(true));
  $('#propClose').onclick = () => closePanels();
  $('#selDel').onclick = deleteSel;
  $('#selClear').onclick = () => { clearSel(); refreshUI(); render(); };
  $('#selCopy').onclick = () => startXform('copy');
  $('#selMove').onclick = () => startXform('move');
  $('#selRot').onclick = () => startXform('rotate');
  $('#selMir').onclick = () => startXform('mirror');
  $('#selOff').onclick = startOffset;
  $('#selText').onclick = () => {
    const e = entById(sel);
    if (e && e.type === 'dim') editDimText(sel); else if (e && e.type === 'room') renameRoom(sel); else openText(sel);
  };
  $('#planeSel').onchange = (ev) => setPlane(ev.target.value);
  $('#view3dBtn').onclick = () => set3d(!mode3d);
  $('#v3Back').onclick = () => set3d(false);
  document.querySelectorAll('[data-v3]').forEach((b) => {
    b.onclick = () => { Object.assign(cam, View3D.preset(b.dataset.v3)); View3D.fit(scene(), cam, W, H); render(); };
  });
  $('#selHgt').onclick = () => {
    const ents = selEnts().filter((e) => e.type === 'wall' || e.type === 'col');
    if (!ents.length) return;
    const e0 = ents[0];
    const ans = prompt(`Tinggi (m). Kosongkan = otomatis sampai lantai di atasnya (${(Space.height(doc, Object.assign({}, e0, { hgt: 0 })) / 1000).toFixed(2)} m):`,
                       e0.hgt > 0 ? String(e0.hgt / 1000) : '');
    if (ans == null) return;
    const v = String(ans).trim() ? parseMeters(ans) : 0;
    if (v == null || v < 0) return toast('Tinggi tidak valid');
    const ids = new Set(ents.map((e) => e.id));
    commit(() => {
      doc.ents = doc.ents.map((e) => {
        if (!ids.has(e.id)) return e;
        const c = Geom.clone(e);
        if (v > 0) c.hgt = v; else delete c.hgt;
        return c;
      });
    });
    toast(v > 0 ? `Tinggi ${fmtLen(v)}` : 'Tinggi otomatis');
  };
  $('#selLevel').onclick = () => {
    const ents = selEnts().filter((e) => e.wp !== '*');
    if (!ents.length) return;
    closePanels();
    const box = $('#pickList'); box.innerHTML = '';
    const lab = document.createElement('label');
    lab.className = 'f';
    lab.innerHTML = '<input type="checkbox" id="pickMove"> Pindah (tanpa centang = salin)';
    box.appendChild(lab);
    Space.levels(doc).filter((l) => l.id !== doc.wp).reverse().forEach((L) => {
      const row = document.createElement('div');
      row.className = 'row click';
      row.innerHTML = `<span class="radio">○</span><span class="name">${escapeHtml(Space.label(L))}</span>`;
      row.onclick = () => {
        const move = $('#pickMove').checked;
        closePanels();
        const ids = new Set(ents.map((e) => e.id));
        if (move) {
          commit(() => { doc.ents = doc.ents.map((e) => ids.has(e.id) ? Object.assign(Geom.clone(e), { wp: L.id }) : e); });
          clearSel();
        } else {
          const copies = ents.map((e) => prepEnt(Object.assign(Geom.clone(e), { wp: L.id }), e.layer));
          commit(() => doc.ents.push(...copies));
        }
        toast(`${ids.size} objek ${move ? 'dipindah' : 'disalin'} ke ${L.name}`);
        refreshUI(); render();
      };
      box.appendChild(row);
    });
    $('#pickPanel').classList.remove('hidden');
  };
  $('#straight').oninput = (ev) => {
    settings.straight = Math.max(0, Math.min(100, parseInt(ev.target.value, 10) || 0));
    $('#straightVal').textContent = settings.straight + '%'; saveSettings();
  };
  $('#wallT').onchange = (ev) => { settings.wallT = parseFloat(ev.target.value) || 150; saveSettings(); render(); toast(`Tebal dinding ${settings.wallT} mm`); };

  // input ketik
  $('#cmdOk').onclick = cmdSubmit;
  $('#cmdIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cmdSubmit(); } });
  $('#cmdIn').addEventListener('input', () => render());
  const insertCmd = (ch) => { const i = $('#cmdIn'); i.value += ch; i.focus(); };
  $('#cmdLt').onclick = () => insertCmd('<');
  $('#cmdAt').onclick = () => { const i = $('#cmdIn'); if (!i.value.startsWith('@')) i.value = '@' + i.value; i.focus(); };
  $('#cmdComma').onclick = () => insertCmd(',');

  $('#layerSel').onchange = (ev) => {
    const L = layerOf(ev.target.value);
    doc.cur = L.name;
    if (!L.visible) { L.visible = true; render(); }
    saveDoc(); refreshUI(); toast('Layer aktif: ' + L.name);
  };
  $('#selLayer').onclick = () => {
    const ents = selEnts(); if (!ents.length) return;
    closePanels();
    const box = $('#pickList'); box.innerHTML = '';
    const curLayer = ents.every((e) => e.layer === ents[0].layer) ? ents[0].layer : null;
    doc.layers.forEach((L) => {
      const row = document.createElement('div');
      row.className = 'row click' + (L.name === curLayer ? ' cur' : '');
      row.innerHTML = `<span class="radio">${L.name === curLayer ? '●' : '○'}</span>
        <span class="sw" style="background:${layerHex(L)}"></span><span class="name">${escapeHtml(L.name)}</span>`;
      row.onclick = () => {
        closePanels();
        const ids = new Set(ents.map((e) => e.id));
        commit(() => { doc.ents = doc.ents.map((e) => ids.has(e.id) ? Object.assign(Geom.clone(e), { layer: L.name }) : e); });
        if (!L.visible) clearSel();
        toast(`${ids.size} objek → layer ${L.name}`);
        refreshUI(); render();
      };
      box.appendChild(row);
    });
    $('#pickPanel').classList.remove('hidden');
  };
  $('#pickClose').onclick = () => closePanels();

  // ---------- teks ----------
  let textCtx = null;
  function openText(id, p) {
    closePanels();
    const e = id != null ? entById(id) : null;
    textCtx = e ? { id } : { p };
    $('#textTitle').textContent = e ? 'Edit teks' : 'Teks baru';
    $('#txtIn').value = e ? e.text : '';
    $('#txtH').value = toUnit(e ? e.h : settings.textH);
    $('#txtH').placeholder = unitLabel();
    $('#txtRot').value = e ? (e.rot || 0) : settings.textRot;
    $('#textDel').classList.toggle('hidden', !e);
    $('#textPanel').classList.remove('hidden');
    setTimeout(() => $('#txtIn').focus(), 30);
  }
  function applyText() {
    if (!textCtx) return closePanels();
    const text = $('#txtIn').value.replace(/[\r\n\t]+/g, ' ').trim();
    const h = parseLen($('#txtH').value);
    const rot = Geom.norm360(parseFloat($('#txtRot').value) || 0);
    if (!h) return toast('Tinggi huruf tidak valid');
    const ctxT = textCtx; textCtx = null; closePanels();
    settings.textH = h; settings.textRot = rot; saveSettings();
    if (ctxT.id != null) {
      const i = idxById(ctxT.id);
      if (i < 0) return;
      if (!text) { selIds.delete(ctxT.id); if (sel === ctxT.id) sel = null; commit(() => doc.ents.splice(i, 1)); return; }
      commit(() => { doc.ents[i] = Object.assign(Geom.clone(doc.ents[i]), { text, h, rot }); });
    } else if (text) {
      addEnt({ type: 'text', p: ctxT.p, text, h, rot });
    }
  }
  $('#textOk').onclick = applyText;
  $('#txtIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyText(); } });
  $('#txtH').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyText(); } });
  $('#textCancel').onclick = () => { textCtx = null; closePanels(); };
  $('#textClose').onclick = () => { textCtx = null; closePanels(); };
  $('#textDel').onclick = () => {
    const id = textCtx && textCtx.id; textCtx = null; closePanels();
    if (id == null) return;
    selIds.delete(id); if (sel === id) sel = null;
    commit(() => { doc.ents = doc.ents.filter((x) => x.id !== id); });
  };
  document.querySelectorAll('[data-rot]').forEach((b) => { b.onclick = () => { $('#txtRot').value = b.dataset.rot; }; });
  document.querySelectorAll('[data-kusen]').forEach((b) => { b.onclick = () => { $('#txtIn').value = b.dataset.kusen; $('#txtIn').focus(); }; });

  // ---------- panel ----------
  const PANELS = ['#qtyPanel', '#propPanel', '#layerPanel', '#setPanel', '#textPanel', '#pickPanel', '#gridPanel', '#photoPanel', '#exportPanel', '#levelPanel', '#openPanel'];
  function closePanels(fromCanvas) {
    // panel grid berisi isian & panel Properti (ikut objek yang dipilih): tidak tertutup saat kanvas disentuh pena
    PANELS.forEach((s) => { if (!(fromCanvas && (s === '#gridPanel' || s === '#propPanel'))) $(s).classList.add('hidden'); });
  }
  function togglePanel(sel, onOpen) {
    const p = $(sel); const was = p.classList.contains('hidden');
    closePanels();
    if (was) { if (onOpen) onOpen(); p.classList.remove('hidden'); }
  }
  $('#layerBtn').onclick = () => togglePanel('#layerPanel', buildLayers);
  $('#setBtn').onclick = () => togglePanel('#setPanel', () => {
    $('#gridIn').value = doc.gridMm; $('#unitIn').value = settings.units;
    $('#dimUnitIn').value = doc.dimUnits; $('#dimHIn').value = settings.dimH;
  });
  $('#gridBtn').onclick = () => togglePanel('#gridPanel', () => {
    const g = doc.gridAs || {};
    $('#gX').value = g.xs || ''; $('#gY').value = g.ys || '';
    $('#gLab').value = g.xLabel || 'num'; $('#gBoth').checked = !!g.both; $('#gDims').checked = g.dims !== false;
    $('#gColB').value = colSizeTxt();
  });
  $('#photoBtn').onclick = () => togglePanel('#photoPanel', refreshPhotoPanel);
  $('#layerClose').onclick = closePanels;
  $('#levelBtn').onclick = () => togglePanel('#levelPanel', buildLevels);
  $('#levelClose').onclick = closePanels;
  const fmtZ = (z) => `${z >= 0 ? '+' : '−'}${(Math.abs(z) / 1000).toFixed(2)}`;
  function buildLevels() {
    const box = $('#levelList'); box.innerHTML = '';
    const lv = Space.levels(doc).slice().reverse();
    const add = (p, extra) => {
      const count = doc.ents.filter((e) => e.wp === p.id).length;
      const row = document.createElement('div');
      row.className = 'row click' + (p.id === doc.wp ? ' cur' : '');
      const canDel = Space.isElev(p) || (lv.length > 1 && !count);
      row.innerHTML = `<span class="radio">${p.id === doc.wp ? '●' : '○'}</span>
        <span class="name">${escapeHtml(Space.isLevel(p) ? `${p.name}  ${fmtZ(p.z)}` : p.name)} <small style="color:var(--mut)">(${count})</small></span>
        ${extra}<button data-a="ren">✎</button><button data-del="${p.id}" ${canDel ? '' : 'disabled'}>🗑</button>`;
      const go = () => { closePanels(); setPlane(p.id); };
      row.querySelector('.radio').onclick = go;
      row.querySelector('.name').onclick = go;
      row.querySelector('[data-a=ren]').onclick = () => {
        const n = (prompt('Nama:', p.name) || '').trim();
        if (!n || n === p.name) return;
        if (doc.planes.some((x) => x.name === n)) return toast('Nama sudah dipakai');
        commit(() => { Space.plane(doc, p.id).name = n; }); buildLevels();
      };
      const ez = row.querySelector('[data-a=z]');
      if (ez) ez.onclick = () => {
        const ans = prompt(`Elevasi ${p.name} (m):`, String(p.z / 1000));
        if (ans == null) return;
        const z = parseMeters(ans);
        if (z == null) return toast('Elevasi tidak valid');
        if (Space.levels(doc).some((l) => l.id !== p.id && Math.abs(l.z - z) < 1)) return toast('Sudah ada lantai di elevasi itu');
        commit(() => { Space.plane(doc, p.id).z = z; }); buildLevels();
      };
      row.querySelector('[data-del]').onclick = () => {
        if (!canDel) return;
        if (count && !confirm(`Hapus ${p.name} beserta ${count} objeknya?`)) return;
        selIds.clear(); sel = null;
        const wasActive = p.id === doc.wp;
        commit(() => {
          doc.planes = doc.planes.filter((x) => x.id !== p.id);
          doc.ents = doc.ents.filter((e) => e.wp !== p.id);
        });
        if (wasActive) { chain = null; if (views[doc.wp]) Object.assign(view, views[doc.wp]); else fitAll(); }
        buildLevels(); refreshUI(); render();
      };
      box.appendChild(row);
    };
    lv.forEach((p) => add(p, '<button data-a="z" title="Elevasi">⇕</button>'));
    Space.elevs(doc).forEach((p) => add(p, ''));
  }
  $('#levelAdd').onclick = () => {
    const L = Space.levels(doc), top = L[L.length - 1];
    const step = L.length > 1 ? top.z - L[L.length - 2].z : 4000;
    let i = L.length, def;
    do { def = 'LT' + i++; } while (doc.planes.some((p) => p.name === def));
    const n = (prompt('Nama lantai baru (kode story ETABS):', def) || '').trim();
    if (!n) return;
    if (doc.planes.some((p) => p.name === n)) return toast('Nama sudah dipakai');
    const ans = prompt('Elevasi (m):', String((top.z + step) / 1000));
    if (ans == null) return;
    const z = parseMeters(ans);
    if (z == null) return toast('Elevasi tidak valid');
    if (L.some((l) => Math.abs(l.z - z) < 1)) return toast('Sudah ada lantai di elevasi itu');
    const pl = { id: Space.newId(doc, 'level'), kind: 'level', name: n, z };
    commit(() => doc.planes.push(pl));
    setPlane(pl.id);
    buildLevels();
  };
  $('#setClose').onclick = closePanels;
  $('#gridClose').onclick = closePanels;
  $('#photoClose').onclick = closePanels;

  function buildLayers() {
    const box = $('#layerList'); box.innerHTML = '';
    doc.layers.forEach((L, idx) => {
      const row = document.createElement('div');
      row.className = 'row click' + (L.name === doc.cur ? ' cur' : '');
      const count = doc.ents.filter((e) => e.layer === L.name).length;
      row.innerHTML = `<span class="radio">${L.name === doc.cur ? '●' : '○'}</span>
        <span class="sw" style="background:${layerHex(L)}"></span>
        <span class="name">${escapeHtml(L.name)} <small style="color:var(--mut)">(${count})</small></span>
        <button data-a="lt" title="Jenis garis">${LT_ICON[L.ltype || 'CONTINUOUS']}</button>
        <button data-a="vis">${L.visible ? '👁' : '—'}</button>
        <button data-a="ren">✎</button>
        <button data-a="del" ${L.name === '0' || count ? 'disabled' : ''}>🗑</button>`;
      const setCur = () => {
        doc.cur = L.name;
        if (!L.visible) { doc.layers[idx].visible = true; render(); }
        saveDoc(); buildLayers(); refreshUI(); toast('Layer aktif: ' + L.name);
      };
      row.querySelector('.radio').onclick = setCur;
      row.querySelector('.name').onclick = setCur;
      row.querySelector('.sw').onclick = () => togglePalette(row, idx);
      row.querySelector('[data-a=lt]').onclick = () => {
        const nxt = LT_CYCLE[(LT_CYCLE.indexOf(L.ltype || 'CONTINUOUS') + 1) % LT_CYCLE.length];
        commit(() => { doc.layers[idx].ltype = nxt; });
        buildLayers();
      };
      row.querySelector('[data-a=vis]').onclick = () => {
        commit(() => { doc.layers[idx].visible = !L.visible; });
        for (const id of [...selIds]) { const e = entById(id); if (e && e.layer === L.name) selIds.delete(id); }
        if (!selIds.has(sel)) sel = null;
        buildLayers();
      };
      row.querySelector('[data-a=ren]').onclick = () => {
        const n = (prompt('Nama layer:', L.name) || '').trim();
        if (!n || n === L.name) return;
        if (doc.layers.some((x) => x.name === n)) return toast('Nama sudah dipakai');
        commit(() => {
          doc.ents.forEach((e) => { if (e.layer === L.name) e.layer = n; });
          if (doc.cur === L.name) doc.cur = n;
          doc.layers[idx].name = n;
        });
        buildLayers();
      };
      row.querySelector('[data-a=del]').onclick = () => { commit(() => { doc.layers.splice(idx, 1); if (doc.cur === L.name) doc.cur = '0'; }); buildLayers(); };
      box.appendChild(row);
    });
  }
  function togglePalette(row, idx) {
    const ex = row.nextElementSibling;
    if (ex && ex.classList.contains('pal')) { ex.remove(); return; }
    const pal = document.createElement('div'); pal.className = 'pal';
    const Lc = doc.layers[idx], list = PICK.slice();
    if (Lc.tc == null && !list.includes(Lc.color)) list.unshift(Lc.color);   // warna dari file tetap terlihat
    list.forEach((k) => {
      const s = document.createElement('span');
      s.className = 'sw' + (Lc.tc == null && k === Lc.color ? ' on' : '');
      s.style.background = ACI.hex(k); s.title = 'Warna ' + k;
      s.onclick = () => { commit(() => { doc.layers[idx].color = k; delete doc.layers[idx].tc; }); buildLayers(); };
      pal.appendChild(s);
    });
    row.after(pal);
  }

  $('#layerAdd').onclick = () => {
    let i = doc.layers.length, name;
    do { name = 'Layer' + i++; } while (doc.layers.some((l) => l.name === name));
    const n = (prompt('Nama layer baru:', name) || '').trim();
    if (!n) return;
    if (doc.layers.some((l) => l.name === n)) return toast('Nama sudah dipakai');
    const used = new Set(doc.layers.map((l) => l.color));
    const color = [1, 2, 3, 4, 5, 6, 8, 9, 7].find((c) => !used.has(c)) || 7;
    commit(() => { doc.layers.push({ name: n, color, visible: true }); doc.cur = n; });
    buildLayers();
  };

  // ---------- grid as ----------
  $('#gMake').onclick = () => {
    const toMm = (v) => parseLen(v, 'mm');
    const xs = GridAs.parseSpacing($('#gX').value, toMm);
    const ys = GridAs.parseSpacing($('#gY').value, toMm);
    if (!xs || !ys || (!xs.length && !ys.length)) return toast('Isi jarak as, contoh: 6000, 6000, 4500');
    const span = Math.max(xs.reduce((a, b) => a + b, 0), ys.reduce((a, b) => a + b, 0), 1000);
    const r = Math.min(800, Math.max(250, span * 0.02));
    const opts = { xs, ys, r, h: r * 0.8, ext: r * 3.5, dimH: settings.dimH, xLabel: $('#gLab').value,
                   both: $('#gBoth').checked, dims: $('#gDims').checked };
    const ents = GridAs.make(opts);
    const replace = $('#gReplace').checked;
    commit(() => {
      ensureLayer('AS', 1, 'CENTER');
      ensureLayer('AS-BUBBLE', 7);
      if (opts.dims) ensureLayer('DIM', 3);
      if (replace) doc.ents = doc.ents.filter((e) => e.gen !== 'gridas');
      for (const e of ents) {
        const layer = e.role === 'axis' ? 'AS' : e.role === 'dim' ? 'DIM' : 'AS-BUBBLE';
        delete e.role; e.gen = 'gridas'; e.wp = '*';
        doc.ents.push(prepEnt(e, layer));
      }
      doc.gridAs = { xs: $('#gX').value, ys: $('#gY').value, xLabel: opts.xLabel, both: opts.both, dims: opts.dims };
    });
    closePanels(); fitAll();
    toast(`Grid as: ${xs.length + 1} × ${ys.length + 1}`);
  };

  $('#gCols').onclick = () => {
    if (!onLevel()) return toast('Kolom hanya di denah lantai');
    const sz = parseColSize($('#gColB').value);
    if (!sz) return toast('Ukuran kolom: contoh 300x300 (mm)');
    settings.colBx = sz.bx; settings.colBy = sz.by; saveSettings();
    closePanels(); colsAtGrid(sz);
  };

  // ---------- foto ----------
  $('#phPick').onclick = () => $('#photoFile').click();
  $('#photoFile').onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) setPhotoFile(f); e.target.value = ''; };
  $('#phCal').onclick = () => { if (!doc.bg) return; closePanels(); cancelDraft(true); bgMode = 'cal'; refreshUI(); render(); };
  $('#phMove').onclick = () => { if (!doc.bg) return; closePanels(); cancelDraft(true); bgMode = 'move'; refreshUI(); render(); };
  $('#phToggle').onclick = () => { if (!doc.bg) return; commit(() => { doc.bg.visible = doc.bg.visible === false; }); refreshPhotoPanel(); };
  $('#phOp').oninput = (e) => { if (doc.bg) { doc.bg.opacity = parseFloat(e.target.value); render(); } };
  $('#phOp').onchange = () => saveDoc();
  $('#phDel').onclick = async () => {
    if (!doc.bg || !confirm('Hapus foto latar?')) return;
    commit(() => { delete doc.bg; });
    bgImg = null;
    try { await idb.del(bkey(curTab)); } catch (_) {}
    refreshPhotoPanel();
  };

  // ---------- pengaturan ----------
  $('#gridIn').onchange = (e) => {
    const v = parseFloat(e.target.value);
    if (!(v > 0)) return toast('Ukuran grid tidak valid');
    doc.gridMm = v; saveDoc(); refreshUI(); render();
  };
  $('#unitIn').onchange = (e) => { settings.units = e.target.value; saveSettings(); refreshUI(); render(); };
  $('#dimUnitIn').onchange = (e) => { commit(() => { doc.dimUnits = e.target.value; }); };
  $('#dimHIn').onchange = (e) => {
    const v = parseFloat(e.target.value);
    if (!(v > 0)) return toast('Tinggi tidak valid');
    settings.dimH = v; saveSettings(); render();
  };
  $('#newBtn').onclick = () => { closePanels(); newTab(); };

  // ---------- ekspor ----------
  function stamp() {
    const d = new Date(), z = (n) => String(n).padStart(2, '0');
    return `sketsa-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
  }
  function askName(suffix) {
    const def = tabBase();
    let name = prompt('Nama file DXF:', def + suffix);
    if (name == null) return null;
    name = (name.trim() || def + suffix).replace(/[\\/:*?"<>|]/g, '_');
    if (!/\.dxf$/i.test(name)) name += '.dxf';
    return name;
  }
  function download(text, suffix, fixedName) {
    const name = fixedName || askName(suffix);
    if (!name) return null;
    const blob = new Blob([text], { type: 'application/dxf' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return name;
  }
  $('#exportBtn').onclick = () => {
    if (!doc.ents.length) return toast('Gambar masih kosong');
    togglePanel('#exportPanel');
  };
  $('#exportClose').onclick = closePanels;
  $('#exDxf').onclick = () => {
    closePanels();
    const n = download(DXF.write(doc, { embed: true }), '');
    if (n) toast('Tersimpan: ' + n);
  };
  // bagikan lewat menu share Android (WA, Drive, email…). Chrome Android hanya mengizinkan jenis file tertentu
  // (gambar, PDF, audio, video, teks) — .dxf biasanya ditolak; saat itu tawarkan .dxf.txt atau simpan ke Download.
  async function shareDxf(text, suffix) {
    const name = askName(suffix);
    if (!name) return;
    const tryShare = async (f) => {
      if (!navigator.canShare || !navigator.share || !navigator.canShare({ files: [f] })) return 'no';
      try { await navigator.share({ files: [f], title: f.name }); return 'ok'; }
      catch (e) { return e && e.name === 'AbortError' ? 'cancel' : 'no'; }
    };
    let r = await tryShare(new File([text], name, { type: 'application/dxf' }));
    if (r === 'no') r = await tryShare(new File([text], name, { type: 'text/plain' }));
    if (r === 'ok') return toast('Dibagikan: ' + name);
    if (r === 'cancel') return;
    const txt = name + '.txt';
    if (navigator.canShare && confirm(`Browser ini tidak mengizinkan berbagi file .dxf langsung.\n\nOK = bagikan sebagai "${txt}" (setelah diterima, ganti nama jadi .dxf)\nBatal = simpan ke folder Download`)) {
      r = await tryShare(new File([text], txt, { type: 'text/plain' }));
      if (r === 'ok') return toast('Dibagikan: ' + txt + ' — ganti nama jadi .dxf setelah diterima');
      if (r === 'cancel') return;
    }
    if (download(text, suffix, name)) toast('Tersimpan di Download: ' + name);
  }
  $('#exShare').onclick = () => { closePanels(); shareDxf(DXF.write(doc, { embed: true }), ''); };
  $('#exArs').onclick = () => {
    const r = DXF.writeArs(doc);
    if (!r.rooms) return toast('Belum ada ruang di lantai ini — pakai alat Ruang dulu (ketuk di dalam dinding)');
    closePanels();
    const n = download(r.text, '_ARS');
    if (n) toast(`${n}: ${r.rooms} ruang, ${r.kusen} kusen, ${r.axes} as (${onLevel() ? curPlane().name : Space.levels(doc)[0].name})`);
  };
  $('#exStr').onclick = () => {
    const r = DXF.writeStr(doc);
    if (!r.axes && !r.cols) return toast('Belum ada garis as / kolom');
    closePanels();
    const n = download(r.text, '_STR');
    if (n) toast(`${n}: ${r.axes} as, ${r.cols} kolom, ${r.levels} lantai`);
  };

  // ---------- buka DXF / DWG ----------
  let pending = null;   // file yang sudah dibaca, menunggu pilihan Ganti / Sisipkan
  const openDone = (r) => { const h = window.__sketch && window.__sketch.onOpened; if (h) h(r); };
  function decodeText(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (_) { return new TextDecoder('windows-1252').decode(buf); }   // DXF lama (ANSI)
  }
  const fileLtype = (lt) => (/CENT/i.test(lt) ? 'CENTER' : /DASH|HIDDEN/i.test(lt) ? 'DASHED' : 'CONTINUOUS');
  function mergeLayers(list) {
    for (const l of list) {
      if (doc.layers.some((x) => x.name === l.name)) continue;
      const L = { name: l.name, color: l.color || 7, visible: l.visible !== false };
      if (l.tc != null) L.tc = l.tc;
      const lt = fileLtype(l.ltype || '');
      if (lt !== 'CONTINUOUS') L.ltype = lt;
      doc.layers.push(L);
    }
  }
  // jenis file dari ekstensi; bila tidak ada (pemilih file Android kadang memberi nama tanpa ekstensi), dari isinya
  function sniffKind(name, buf) {
    const ext = ((name.match(/\.([^.\/:]+)$/) || [])[1] || '').toLowerCase();
    if (ext === 'dxf' || ext === 'dwg') return ext;
    const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 4096));
    if (String.fromCharCode(...head.subarray(0, 4)) === 'AC10') return 'dwg';
    if (ext) return null;
    if (/(^|\n)\s*0\s*\r?\n\s*SECTION\b/.test(String.fromCharCode(...head))) return 'dxf';
    return null;
  }
  $('#openBtn').onclick = () => { closePanels(); const i = $('#openFile'); i.value = ''; i.click(); };
  $('#openClose').onclick = () => { pending = null; closePanels(); };
  $('#openFile').onchange = async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const kind = sniffKind(file.name, buf);
      if (!kind) { toast('Pilih file .dxf atau .dwg'); return openDone('bad'); }
      let emb = null, model = null, built = null;
      if (kind === 'dxf') {
        const text = decodeText(buf);
        emb = DXFRead.embedded(text);
        if (emb) Space.migrate(emb);
        else model = DXFRead.parse(text);
      } else {
        toast('Membaca DWG… (pertama kali mengunduh pembaca ±8 MB)');
        model = await DWGRead.load(buf, 'dwg');
      }
      if (model) {
        built = DXFRead.build(model);
        if (!built.ents.length) { toast('Tidak ada objek yang bisa dibaca di ' + file.name); return openDone('empty'); }
      }
      pending = { name: file.name, emb, model, built };
      if (!doc.ents.length) { renameTab(curTab, P_name(file.name)); applyOpen('replace'); return; }
      $('#openName').textContent = file.name;
      $('#openWhere').textContent = curPlane() ? curPlane().name : 'lantai aktif';
      $('#openUnitRow').classList.toggle('hidden', !!emb);
      if (emb) {
        $('#openInfo').textContent = `Gambar dari aplikasi ini: ${Space.levels(emb).length} lantai, ${emb.ents.length} objek — dibuka lengkap (dinding, ruang, kolom, tampak). Sisipkan = objek lantai aktif file itu saja.`;
      } else {
        const sel = $('#openUnit'), v = String(built.scale);
        if (![...sel.options].some((o) => o.value === v)) sel.add(new Option(v + ' mm', v));
        sel.value = v;
        $('#openInfo').textContent = `${built.ents.length} objek, ${built.layers.length} layer` +
          (built.skipped ? `, ${built.skipped} objek dilewati (arsir, gambar, dll.)` : '') +
          (built.truncated ? ' — terlalu besar, sebagian saja' : '') +
          (built.guessed ? '. Satuan tidak tercantum: ditebak, periksa di bawah.' : '.');
      }
      closePanels(); $('#openPanel').classList.remove('hidden');
      openDone('panel');
    } catch (err) {
      toast('Gagal membuka ' + file.name + ': ' + ((err && err.message) || err));
      openDone('error');
    }
  };
  async function applyOpen(mode) {
    const P = pending; pending = null; closePanels();
    if (!P) return;
    if (mode === 'tab') {   // buka di tab baru: riwayat undo tab itu mulai kosong
      await newTab(P_name(P.name), true);
      pending = P; applyOpen('replace'); undoStack.length = 0; refreshUI();
      return;
    }
    let n = 0;
    const plain = (x) => JSON.parse(JSON.stringify(x));
    commit(() => {
      if (P.emb) {
        const src = P.emb;
        if (mode === 'replace') { doc = plain(src); delete doc.bg; Space.migrate(doc); n = doc.ents.length; return; }
        const sp = Space.plane(src, src.wp), from = sp && sp.kind === 'level' ? sp.id : Space.levels(src)[0].id;
        mergeLayers(src.layers);
        for (const e of src.ents) {
          if (e.wp !== from && e.wp !== '*') continue;
          const c = plain(e); c.id = nextId++; if (c.wp !== '*') c.wp = doc.wp;
          doc.ents.push(c); n++;
        }
        return;
      }
      const k = parseFloat($('#openUnit').value);
      const b = k > 0 && k !== P.built.scale ? DXFRead.build(P.model, k) : P.built;
      if (mode === 'replace') doc = Object.assign(newDoc(), { gridMm: doc.gridMm, dimUnits: doc.dimUnits });
      mergeLayers(b.layers);
      for (const e of b.ents) { e.id = nextId++; e.wp = doc.wp; doc.ents.push(e); n++; }
    });
    nextId = Math.max(nextId, doc.ents.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1);
    if (mode === 'replace') for (const k of Object.keys(views)) delete views[k];
    clearSel(); lastId = null; chain = null;
    fitAll();
    toast(`${P.name}: ${n} objek ${mode === 'replace' ? 'dibuka' : 'disisipkan'}`);
    openDone(mode);
  }
  $('#openTab').onclick = () => applyOpen('tab');
  $('#openInsert').onclick = () => applyOpen('insert');

  // ---------- alat Ukur ----------
  function closedAt(raw) {
    let best = null;
    for (const e of visibleEnts()) {
      let A = 0;
      if (e.type === 'room' && Arch.inside(raw, e.pts)) A = Math.abs(Arch.area(e.pts));
      else if (e.type === 'pline' && e.closed && e.pts.length >= 3 && Geom.inPoly(raw, e.pts)) A = Math.abs(Arch.area(e.pts));
      else if (e.type === 'circle' && Geom.dist(raw, e.c) <= e.r) A = Math.PI * e.r * e.r;
      else continue;
      if (!best || A < best.area) best = { ent: e, area: A };   // yang terkecil = paling dalam
    }
    if (!best) return null;
    const e = best.ent;
    best.per = e.type === 'circle' ? 2 * Math.PI * e.r : Geom.entLength({ type: 'pline', pts: e.pts, closed: true });
    best.name = e.type === 'room' ? (e.name || 'Ruang') : (TYPE_NAME[e.type] || e.type) + ' (' + e.layer + ')';
    return best;
  }
  function measureTap(raw) {
    const m = draft && draft.type === 'measure' && !draft.obj ? draft : null;
    const s = snapPoint(raw, m && m.pts.length ? m.pts[m.pts.length - 1] : null);
    if (!m) {
      const obj = !s.kind || s.kind === 'grid' ? closedAt(raw) : null;
      draft = obj ? { type: 'measure', pts: [], obj } : { type: 'measure', pts: [s.pt] };
    } else if (Geom.dist(m.pts[m.pts.length - 1], s.pt) * view.s >= 2) m.pts.push(s.pt);
    hover = null; refreshUI(); render();
  }
  const m2txt = (a) => (Math.abs(a) / 1e6).toFixed(3) + ' m²';   // di layar titik desimal seperti panjang; koma hanya untuk Excel
  function measureText() {
    const d = draft && draft.type === 'measure' ? draft : null;
    if (!d) return 'Ketuk titik pertama, atau ketuk di dalam bidang tertutup.';
    if (d.obj) return `${d.obj.name}: luas ${m2txt(d.obj.area)}, keliling ${fmtLen(d.obj.per)}`;
    const P = d.pts;
    if (P.length < 2) return 'Titik 1 dipasang — ketuk titik berikutnya.';
    let tot = 0; for (let i = 1; i < P.length; i++) tot += Geom.dist(P[i - 1], P[i]);
    const a = P[P.length - 2], b = P[P.length - 1];
    let t = `Ruas ${fmtLen(Geom.dist(a, b))} (ΔX ${fmtLen(Math.abs(b.x - a.x))}, ΔY ${fmtLen(Math.abs(b.y - a.y))}, ${angleTxt(a, b)})  ·  Total ${fmtLen(tot)}`;
    if (P.length >= 3) t += `  ·  Luas ${m2txt(Arch.area(P))}, keliling ${fmtLen(tot + Geom.dist(b, P[0]))}`;
    return t;
  }
  function showMeasure() { $('#mInfo').textContent = measureText(); }
  async function copyText(t, okMsg) {
    try { await navigator.clipboard.writeText(t); toast(okMsg); }
    catch (_) { prompt('Salin teks ini:', t); }
  }
  $('#mNew').onclick = () => { if (draft && draft.type === 'measure') draft = null; hover = null; refreshUI(); render(); };
  $('#mCopy').onclick = () => copyText(measureText(), 'Hasil ukur disalin');

  // ---------- rekap volume (untuk RAB) ----------
  // baris: [lantai, kategori, uraian, jumlah, satuan]; angka memakai koma desimal (Excel Indonesia)
  function qtyRows(all) {
    const lv = Space.levels(doc), cur = curPlane();
    const planes = all ? lv : Space.isLevel(cur) ? [cur] : lv;
    const rows = [];
    const n = (v, d) => +v.toFixed(d);
    for (const pl of planes) {
      const E = doc.ents.filter((e) => e.wp === pl.id);
      const name = Space.label(pl);
      const rooms = E.filter((e) => e.type === 'room');
      let totR = 0;
      for (const r of rooms) { const A = Math.abs(Arch.area(r.pts)) / 1e6; totR += A; rows.push([name, 'Ruang', r.name || 'Ruang', n(A, 2), 'm²']); }
      if (rooms.length) rows.push([name, 'Ruang', 'Total luas ruang', n(totR, 2), 'm²']);
      const walls = new Map();
      for (const w of E.filter((e) => e.type === 'wall')) {
        const g = walls.get(w.t) || { L: 0, A: 0 }; const L = Geom.entLength(w) / 1000; g.L += L; g.A += L * Space.height(doc, w) / 1000; walls.set(w.t, g);
      }
      for (const [t, g] of [...walls].sort((x, y) => x[0] - y[0])) {
        rows.push([name, 'Dinding', `Dinding t=${t} mm — panjang`, n(g.L, 2), 'm']);
        rows.push([name, 'Dinding', `Dinding t=${t} mm — luas (panjang × tinggi)`, n(g.A, 2), 'm²']);
      }
      const cols = new Map();
      for (const c of E.filter((e) => e.type === 'col')) {
        const k = `${c.bx}x${c.by}`; const g = cols.get(k) || { n: 0, V: 0 }; g.n++; g.V += c.bx * c.by * Space.height(doc, c) / 1e9; cols.set(k, g);
      }
      for (const [k, g] of cols) { rows.push([name, 'Kolom', `Kolom ${k} — jumlah`, g.n, 'bh']); rows.push([name, 'Kolom', `Kolom ${k} — volume beton`, n(g.V, 3), 'm³']); }
      const lens = new Map(), areas = new Map();
      for (const e of E) {
        if (['line', 'pline', 'arc'].includes(e.type)) lens.set(e.layer, (lens.get(e.layer) || 0) + Geom.entLength(e) / 1000);
        if (e.type === 'pline' && e.closed && e.pts.length >= 3) areas.set(e.layer, (areas.get(e.layer) || 0) + Math.abs(Arch.area(e.pts)) / 1e6);
        if (e.type === 'circle') areas.set(e.layer, (areas.get(e.layer) || 0) + Math.PI * e.r * e.r / 1e6);
      }
      for (const [L, v] of [...lens].sort()) rows.push([name, 'Garis', `Panjang garis layer ${L}`, n(v, 2), 'm']);
      for (const [L, v] of [...areas].sort()) rows.push([name, 'Bidang tertutup', `Luas polyline/lingkaran layer ${L}`, n(v, 3), 'm²']);
    }
    return rows;
  }
  const qtyCell = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v));
  function buildQty() {
    const all = $('#qAll').checked, rows = qtyRows(all), box = $('#qBody');
    box.textContent = '';
    if (!rows.length) { box.innerHTML = '<p class="note">Belum ada ruang, dinding, kolom atau garis di ' + (all ? 'gambar ini' : 'lantai ini') + '.</p>'; return rows; }
    const tb = document.createElement('table'); tb.className = 'qty';
    tb.innerHTML = '<tr><th>Lantai</th><th>Uraian</th><th>Jumlah</th><th></th></tr>';
    for (const r of rows) {
      const tr = document.createElement('tr');
      for (const v of [r[0], r[2], qtyCell(r[3]), r[4]]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
      tb.appendChild(tr);
    }
    box.appendChild(tb);
    return rows;
  }
  const qtyTable = (sep) => [['Lantai', 'Kategori', 'Uraian', 'Jumlah', 'Satuan']].concat(qtyRows($('#qAll').checked))
    .map((r) => r.map((v) => { const c = qtyCell(v); return sep === ';' && /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(sep)).join('\r\n');
  $('#mQty').onclick = () => togglePanel('#qtyPanel', buildQty);
  $('#qClose').onclick = () => closePanels();
  $('#qAll').onchange = () => buildQty();
  $('#qCopy').onclick = () => copyText(qtyTable('\t'), 'Rekap disalin — tempel di Excel');
  $('#qShare').onclick = async () => {
    const name = tabBase() + '_rekap.csv', f = new File(['\ufeff' + qtyTable(';')], name, { type: 'text/csv' });
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f], title: name }); return toast('Dibagikan: ' + name); } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Tersimpan di Download: ' + name);
  };

  // ---------- panel Properti (seperti AutoCAD) ----------
  // Semua objek terpilih: jenis, layer, warna. Satu objek: geometri (bisa diedit). Panjang dalam satuan tampilan (m/mm).
  let propKey = '';
  function buildProps(force) {
    const box = $('#propBody');
    const list = [...selIds].map(entById).filter(Boolean);
    const key = [...selIds].join(',') + '#' + entVer + '#' + settings.units + '#' + doc.layers.length;
    if (!force && key === propKey) return;
    propKey = key;
    box.textContent = '';
    if (!list.length) { box.innerHTML = '<p class="note">Pilih objek dulu (alat Pilih).</p>'; return; }
    const one = list.length === 1 ? list[0] : null;
    const K = settings.units === 'm' ? 1000 : 1, uL = settings.units === 'm' ? 'm' : 'mm', dec = settings.units === 'm' ? 4 : 1;
    const len = (v) => +(v / K).toFixed(dec), deg = (v) => +Geom.norm360(v).toFixed(2), m2 = (v) => (Math.abs(v) / 1e6).toFixed(3) + ' m²';
    const same = (arr) => arr.every((x) => x === arr[0]) ? arr[0] : null;
    const rows = [];
    const counts = {};
    for (const e of list) { const n = TYPE_NAME[e.type] || e.type; counts[n] = (counts[n] || 0) + 1; }
    rows.push({ label: 'Jenis', ro: one ? TYPE_NAME[one.type] || one.type : `${list.length} objek (${Object.entries(counts).map(([k, n]) => k + ' ' + n).join(', ')})` });
    rows.push({ label: 'Layer', kind: 'layer', value: same(list.map((e) => e.layer)), set: (v) => list.forEach((e) => { e.layer = v; }) });
    const ck = (e) => (e.tc != null ? 'tc' + e.tc : e.color ? String(e.color) : 'bylayer');
    rows.push({ label: 'Warna', kind: 'color', value: same(list.map(ck)), set: (v) => list.forEach((e) => {
      delete e.tc; delete e.color;
      if (v.startsWith('tc')) e.tc = +v.slice(2); else if (v !== 'bylayer') e.color = +v;
    }) });
    const num = (label, get, set, unit) => rows.push({ label: label + (unit ? ` (${unit})` : ''), kind: 'num', value: get(), set });
    const L = (label, get, set) => num(label, () => len(get()), set && ((v) => set(v * K)), uL);
    const ro = (label, v) => rows.push({ label, ro: v });
    if (one) {
      const e = one;
      switch (e.type) {
        case 'line': {
          L('X awal', () => e.a.x, (v) => { e.a.x = v; }); L('Y awal', () => e.a.y, (v) => { e.a.y = v; });
          L('X akhir', () => e.b.x, (v) => { e.b.x = v; }); L('Y akhir', () => e.b.y, (v) => { e.b.y = v; });
          L('Panjang', () => Geom.dist(e.a, e.b), (v) => { if (v > 0) e.b = Geom.setLineLength(e, v).b; });
          num('Sudut', () => deg(angDeg(e.a, e.b)), (v) => { const d = Geom.dist(e.a, e.b), r = v * Math.PI / 180; e.b = { x: e.a.x + d * Math.cos(r), y: e.a.y + d * Math.sin(r) }; }, '°');
          break;
        }
        case 'circle':
          L('Pusat X', () => e.c.x, (v) => { e.c.x = v; }); L('Pusat Y', () => e.c.y, (v) => { e.c.y = v; });
          L('Radius', () => e.r, (v) => { if (v > 0) e.r = v; }); L('Diameter', () => 2 * e.r, (v) => { if (v > 0) e.r = v / 2; });
          ro('Keliling', fmtLen(2 * Math.PI * e.r)); ro('Luas', m2(Math.PI * e.r * e.r));
          break;
        case 'arc':
          L('Pusat X', () => e.c.x, (v) => { e.c.x = v; }); L('Pusat Y', () => e.c.y, (v) => { e.c.y = v; });
          L('Radius', () => e.r, (v) => { if (v > 0) e.r = v; });
          num('Sudut awal', () => deg(e.a0), (v) => { e.a0 = v; }, '°'); num('Sudut akhir', () => deg(e.a1), (v) => { e.a1 = v; }, '°');
          ro('Panjang busur', fmtLen(Geom.entLength(e)));
          break;
        case 'pline':
          ro('Jumlah titik', String(e.pts.length));
          rows.push({ label: 'Tertutup', kind: 'check', value: !!e.closed, set: (v) => { e.closed = v && e.pts.length >= 3; } });
          ro('Panjang', fmtLen(Geom.entLength(e)));
          if (e.closed) ro('Luas', m2(Arch.area(e.pts)));
          break;
        case 'text':
          rows.push({ label: 'Isi', kind: 'text', value: e.text, set: (v) => { if (v.trim()) e.text = v; } });
          num('Tinggi huruf', () => +e.h.toFixed(1), (v) => { if (v > 0) e.h = v; }, 'mm');
          num('Rotasi', () => deg(e.rot || 0), (v) => { e.rot = v; }, '°');
          L('X', () => e.p.x, (v) => { e.p.x = v; }); L('Y', () => e.p.y, (v) => { e.p.y = v; });
          break;
        case 'wall':
          num('Tebal', () => e.t, (v) => { if (v > 0) e.t = v; }, 'mm');
          ro('Panjang (sumbu)', fmtLen(Geom.entLength(e)));
          break;
        case 'col':
          num('Lebar bx', () => e.bx, (v) => { if (v > 0) e.bx = v; }, 'mm'); num('Tinggi by', () => e.by, (v) => { if (v > 0) e.by = v; }, 'mm');
          num('Rotasi', () => deg(e.rot || 0), (v) => { e.rot = v; }, '°');
          L('Pusat X', () => e.c.x, (v) => { e.c.x = v; }); L('Pusat Y', () => e.c.y, (v) => { e.c.y = v; });
          break;
        case 'room':
          rows.push({ label: 'Nama', kind: 'text', value: e.name || '', set: (v) => { e.name = v; } });
          ro('Luas', m2(Arch.area(e.pts))); ro('Keliling', fmtLen(Geom.entLength({ type: 'pline', pts: e.pts, closed: true })));
          break;
        case 'dim':
          ro('Ukuran', Geom.dimLabel(e, doc.dimUnits));
          break;
      }
    } else {
      const tot = list.reduce((a, e) => a + (['line', 'pline', 'arc', 'wall'].includes(e.type) ? Geom.entLength(e) : 0), 0);
      if (tot > 0) ro('Panjang total', fmtLen(tot));
    }
    for (const r of rows) {
      const row = document.createElement('label'); row.className = 'prow';
      const lb = document.createElement('span'); lb.className = 'pl'; lb.textContent = r.label; row.appendChild(lb);
      let inp;
      if (r.ro != null) { inp = document.createElement('span'); inp.className = 'pv'; inp.textContent = r.ro; }
      else if (r.kind === 'layer') {
        inp = document.createElement('select');
        if (r.value == null) inp.add(new Option('(beragam)', ''));
        for (const l of doc.layers) inp.add(new Option(l.name, l.name));
        inp.value = r.value == null ? '' : r.value;
      } else if (r.kind === 'color') {
        inp = document.createElement('select');
        if (r.value == null) inp.add(new Option('(beragam)', ''));
        inp.add(new Option('ByLayer', 'bylayer'));
        const vals = PICK.map(String);
        if (r.value && r.value !== 'bylayer' && !vals.includes(r.value)) vals.unshift(r.value);
        for (const v of vals) {
          const o = new Option(v.startsWith('tc') ? 'RGB ' + ACI.rgbHex(+v.slice(2)) : 'ACI ' + v, v);
          o.style.color = v.startsWith('tc') ? ACI.rgbHex(+v.slice(2)) : ACI.hex(+v);
          inp.add(o);
        }
        inp.value = r.value == null ? '' : r.value;
        const sw = document.createElement('span'); sw.className = 'sw';
        const cur = r.value && r.value !== 'bylayer' ? (r.value.startsWith('tc') ? ACI.rgbHex(+r.value.slice(2)) : ACI.hex(+r.value)) : one ? ACI.of(null, layerOf(one.layer)) : 'transparent';
        sw.style.background = cur; row.appendChild(sw);
      } else if (r.kind === 'check') { inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = r.value; }
      else { inp = document.createElement('input'); inp.type = r.kind === 'num' ? 'text' : 'text'; if (r.kind === 'num') inp.inputMode = 'decimal'; inp.value = r.value; }
      if (r.set && r.ro == null) {
        inp.dataset.prop = r.label;
        inp.onchange = () => {
          let v = r.kind === 'check' ? inp.checked : inp.value;
          if (r.kind === 'num') { v = parseFloat(String(v).replace(',', '.')); if (!isFinite(v)) { toast('Angka tidak valid'); return buildProps(true); } }
          if ((r.kind === 'layer' || r.kind === 'color') && !v) return;
          commit(() => r.set(v));
          buildProps(true);
        };
      }
      row.appendChild(inp);
      box.appendChild(row);
    }
  }

  // ---------- tab file: buat, pindah, tutup, ganti nama ----------
  const P_name = (n) => String(n || '').trim() || stamp();
  const tabBase = () => (tabs.get(curTab) ? tabs.get(curTab).name : stamp()).replace(/\.(dxf|dwg)$/i, '');
  function saveTabs() {
    tabIdx.active = curTab;
    tabIdx.list = [...tabs.values()].map((t) => ({ id: t.id, name: t.name }));
    try { localStorage.setItem(KEY_TABS, JSON.stringify(tabIdx)); } catch (_) {}
  }
  function renameTab(id, name) { const t = tabs.get(id); if (!t || !name) return; t.name = name; saveTabs(); buildTabs(); }
  // simpan keadaan tab aktif ke objek tabnya
  function stashTab() {
    const t = tabs.get(curTab); if (!t) return;
    Object.assign(t, { doc, undo: undoStack, redo: redoStack, view: Object.assign({}, view), views: Object.assign({}, views),
                       nextId, bgImg, docInIdb });
  }
  async function loadTabDoc(t) {
    let d = loadJSON(dkey(t.id));
    t.docInIdb = false;
    if (d && d.idb) {
      toast('Memuat gambar…');
      try { const str = await idb.get(ikey(t.id), 60000); d = str && JSON.parse(str); t.docInIdb = !!d; }
      catch (_) { d = null; toast('Gagal memuat gambar besar'); }
    }
    if (!d || !d.layers || !d.ents) d = newDoc();
    if (!d.dimUnits) d.dimUnits = 'mm';
    t.doc = Space.migrate(d) || d;
  }
  let tabBusy = Promise.resolve();
  // pindah tab (berurutan: ketukan cepat beruntun tidak saling tumpang)
  function switchTab(id) { tabBusy = tabBusy.then(() => doSwitch(id)).catch(() => {}); return tabBusy; }
  async function doSwitch(id) {
    if (id === curTab || !tabs.has(id)) return;
    if (draft) cancelDraft();
    if (mode3d) set3d(false);
    clearSel(); closePanels(); lastId = null; chain = null; bgMode = null;
    await flushSave();
    stashTab();
    const t = tabs.get(id);
    if (!t.doc) await loadTabDoc(t);
    curTab = id;
    doc = t.doc; undoStack = t.undo || []; redoStack = t.redo || [];
    docInIdb = !!t.docInIdb; idbSaveT = null; bootIdb = false;
    for (const k of Object.keys(views)) delete views[k];
    Object.assign(views, t.views || {});
    nextId = t.nextId || doc.ents.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1;
    bgImg = t.bgImg || null;
    t.doc = null; t.undo = t.redo = null; t.bgImg = null;   // keadaan kini di variabel aktif
    refsCache = null; scene3d = null; resetBB();
    saveTabs();
    if (t.view) Object.assign(view, t.view); else fitAll();
    if (doc.bg && !bgImg) restorePhoto();
    refreshUI(); buildTabs(); render();
  }
  async function newTab(name, quiet) {
    let n = Math.max(tabIdx.seq || 2, 2);
    while (tabs.has('t' + n)) n++;
    const id = 't' + n; tabIdx.seq = n + 1;
    const d = Object.assign(newDoc(), { gridMm: doc.gridMm, dimUnits: doc.dimUnits });
    tabs.set(id, { id, name: name || stamp(), doc: d, undo: [], redo: [], docInIdb: false });
    try { localStorage.setItem(dkey(id), JSON.stringify(d)); } catch (_) {}
    await switchTab(id);
    if (!quiet) toast('Tab baru: ' + tabs.get(id).name);
    return id;
  }
  async function closeTab(id) {
    const t = tabs.get(id); if (!t) return;
    const ents = id === curTab ? doc.ents.length : t.doc ? t.doc.ents.length : -1;
    if (ents !== 0 && !confirm(`Tutup tab "${t.name}"? Gambarnya dihapus dari aplikasi (simpan DXF dulu bila perlu).`)) return;
    if (id === curTab) {
      const ids = [...tabs.keys()], i = ids.indexOf(id);
      if (ids.length === 1) await newTab(null, true);
      else await switchTab(ids[i + 1] || ids[i - 1]);
    }
    tabs.delete(id); saveTabs();
    try { localStorage.removeItem(dkey(id)); } catch (_) {}
    idb.del(ikey(id)).catch(() => {}); idb.del(bkey(id)).catch(() => {});
    buildTabs();
  }
  function buildTabs() {
    const box = $('#tabs'); box.textContent = '';
    for (const t of tabs.values()) {
      const el = document.createElement('div');
      el.className = 'tab' + (t.id === curTab ? ' on' : ''); el.dataset.tab = t.id; el.title = t.name + ' — tekan lama untuk ganti nama';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = t.name;
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.title = 'Tutup tab';
      x.onclick = (ev) => { ev.stopPropagation(); closeTab(t.id); };
      el.append(nm, x);
      let hold = null, held = false;
      el.onpointerdown = () => { held = false; hold = setTimeout(() => { held = true; askRename(t.id); }, 600); };
      el.onpointerup = el.onpointerleave = el.onpointercancel = () => clearTimeout(hold);
      el.onclick = () => { if (!held) switchTab(t.id); };
      el.ondblclick = () => askRename(t.id);
      box.appendChild(el);
    }
    const add = document.createElement('button'); add.id = 'tabAdd'; add.textContent = '+'; add.title = 'Gambar baru (tab baru)';
    add.onclick = () => newTab();
    box.appendChild(add);
    const on = box.querySelector('.tab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function askRename(id) {
    const t = tabs.get(id); if (!t) return;
    const n = (prompt('Nama tab:', t.name) || '').trim().replace(/[\\/:*?"<>|]/g, '_');
    if (n) renameTab(id, n);
  }

  // mulai
  saveTabs(); buildTabs();
  refreshUI();
  resize();
  restorePhoto();
  if (bootIdb) {
    toast('Memuat gambar…');
    idb.get(ikey(curTab), 60000).then((str) => {
      const d = str && JSON.parse(str);
      bootIdb = false;
      if (!d || !d.layers || !d.ents) return toast('Gambar besar tidak ditemukan');
      doc = d;
      nextId = doc.ents.reduce((m, e) => Math.max(m, e.id || 0), 0) + 1;
      afterDocSwap(); fitAll();
    }).catch(() => { bootIdb = false; toast('Gagal memuat gambar besar'); });
  }
  window.__sketch = { get doc() { return doc; }, get view() { return view; }, get sel() { return [...selIds]; }, setPhotoFile, setPlane, undo, flushSave, newTab, switchTab, closeTab,
    get tab() { return curTab; }, idle: () => tabBusy, get tabs() { return [...tabs.values()].map((t) => ({ id: t.id, name: t.name })); }, scene3d: () => scene(), drawNow: (full) => { if (full) baseKey = ''; cancelAnimationFrame(raf); draw(); } }; // untuk tes
})();

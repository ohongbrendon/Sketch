# Sketch DXF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Web app sketsa teknik untuk tablet + S Pen dengan garis lurus/snap dan ekspor DXF.

**Architecture:** Model vektor dalam mm (sumbu Y ke atas, seperti DXF). Logika murni di `js/geom.js` dan `js/dxf.js` (script klasik, global `Geom`/`DXF`, juga jalan di file://). UI, input, render, undo, autosave di `js/app.js` + `index.html`.

**Tech Stack:** HTML/CSS/JS vanilla, Canvas 2D, Pointer Events. Tes: `tests/tests.html` dijalankan Chrome headless lewat `tests/run_tests.py`; validasi DXF dengan Python `ezdxf`.

**Spec:** `docs/superpowers/specs/2026-12-20-sketch-dxf-design.md`

## Global Constraints
- Tanpa build tool / npm / framework. Bisa dibuka via file:// dan `python -m http.server`.
- Satuan dunia = mm. DXF `$INSUNITS` = 4 (mm). Format DXF AC1009 (R12) ASCII.
- `pointerType==='touch'` tidak pernah menggambar.
- Target: Chrome Android, Galaxy Tab S10 Lite.

## Data model (dipakai semua task)
```
Doc  = { layers:[{name, color /*ACI 1-255*/, visible}], cur /*layer name*/, gridMm, ents:[Ent] }
Ent  = {id, layer, type:'line',   a:{x,y}, b:{x,y}}
     | {id, layer, type:'pline',  pts:[{x,y}], closed:bool}
     | {id, layer, type:'circle', c:{x,y}, r}
     | {id, layer, type:'arc',    c:{x,y}, r, a0, a1}   // derajat, CCW dari a0 ke a1
```

## Review Focus
1. Garis panjang nol (ketuk pena tanpa gerak) → tidak membuat entitas.
2. Snap ke ujung garis menang atas grid bila keduanya dalam toleransi.
3. Busur 3 titik kolinear → ditolak (null), bukan NaN di DXF.
4. Nama layer dengan spasi/karakter aneh → disanitasi agar AutoCAD mau membuka.
5. Telapak tangan menyentuh saat pena aktif → tidak memicu undo / pan.

---

### Task 1: Geometri murni

**Files:** Create `js/geom.js`, `tests/tests.html`, `tests/run_tests.py`

**Interfaces — Produces (global `Geom`):**
- `dist(p,q) -> number`
- `constrainAngle(a, b, stepDeg) -> {x,y}` — b diputar ke kelipatan stepDeg terdekat dari a, panjang tetap.
- `findSnap(p, ents, tolMm, gridMm|null) -> {pt, kind:'end'|'mid'|'center'|'grid'}|null` — prioritas end > mid > center > grid.
- `fitCircle(pts) -> {c, r, err}` (err = deviasi radius rata-rata / r)
- `recognizeCircle(pts) -> {c,r}|null` — tertutup (jarak awal-akhir < 0.25·r) dan err < 0.12.
- `simplify(pts, tolMm) -> pts` (Ramer–Douglas–Peucker)
- `arcFrom3(p1,p2,p3) -> {c,r,a0,a1}|null` — busur dari p1 lewat p2 ke p3.
- `hitTest(p, ent, tolMm) -> boolean`
- `setLineLength(ent, lenMm) -> ent` — b digeser sepanjang arah a→b.
- `moveEnt(ent, dx, dy) -> ent` (salinan baru)

- [ ] Tes di `tests/tests.html` (harness mini `test(name, fn)`, `eq(a,b,eps)`; hasil tulis ke `<pre id=out>` diakhiri `PASS n/n` atau `FAIL`):
  - `constrainAngle({0,0},{10,1},90)` ≈ `{10.05,0}`; dengan 15° dari `{10,2.9}` → sudut 15°.
  - findSnap: titik dekat ujung garis & grid → kind `'end'`.
  - recognizeCircle pada 40 titik lingkaran r=50 → r≈50±1; pada huruf L → null.
  - arcFrom3 kolinear → null; `(10,0),(0,10),(-10,0)` → c=(0,0), r=10, a0=0, a1=180.
  - simplify garis lurus berderau 100 titik → 2 titik.
  - setLineLength garis (0,0)-(3,4) ke 10 → b=(6,8).
- [ ] `tests/run_tests.py`: jalankan Chrome `--headless=new --allow-file-access-from-files --dump-dom file:///…/tests/tests.html`, cetak isi `#out`, exit 1 bila tak ada `PASS`.
- [ ] Jalankan → FAIL; implementasi; jalankan → PASS.

### Task 2: Penulis DXF

**Files:** Create `js/dxf.js`, `tests/check_dxf.py`; Modify `tests/tests.html`

**Interfaces — Produces:** `DXF.write(doc) -> string`, `DXF.layerName(s) -> string` (huruf besar, selain `A-Z0-9_-` → `_`, kosong → `0`).
- Header `$ACADVER AC1009`, `$INSUNITS 4`; TABLES/LAYER semua layer (warna negatif bila tak terlihat); ENTITIES: LINE, POLYLINE(66=1, 70=1 bila closed)+VERTEX+SEQEND, CIRCLE, ARC; EOF. Baris `\r\n`.
- [ ] Tes JS: output memuat `LINE`, `EOF`, layer `MY_LAYER` dari nama `"my layer"`.
- [ ] `tests/check_dxf.py`: tes JS menulis DXF sampel ke `#dxf`; script ambil via dump-dom, `ezdxf.read` → hitung 1 LINE, 1 POLYLINE, 1 CIRCLE, 1 ARC, layer ada; exit 0.
- [ ] FAIL → implementasi → PASS.

### Task 3: Aplikasi (UI, input, render, simpan)

**Files:** Create `index.html`, `js/app.js`

**Interfaces — Consumes:** `Geom.*`, `DXF.write`.
- Tampilan: kanvas penuh; toolbar atas: Garis, Polyline, Persegi, Lingkaran, Busur, Bebas, Pilih | Snap, Ortho, Sudut15, Grid | Undo, Redo | Layer, Pengaturan, Ekspor DXF. Status bar bawah: panjang/sudut live, koordinat, mode.
- View: `{ox, oy, scale /*px per mm*/}`, Y dibalik. Grid adaptif (garis minor/mayor sesuai zoom).
- Input: pen/mouse menggambar; dua jari pan + pinch zoom; ketuk 2 jari (<250 ms, gerak < 10 px) undo, 3 jari redo; touch diabaikan selama pena menempel.
- Alat: Garis (drag → lurus; titik akhir jadi awal berikutnya bila goresan baru mulai dalam toleransi snap dari ujung terakhir — otomatis via snap end); Polyline (ketuk titik demi titik, ketuk ganda / tombol Selesai mengakhiri); Persegi (drag sudut-sudut → pline closed); Lingkaran (drag pusat→radius); Busur (3 ketukan); Bebas (simplify 0.5 mm·layar, lingkaran dikenali → circle).
- Toleransi snap 12 px layar. Panjang nol (< 1 px) dibuang.
- Pilih: ketuk → sorot; panel: hapus, ubah panjang (garis, prompt mm/m), ganti layer; drag untuk pindah.
- Layer panel: tambah, rename, warna ACI (palet 1–7 + 8, 9), sembunyikan, set aktif.
- Pengaturan: skala grid (mm per kotak, default 1000), satuan tampilan m/mm.
- Undo/redo: snapshot JSON doc, maks 100.
- Autosave localStorage `sketchdxf.doc` tiap perubahan; tombol Baru (konfirmasi).
- Ekspor: Blob `application/dxf`, nama `sketsa-YYYYMMDD-HHMM.dxf`.
- [ ] Implementasi.
- [ ] Verifikasi: Chrome headless `--screenshot` index.html tanpa error konsol (`--enable-logging=stderr`), lihat screenshot.
- [ ] Semua tes Task 1–2 tetap PASS.

### Task 4: Petunjuk pakai
**Files:** Create `README.md` — cara jalankan `python -m http.server 8000`, buka `http://<IP-PC>:8000` di tablet, daftar gestur.

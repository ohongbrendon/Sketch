# Sketsa DXF 3D (Lantai, UCS tampak, 3D) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lantai bertingkat, bidang gambar tampak (UCS), tampilan orbit 3D, dan DXF 3D di aplikasi Sketsa DXF.

**Architecture:** Setiap objek menyimpan `wp` (id bidang kerja) dan geometri 2D lokal; modul baru `Space` menghitung
transformasi lokal→dunia, `View3D` merakit & menggambar adegan 3D, `DXF` memakai `Space` untuk Z/thickness/OCS.
`app.js` hanya menampilkan/mengedit objek di bidang aktif.

**Tech Stack:** vanilla JS (global, tanpa build), Canvas 2D, Python 3 + ezdxf + openpyxl untuk tes/skrip.

**Spec:** `docs/superpowers/specs/2026-12-21-3d-lantai-ucs-design.md`

## Global Constraints
- Tanpa library/build baru; file JS klasik dengan global (`root.Space`, `root.View3D`).
- Satuan mm, Y ke atas; Z = elevasi. Lantai default `BASE` z=0; tinggi default lantai teratas 3500 mm.
- Gambar lama tanpa `planes` harus terbuka utuh (migrasi otomatis).
- DXF utama tetap R12 (AC1009); dilihat dari atas identik dengan versi sebelumnya.
- Teks UI bahasa Indonesia.

## Review Focus
1. Gambar lama di localStorage (tanpa `planes`/`wp`) → terbuka, semua objek di BASE, grid as global. (Task 1 test `migrate`)
2. Mengubah elevasi lantai → dinding/kolom lantai itu ikut naik, tinggi otomatis lantai bawah ikut berubah. (Task 1 test `heights`)
3. Garis tampak a→b vertikal/miring → transformasi & OCS benar (bukan hanya sejajar sumbu). (Task 1 & 2 test OCS)
4. Undo setelah ganti bidang/hapus tampak → bidang aktif tetap valid. (Task 5 e2e)
5. Alat Dinding/Ruang/Kolom dipakai di bidang tampak → ditolak dengan pesan, tidak membuat objek. (Task 5 e2e)

---

### Task 1: `js/space.js` — bidang kerja & transformasi
**Files:** Create `js/space.js`; Modify `tests/tests.html` (muat space.js, tes baru).

**Interfaces — Produces:**
- `Space.migrate(doc) -> doc` — tambah `planes=[{id:'L0',kind:'level',name:'BASE',z:0}]`, `wp='L0'` bila kosong; objek tanpa `wp` → `'L0'`, `gen==='gridas'` → `'*'`.
- `Space.plane(doc, id)`, `Space.levels(doc) -> level[] terurut z`, `Space.levelAbove(doc, lv) -> level|null`.
- `Space.toWorld(pl, p) -> {x,y,z}`; `Space.basis(pl) -> {o,u,v,n}` (vektor 3D; level: u=X,v=Y,n=Z; elev: u=arah a→b, v=Z, n=u×v).
- `Space.height(doc, e) -> mm` (wall/col: `e.hgt` bila ada, else levelAbove.z − z, else 3500).
- `Space.ocs(n) -> {ax, ay, az}` (arbitrary axis algorithm DXF); `Space.toOcs(n, w) -> {x,y,z}`.
- `Space.elevRefs(doc, pl) -> line ents (lokal)` — garis level (label nama) + garis as vertikal di perpotongan as dengan a→b.
- `Space.ghostCols(doc, pl)`/(dipakai Task 5) — kolom & dinding yang berada di garis tampak (toleransi ½ lebar) → rect lokal.

- [ ] Step 1: tes `migrate`, `toWorld level/elev (a=(1000,0) b=(1000,5000) → s=2000,t=300 = (1000,2000,300))`, `heights` (BASE 0, LT1 4000: dinding BASE → 4000; LT1 → 3500; ubah LT1 ke 4500 → 4500), `ocs((0,-1,0))` ortonormal & `az=n`, `elevRefs` (2 lantai + 3 as memotong → 5 garis).
- [ ] Step 2: jalankan `python tests/run_tests.py` → FAIL (Space undefined).
- [ ] Step 3: implementasi.
- [ ] Step 4: `python tests/run_tests.py` → PASS.

### Task 2: DXF 3D
**Files:** Modify `js/dxf.js`, `tests/tests.html`, `tests/run_tests.py`.
**Consumes:** Task 1. **Produces:** `DXF.write(doc)` 3D; `DXF.writeStr(doc)` + TEXT `KODE=z` layer LANTAI, kolom elevasi(30)+thickness(39); `DXF.writeArs(doc, wp?)` hanya bidang level `wp` (default `doc.wp` bila level, else level terendah).
- Level: LINE 30/31=z; POLYLINE 66/10/20/30=z; CIRCLE/ARC/TEXT 30=z. Wall faces & col POLYLINE/SOLID: 39=height.
- Elev: LINE titik dunia; pline → POLYLINE flag 8 (3D) VERTEX flag 32; circle/arc/text: OCS 210/220/230, koordinat OCS, sudut busur/teks dari proyeksi u ke OCS.
- [ ] Step 1: tes JS (sampleDoc + level LT1 z=4000 + tampak) & run_tests.py ezdxf: line LT1 z=4000; wall LINE thickness=tinggi; circle tampak extrusion≈n & `ocs_to_wcs(center)` = titik dunia; STR ada TEXT `LT1=4000` di LANTAI; audit 0.
- [ ] Step 2: FAIL → Step 3 implementasi → Step 4 PASS.

### Task 3: `tools/sketsa_ke_str.py` multi lantai
- Baca TEXT layer LANTAI `KODE=mm` → isi sheet LANTAI (Kode, Nama gambar=KODE, Elevasi m) bila kode belum ada.
- Kolom: elevasi (30) → level bawah, elevasi+thickness → level atas (cocokkan ±1 mm); tanpa data → `--level-bawah/--level-atas` (sekarang opsional; error jelas bila dibutuhkan tapi kosong).
- [ ] Tes: ekspor dari e2e (2 lantai) → KOLOM BASE→LT1 dan LT1→LT2, LANTAI terisi.

### Task 4: `js/view3d.js` — adegan & render 3D
**Produces:** `View3D.scene(doc, hidden:Set) -> {faces:[{pts3:[...], color, layer}], edges:[{a3,b3,color}], texts?}`;
`View3D.draw(ctx, scene, cam, W, H)`; `View3D.preset(name) -> {yaw,pitch}` untuk 'top','front','side','iso';
`View3D.fit(scene, cam, W, H)`. Kamera ortografik `{yaw,pitch,s,cx,cy,target}`; urutan muka by depth.
- Dinding: tiap muka Arch.wallFaces → quad tegak setinggi `Space.height`. Kolom: 4 sisi + tutup. Ruang: lantai. Garis/pline/busur/lingkaran: edges (busur 24 segmen).
- [ ] Tes: scene sampleDoc → jumlah muka = faces dinding + 5×kolom + ruang; titik atas dinding z = tinggi.

### Task 5: integrasi `app.js` + `index.html`
- `doc = Space.migrate(...)` saat muat/undo/baru. `curEnts()` = objek `wp===doc.wp` atau (`'*'` dan bidang level) & layer tampil — dipakai hitAt, erase, window, snap, intSnap, roomSegs, colsAtGrid, fitAll, draw.
- Objek baru: `e.wp = doc.wp` (prepEnt); grid as `'*'`.
- Rujukan samar (tidak tersimpan, ikut snap): denah → dinding/kolom lantai di bawah; tampak → `Space.elevRefs` + `ghostCols`.
- Toolbar: select bidang (`#planeSel`), tombol `#levelBtn` (panel `#levelPanel`: tambah lantai nama+elevasi, ubah, hapus bila kosong, hapus tampak + objeknya dengan konfirmasi), alat `ucs` ("Tampak": ketuk garis di denah → buat/aktifkan bidang tampak, nama dari teks bubble as terdekat bila garis as, else "Tampak n"), tombol `#view3dBtn`.
- Alat wall/room/col di bidang tampak → toast "Hanya di denah".
- selBar: `#selLevel` "Ke lantai…" (salin/pindah ke lantai lain), `#selHgt` "Tinggi" (wall/col; kosong = otomatis).
- Status: `Z <b>…</b>`.
- Mode 3D: `#cv` menggambar View3D; pena/1 jari = orbit, 2 jari = geser/zoom; bar `#v3Bar` (Atas/Depan/Samping/Iso/Kembali 2D).
- [ ] Tes e2e: migrasi doc lama; tambah LT1 4000 → dinding di LT1 punya wp LT1; dinding BASE tidak bisa dipilih dari LT1; UCS tampak di as 2 → bidang elev, garis diketik `0,0`→`@6,0` di Z 3000 → dunia benar; alat Dinding di tampak ditolak; 3D tombol → tidak error, scene > 0; undo setelah hapus tampak → bidang aktif valid; ekspor STR berisi 2 lantai.

### Task 6: PWA, README, dist
- `sw.js` FILES + space.js, view3d.js; README: Lantai, Tampak, 3D, ekspor; `python tools/buat_dist.py`.
- [ ] Tes: run_tests.py & e2e PASS, screenshot 2D tampak & 3D.

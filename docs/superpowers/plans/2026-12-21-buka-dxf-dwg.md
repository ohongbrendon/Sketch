# Buka DXF/DWG Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tombol Buka untuk .dxf/.dwg — pulih penuh untuk DXF aplikasi sendiri, geometri untuk DXF/DWG lain.

**Architecture:** `js/dxfread.js` (global `DXFRead`): `parse(text) → model` (header, layers, blocks, ents mentah) dan
`build(model) → {layers, ents, scale, skipped}` (entitas aplikasi, mm). `js/dwgread.js` (global `DWGRead`):
`fromDb(db) → model` (sama dengan parse) dan `load(arrayBuffer) → Promise<model>` (LibreDWG, import dinamis).
`DXF.write(doc, {embed:true})` menyisipkan `999 SKETSA1 <base64>`; `DXFRead.embedded(text) → doc|null`.

**Tech Stack:** JS vanilla (skrip klasik), LibreDWG web 0.9.16 (ES module + WASM), ezdxf untuk sampel uji, Chrome headless.

**Spec:** docs/superpowers/specs/2026-12-21-buka-dxf-dwg-design.md

## Global Constraints
- Tanpa build/npm; berkas vendor disalin apa adanya ke `lib/libredwg/{dist,wasm}/` + `lib/libredwg/LICENSE-GPL3.txt`.
- Simpan tetap DXF; komentar 999 per baris ≤ 240 karakter, prefiks `SKETSA1 `.
- Satuan internal mm. Faktor INSUNITS: 1→25.4, 2→304.8, 4→1, 5→10, 6→1000; 0/hilang → bentang < 500 ⇒ 1000, else 1.
- Semua perubahan dokumen lewat `commit()`.

## Review Focus
- DXF dengan CRLF / spasi di kode grup / file berakhir tanpa EOF → tetap terbaca.
- Teks non-ASCII (`\U+00B2`, UTF-8) pulih benar dari file sendiri dan dari AutoCAD.
- INSERT bersarang dengan mirror (skala negatif) → busur tidak terbalik.
- Embed rusak/terpotong → jatuh ke geometri, tidak crash.
- Sisipkan ke tampak (bidang elevasi) / ke lantai lain → objek masuk bidang aktif, id baru unik.

---

### Task 1: Embed + DXFRead (parse/build/embedded)
**Files:** Create `js/dxfread.js`; Modify `js/dxf.js`, `tests/tests.html`, `tests/run_tests.py`, `index.html` (script).
- [ ] Uji gagal dulu di tests.html: round-trip `DXF.write(doc3d,{embed:true})` → `DXFRead.embedded` sama dengan doc
  (planes, ents, layers); file tanpa embed → null; embed rusak → null; parse sampel buatan tangan berisi LINE,
  LWPOLYLINE+bulge, POLYLINE, CIRCLE, ARC (230=-1), TEXT, MTEXT `\P`, INSERT bersarang dengan mirror, paper space
  (67=1) dilewati, $INSUNITS 6 → ×1000, layer off → visible false.
- [ ] run_tests.py: sampel AutoCAD-gaya dari ezdxf (R2010: LWPOLYLINE, MTEXT, blok+INSERT, DIMENSION) ditulis ke
  `tests/out/ezdxf_sample.dxf`; tests.html memuatnya via fetch dan memeriksa jumlah & jenis entitas.
- [ ] Implementasi, jalankan `python tests/run_tests.py` → ALL OK. Commit.

### Task 2: DWG (LibreDWG vendor + DWGRead)
**Files:** Create `js/dwgread.js`, `lib/libredwg/...`; Modify `tests/tests.html`.
- [ ] Uji gagal: `DWGRead.fromDb(fakeDb)` (LINE, LWPOLYLINE, ARC, TEXT, INSERT + BLOCK_RECORD, LAYER off) →
  `DXFRead.build` menghasilkan entitas yang sama dengan versi DXF-nya.
- [ ] Implementasi; verifikasi manual di Chrome headless: buka satu .dwg lokal (tidak di-commit) → >0 entitas.
- [ ] Commit.

### Task 3: UI Buka + SW + README + e2e
**Files:** Modify `index.html`, `js/app.js`, `sw.js`, `README.md`, `tests/e2e.html`.
- [ ] e2e gagal dulu: buka DXF sendiri (Ganti) → planes/ents sama; Sisipkan DXF asing → masuk wp aktif, id unik,
  layer baru ditambah; Undo mengembalikan; gambar kosong → langsung ganti tanpa tanya.
- [ ] `#openBtn`, `#openFile` (tanpa accept agar Android tidak mengunci file), `#openPanel`
  (`#openReplace`, `#openInsert`, `#openCancel`); ekspor DXF memakai `{embed:true}`.
- [ ] sw.js: precache dxfread.js, dwgread.js; cache `sketsa-lib-0.9.16` untuk `/lib/` (cache-first, tidak dihapus).
- [ ] README: cara Buka. Jalankan run_tests + e2e → semua PASS. Commit.

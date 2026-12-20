# Buka DXF / DWG — rancangan singkat

**Tujuan:** pengguna bisa membuka lagi gambar yang sudah dikerjakan (DXF dari aplikasi ini) dan membuka DXF/DWG
dari AutoCAD sebagai bahan kerja; simpan tetap DXF.

## Yang disetujui (pengguna: "opsi A")
- Tombol **Buka** (.dxf / .dwg). Bila gambar sekarang tidak kosong → pilih **Ganti gambar sekarang** atau
  **Sisipkan ke lantai aktif** (atau Batal). Semua lewat `commit()` → bisa di-Undo.
- DXF hasil aplikasi ini: data sketsa asli (JSON, base64, UTF-8) disisipkan sebagai komentar `999 SKETSA1 …`
  di awal file. AutoCAD/ezdxf mengabaikan komentar. Bila ada → pulih penuh (lantai, dinding, ruang, kolom,
  tampak, grid as). Bila file sudah disimpan ulang di AutoCAD (komentar hilang) → geometri saja.
- DXF lain: LINE, LWPOLYLINE, POLYLINE/VERTEX (bulge → busur dipecah), CIRCLE, ARC, TEXT, MTEXT (per baris),
  INSERT (blok di-explode, bersarang, skala/rotasi/mirror), DIMENSION (bloknya), SOLID, ELLIPSE & SPLINE
  (didekati polyline). Layer + warna + linetype + nyala/mati. Paper space dilewati. Z diabaikan
  (diproyeksikan ke denah). Ekstrusi 230 = −1 (mirror OCS) ditangani.
- Satuan: `$INSUNITS` (1 in, 2 ft, 4 mm, 5 cm, 6 m). Tanpa satuan → tebakan: bila bentang gambar < 500 → meter.
  Setelah buka → zoom semua.
- DWG: LibreDWG web (`@mlightcad/libredwg-web` 0.9.16, GPL-3.0) di `lib/libredwg/`, dimuat malas
  (`import()` dinamis) hanya saat membuka .dwg. DwgDatabase dipetakan ke model mentah yang sama dengan
  pembaca DXF, lalu dibangun dengan fungsi yang sama.
- Service worker: berkas `lib/` disimpan di cache terpisah `sketsa-lib-0.9.16` (tidak dihapus saat versi
  aplikasi naik, cache-first) → ±8 MB diunduh sekali, lalu jalan offline.

## Pendekatan yang ditimbang
1. **Baca di aplikasi (dipilih, opsi A)** — semua lokal di tablet, offline; DWG baru/rumit kadang tidak sempurna.
2. Konversi DWG→DXF di laptop (ODA) lalu buka DXF — ringan, tapi butuh laptop.
3. Layanan konversi online — melanggar "offline & pribadi".

## Batasan
- Tanpa build step / npm (skrip klasik + global). `dxfread.js` & `dwgread.js` global `DXFRead`, `DWGRead`.
- Sisipkan file aplikasi sendiri: ambil objek di lantai aktif file itu + grid as global.
- Foto latar tidak ikut di dalam DXF.

## Diserahkan ke pembangun
- Detail pemetaan perataan teks (kiri-bawah vs tengah) dan jumlah segmen busur (≤10°).

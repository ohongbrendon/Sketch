# Sketch DXF — desain

## Tujuan
Aplikasi web pribadi untuk Galaxy Tab S10 Lite + S Pen: sketsa teknik cepat yang garisnya lurus/rapi seperti AutoCAD, lalu diekspor ke DXF untuk dibuka di AutoCAD.

## Goals
- Garis otomatis lurus, snap (endpoint, midpoint, grid), ortho & sudut 15°.
- Garis bersambung (LINE/PLINE), persegi panjang, lingkaran, busur (3 titik), coretan bebas (polyline halus).
- Skala grid (1 kotak = N m), panjang tampil saat menarik, ketuk objek → ketik panjang.
- Layer dengan warna ACI, pilih/hapus/pindah, undo/redo, pan/zoom dua jari.
- Ekspor DXF (mm): LINE, LWPOLYLINE, CIRCLE, ARC, layer. Autosave di browser.

## Non-goals
Brush raster, tekanan pena, animasi, teks, dimensi DXF, trim/offset.

## Anti-goals
Garis tidak lurus/tersambung akurat; DXF yang tidak bisa dibuka AutoCAD; telapak tangan ikut menggambar.

## Batasan
Hanya VS Code, tanpa Android Studio, tanpa build tool. Chrome Android. Satu `index.html` (HTML+CSS+JS vanilla). Dijalankan via `python -m http.server` atau file langsung.

## Approaches
1. **Web app vanilla satu file (dipilih)** — tanpa instalasi, mudah diedit di VS Code.
2. Kotlin native — performa stylus terbaik, tapi butuh Android Studio. Ditolak.
3. Flutter — butuh SDK & Android Studio. Ditolak.

## Keputusan desain
- Model data vektor dalam satuan mm (dunia), tampilan via transform view.
- Input: Pointer Events; `pointerType==='pen'` menggambar, `touch` hanya gestur (palm rejection). Mouse = pen (untuk uji di PC).
- Ketuk dua jari = undo, tiga jari = redo.
- Lingkaran: coretan tertutup di mode Bebas dikenali sebagai lingkaran bila deviasi radius kecil.
- DXF: format AC1009 (R12) ASCII dengan POLYLINE/VERTEX untuk kompatibilitas maksimal — *catatan builder*: R12 tidak punya LWPOLYLINE; pakai POLYLINE.

## Diserahkan ke builder
Gaya UI, toleransi snap (px layar), angka ambang pengenalan lingkaran.

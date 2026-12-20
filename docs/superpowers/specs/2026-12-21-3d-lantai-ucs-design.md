# Sketsa DXF 3D — Lantai, UCS tampak, tampilan 3D (desain)

## Maksud
Pengguna (insinyur struktur, tablet Galaxy Tab S10 Lite + S Pen) ingin sketsa tidak lagi datar: bangunan bertingkat
dengan level lantai, bisa menggambar di bidang tampak seperti UCS AutoCAD, dilihat dalam 3D, dan diekspor
sebagai DXF 3D. Tujuan akhir: data bertingkat yang bisa diteruskan ke alur ETABS (/strdxf, /3dcldxf).

## Sasaran
1. **Daftar Lantai** (mis. BASE ±0, LT1 +4.00, LT2 +8.00). Satu lantai aktif; gambar denah seperti biasa,
   objek otomatis berada di elevasi lantai itu.
2. **Tinggi dinding & kolom**: default sampai lantai di atasnya (lantai teratas: 3500 mm); bisa diisi manual.
3. **Tampilan 3D**: orbit (1 jari / pena), zoom & geser (2 jari), pandangan Atas / Depan / Samping / Iso.
4. **UCS tampak**: pilih satu garis (as) di denah → bidang gambar berputar menjadi bidang vertikal di garis itu
   (x lokal = sepanjang garis, y lokal = Z). Menggambar balok, atap, dll. dengan Z benar.
5. **DXF 3D**: garis dengan Z asli; dinding & kolom diekstrusi (thickness); objek di bidang tampak memakai
   OCS/3D. Ekspor /strdxf membawa daftar lantai serta level bawah/atas tiap kolom.

## Bukan sasaran
- Pemodelan solid / boolean, perspektif fotorealistik, hidden-line yang sempurna.
- Menggambar langsung di tampilan 3D (3D hanya untuk melihat).
- Balok dari tampak ke sheet BALOK strdxf (bisa menyusul).

## Anti-sasaran
- Menggambar denah 2D jadi lebih ribet atau lebih lambat dari sekarang.
- Gambar lama (tanpa lantai) rusak atau hilang saat dibuka.
- DXF yang dibuka di AutoCAD dari atas terlihat berbeda dari denah sekarang.

## Pendekatan yang dipertimbangkan
- **A. Bidang kerja (dipilih):** setiap objek menyimpan id bidang kerja (`wp`) dan geometri 2D lokal di bidang
  itu. Bidang = lantai (horizontal, z = elevasi lantai) atau tampak (vertikal di garis a→b). Semua kode 2D
  (snap, edit, trim, dinding, ruang) tetap bekerja tanpa diubah; dunia 3D dihitung saat render 3D dan ekspor.
  Ganti elevasi lantai → semua objeknya ikut naik.
- B. Koordinat 3D penuh per titik (x,y,z): seluruh geometri & edit harus ditulis ulang untuk 3D; berisiko tinggi.
- C. Hanya tampilan 3D dari denah (tanpa UCS): kecil, tapi tidak memenuhi "fitur WCS/UCS seperti AutoCAD".

## Rancangan
**Data.** `doc.planes = [{id, kind:'level', name, z} | {id, kind:'elev', name, a:{x,y}, b:{x,y}}]`,
`doc.wp` = bidang aktif. Objek: `wp` (id bidang) atau `'*'` (global: grid as, tampil di semua denah).
Dinding/kolom: `hgt` opsional (mm; kosong = otomatis). Gambar lama: dibuat lantai `BASE z=0`, semua objek
diberi `wp` lantai itu, objek grid as menjadi `'*'`.

**Transformasi.** Lantai: lokal (x,y) → dunia (x, y, z). Tampak: u = arah a→b (horizontal, satuan),
lokal (s,t) → dunia a + u·s + (0,0,t).

**Layar 2D.** Hanya objek di bidang aktif (+ global di denah) yang bisa dipilih/di-snap/diedit. Rujukan
samar (bisa di-snap, tidak tersimpan):
- denah: dinding & kolom lantai di bawahnya;
- tampak: garis level tiap lantai (horizontal, dengan label), garis as yang memotong garis tampak (vertikal),
  kolom & dinding yang terpotong/berada di garis tampak (persegi panjang setinggi elemen).
Status bar menampilkan Z. Alat Dinding/Ruang/Kolom hanya di denah.

**UI.** Pilihan bidang di toolbar: "Denah BASE", "Denah LT1", "Tampak as A"…; tombol **Lantai** membuka panel
(tambah, ubah nama & elevasi, hapus bila kosong, hapus tampak). Alat **UCS tampak**: ketuk garis di denah.
Pilih objek → **Ke lantai…** (salin/pindah ke lantai lain), dinding/kolom → **Tinggi**. Tombol **3D**
menggantikan kanvas dengan tampilan orbit; tombol pandangan Atas/Depan/Samping/Iso; kembali ke 2D.

**3D render.** Canvas 2D, proyeksi ortografik, painter's algorithm: muka dinding (dari Arch.wallFaces,
diekstrusi), kotak kolom, lantai ruang terisi, garis/busur/lingkaran sebagai kawat. Warna = warna layer,
diberi bayangan sesuai arah muka.

**DXF.** Objek denah: Z = elevasi lantai (LINE 30/31, POLYLINE elevasi, CIRCLE/ARC/TEXT 30). Dinding:
LINE muka dengan thickness (39) = tinggi; kolom: POLYLINE + SOLID dengan thickness. Dilihat dari atas sama
seperti sekarang. Objek tampak: LINE/POLYLINE 3D (flag 8); CIRCLE/ARC/TEXT dengan OCS (210/220/230,
arbitrary axis). Ekspor /strdxf: kolom dengan elevasi & thickness, plus TEXT `KODE=elevasi_mm` di layer
LANTAI. `tools/sketsa_ke_str.py`: baca layer LANTAI → isi sheet LANTAI (jika belum ada), level bawah/atas kolom
dari Z; argumen `--level-bawah/--level-atas` jadi cadangan untuk DXF lama. Ekspor /arsdxf: denah lantai aktif.

## Diserahkan ke pembuat
Warna/ikon, urutan menu, batas performa 3D (cukup untuk ratusan objek), cara menandai tampak di denah.

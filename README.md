# Sketsa DXF

Aplikasi sketsa teknik untuk tablet + S Pen. Garis otomatis lurus dan bersnap seperti AutoCAD, ekspor ke DXF (satuan mm).

## Menjalankan

**Cara A — lewat WiFi dari PC (disarankan saat mengembangkan)**
1. Di folder ini jalankan: `python -m http.server 8000`
2. Cari IP PC: `ipconfig` → "IPv4 Address" (mis. `192.168.1.10`).
3. Di Chrome tablet (WiFi yang sama) buka `http://192.168.1.10:8000`
4. Bila tidak terbuka, izinkan Python di Windows Firewall (jaringan Private).
5. Menu Chrome ⋮ → *Add to Home screen* agar tampil layar penuh.

**Cara B — tanpa PC**
Salin folder ini (`index.html` + folder `js`) ke tablet, buka `index.html` dengan Chrome.

> Gambar tersimpan otomatis di browser per alamat: gambar dari Cara A dan Cara B terpisah.

## Pasang di tablet (PWA, jalan tanpa internet)
Aplikasi diunggah sekali ke GitHub Pages (https gratis), lalu di-*install* di tablet. Setelah dibuka sekali, aplikasi jalan **offline** tanpa laptop.

**Sekali saja:**
1. Di laptop: `python tools/buat_dist.py` → folder `dist/` berisi file aplikasi saja (tanpa tes/dokumen).
2. Buat akun di github.com → **New repository** → nama mis. `sketsa-dxf`, pilih **Public** → Create.
3. Di halaman repo: **uploading an existing file** → seret **isi** folder `dist/` (index.html, sw.js, manifest.webmanifest, folder js & icons) → **Commit changes**.
4. Repo → **Settings → Pages** → Source: *Deploy from a branch*, Branch: `main` / `(root)` → Save. Tunggu 1–2 menit.
5. Di tablet buka Chrome: `https://<nama-akun>.github.io/sketsa-dxf/` → menu ⋮ → **Instal aplikasi** / *Tambahkan ke layar utama*.

**Update versi baru:** di VS Code → Source Control → Commit → Sync (repo GitHub ohongbrendon/Sketch, Pages dari `main`). Atau jalankan `python tools/buat_dist.py` lalu unggah ulang isi `dist/`. Di tablet, buka aplikasi sambil online → muncul pesan "Versi baru sudah diunduh" → tutup & buka lagi.

Catatan:
- Gambar tersimpan di tablet (penyimpanan browser), **tidak** ikut ke GitHub. Gambar dari alamat lain (mis. `http://10.x.x.x:8000`) tidak terbawa — ekspor DXF dulu.
- Hapus data situs / uninstall dari Chrome = gambar yang belum diekspor ikut hilang.
- Mode offline (service worker) hanya aktif di https. Saat dibuka dari laptop (localhost / IP lokal) aplikasi selalu memakai file terbaru.

## Pemakaian
| Aksi | Cara |
|---|---|
| Menggambar | S Pen (jari tidak menggambar) |
| Geser / zoom | 2 jari |
| Undo / Redo | ketuk 2 jari / ketuk 3 jari |
| Menyambung garis | mulai goresan di ujung garis lain (kotak hijau = snap ujung) |
| Ubah panjang | tombol *Ubah panjang terakhir*, atau Pilih → Panjang. Bisa ketik `4.5`, `4500mm`, `450cm` |
| Polyline | ketuk titik-titik; ketuk titik terakhir lagi / *Selesai* untuk berhenti; ketuk titik awal untuk menutup |
| Busur | 3 ketukan: awal, lewat, akhir |
| Teks baru | alat **Teks** → ketuk tempatnya (titik kiri-bawah huruf) → isi teks, tinggi huruf, sudut |
| Edit teks | alat **Pilih** → ketuk teks → ketuk lagi (atau *Edit teks*). Kosongkan teks / *Hapus teks* untuk menghapus |
| Layer aktif | pilih dari daftar layer di toolbar (atau tombol ☰ → ketuk baris layer). Objek baru masuk ke layer aktif |
| Kelola layer | tombol ☰ di samping daftar layer: tambah, ganti nama, warna, sembunyikan, hapus |
| Dimensi | alat **Dimensi** → ketuk titik 1, titik 2 (snap ke ujung), lalu ketuk letak garis dimensi. Pilih dimensi → ketuk lagi untuk ganti teksnya |
| Ketik panjang | alat **Garis**: ketuk titik awal (atau tarik garis pertama), arahkan pena, lalu ketik di kotak kiri-bawah: `4.5` (panjang ke arah pena), `4.5<30` (panjang & sudut), `@2,1.5` (relatif dx,dy), `x,y` (koordinat). Garis berikutnya menyambung otomatis. Berlaku juga di **Polyline** |
| Pilih banyak | alat **Pilih**: ketuk objek satu per satu (bertambah), atau tarik kotak di area kosong (kiri→kanan: yang di dalam kotak, kanan→kiri: yang tersentuh). ✕ = batal pilih |
| Copy / Pindah | pilih objek → Copy/Pindah → ketuk titik dasar → ketuk tujuan atau ketik jarak. Copy bisa berulang, tekan Selesai |
| Rotate | pilih → Rotate → ketuk pusat → ketuk arah atau ketik sudut (mis. `90`) |
| Mirror | pilih → Mirror → ketuk 2 titik garis cermin (objek asli tetap ada) |
| Offset | pilih 1 garis/polyline/lingkaran/busur → Offset → isi jarak di kotak bawah → ketuk sisi tujuan |
| Trim | alat **Trim** → ketuk bagian garis yang mau dibuang (dibatasi garis pemotong; polyline otomatis dipecah jadi garis) |
| Extend | alat **Extend** → ketuk dekat ujung garis → diperpanjang sampai objek terdekat |
| Grid as | tombol **Grid as** → isi jarak as X dan Y dalam mm (`6000, 6000, 4500` atau `3x6000`) → Buat grid. Layer AS (garis center), AS-BUBBLE, DIM. Membuat ulang mengganti grid lama |
| Foto latar | tombol **Foto** → ambil/pilih foto → **Skala (2 titik)**: ketuk 2 titik yang jaraknya diketahui, isi ukuran sebenarnya (bisa sekalian diluruskan) → jiplak di atasnya. Geser, transparansi, sembunyikan, hapus. Foto tidak ikut ke DXF |
| Menghapus dengan S Pen | alat **Penghapus** → gosok objek. Atau **tahan tombol samping S Pen** sambil menggosok, dari alat apa pun |
| Pindah layer | alat **Pilih** → ketuk objek → *Pindah layer* → pilih layer |
| Dinding | alat **Dinding** → pilih tebal (100–300 mm) di kotak bawah → ketuk titik di **sumbu** dinding atau ketik panjang/koordinat seperti Polyline. Ketuk titik awal untuk menutup. Dinding yang ujungnya bertemu disambung otomatis; pertemuan T (ujung dinding menempel di tengah dinding lain) dirapikan. Layer DINDING |
| Ruang | alat **Ruang** → ketuk di dalam ruangan yang tertutup dinding/garis → isi nama. Luas (m², diukur di sumbu dinding) tampil otomatis. Ketuk ruang yang sama lagi, atau Pilih → *Nama ruang*, untuk ganti nama. Layer RUANG |
| Kolom | alat **Kolom** → ketik ukuran di kotak bawah (`300x300`, atau `400` untuk bujur sangkar) → ketuk pusat kolom (snap ke perpotongan). Atau **Grid as** → *Kolom di semua perpotongan as*. Layer KOLOM |
| Kode kusen | alat **Teks** → ketuk di dekat dinding → chip P1/P2/P3/J1/J2/BV1 (atau ketik kode lain: P, PJ, J, BV, JL, D, W… + nomor) |
| Lantai | tombol **Lantai** → *+ Lantai baru* (nama = kode story ETABS, elevasi dalam m). Pilih bidang aktif di daftar sebelah tombol Lantai: "Denah BASE (+0.00)", "Denah LT1 (+4.00)", … Objek yang digambar masuk ke lantai aktif. Dinding & kolom lantai di bawahnya tampak samar dan bisa di-snap. Grid as tampil di semua lantai |
| Tinggi | dinding & kolom otomatis setinggi jarak ke lantai di atasnya (lantai teratas 3,5 m). Ubah: Pilih → *Tinggi* (kosongkan = otomatis) |
| Ke lantai | Pilih objek → *Ke lantai…* → pilih lantai (salin; centang *Pindah* untuk memindah) — praktis untuk lantai tipikal |
| Tampak (UCS) | alat **Tampak** → di denah, ketuk garis as / garis / dinding → bidang gambar berputar jadi tampak vertikal di garis itu (kiri→kanan = arah +X / +Y). Garis level tiap lantai, garis as yang memotong, serta kolom & dinding di garis itu tampil samar & bisa di-snap. Ketik koordinat seperti biasa: `x,y` = (jarak sepanjang garis, Z). Kembali ke denah lewat daftar bidang |
| 3D | tombol **3D** → putar dengan pena / 1 jari, geser & zoom 2 jari; tombol Atas / Depan / Samping / Iso; *Kembali 2D* |
| Ekspor | tombol **DXF** → pilih: *DXF untuk AutoCAD* (semua objek), *Untuk /arsdxf* (`…_ARS.dxf`), *Untuk /strdxf* (`…_STR.dxf`) |
| Properti | pilih objek → **Properti**: jenis, layer, warna (ByLayer/ACI) untuk banyak objek sekaligus; satu objek: koordinat, panjang, sudut, radius, luas, isi teks, tebal dinding, ukuran kolom — bisa diedit, bisa di-Undo |
| Ukur | alat **Ukur**: ketuk titik demi titik → ruas, ΔX/ΔY, sudut, total, luas & keliling (≥ 3 titik); ketuk di dalam ruang / polyline tertutup / lingkaran → luasnya. **Rekap volume**: luas ruang, dinding per tebal (panjang & luas), kolom per ukuran (jumlah & volume), panjang garis & luas per layer → salin ke Excel atau bagikan CSV |
| Bagikan | Ekspor → **Bagikan DXF** lewat menu share Android (WA, Drive, email). Bila browser menolak .dxf, dibagikan sebagai `.dxf.txt` (ganti nama setelah diterima) atau disimpan ke Download |
| Tab file | baris tab di bawah toolbar: ketuk untuk pindah gambar, **+** gambar baru, **×** tutup, tekan lama / ketuk dua kali untuk ganti nama (nama tab = nama awal file DXF). Tiap tab punya gambar, undo, tampilan, lantai aktif dan foto sendiri; semua tab tersimpan otomatis dan kembali saat aplikasi dibuka lagi |
| Buka | tombol **Buka** → pilih file `.dxf` / `.dwg` → *Buka di tab baru* atau *Sisipkan ke lantai aktif* (bisa di-Undo); tab kosong langsung dipakai. DXF dari aplikasi ini dibuka **lengkap** (lantai, dinding, ruang, kolom, tampak). DXF/DWG lain: garis, polyline, lingkaran, busur, teks, blok (di-explode), dimensi, dengan layer & warnanya; satuan dibaca dari file (bisa diganti di panel). Simpan tetap DXF |

Toggle: **Snap** (ujung/tengah/pusat/perpotongan ✕), **Ortho** (0/90°), **15°** (sudut kelipatan 15°), **Grid** (pembulatan titik & panjang mengikuti zoom; lihat "step" di status bar).
Pengaturan ⚙: ukuran 1 kotak grid (mm), satuan tampilan m/mm, satuan angka dimensi (mm/m), tinggi teks dimensi, gambar baru.

DXF: format R12 (AC1009), entitas LINE, POLYLINE, CIRCLE, ARC, TEXT (style STANDARD, termasuk rata tengah), jenis garis CONTINUOUS/CENTER/DASHED per layer. Dimensi diekspor sebagai LINE + TEXT (exploded, tidak asosiatif), layer ikut dengan warnanya. Huruf non-ASCII (², °, ×) ditulis sebagai kode \U+XXXX yang dibaca AutoCAD.

DXF 3D: objek denah berada di Z = elevasi lantainya; dinding (garis muka) & kolom diberi *thickness* setinggi elemen, jadi di AutoCAD dari atas tampak sama seperti denah dan di 3D (VIEW → SW Isometric, VISUALSTYLES) tampak berdiri. Objek di bidang tampak ditulis 3D (garis/polyline 3D, lingkaran/busur/teks dengan OCS).
Buka lagi: DXF dari tombol *DXF untuk AutoCAD* menyimpan salinan data sketsa sebagai komentar (`999 SKETSA1 …`) yang diabaikan AutoCAD. Bila file itu sudah disimpan ulang di AutoCAD, komentar hilang → yang terbuka geometrinya saja (garis/teks, tanpa dinding/ruang/lantai).
DWG: dibaca dengan LibreDWG (WASM, ±8 MB, `lib/libredwg/`, lisensi GPL-3.0) yang diunduh sekali lalu jalan offline. DWG versi baru atau yang rumit (arsir, objek 3D, xref, gambar) kadang tidak terbaca sempurna — bila gagal, simpan sebagai DXF di AutoCAD lalu buka DXF-nya. Gambar sangat besar (puluhan ribu objek) bisa melebihi batas simpan otomatis browser.
DXF dinding: garis muka kiri-kanan (LINE) per layer dinding. Kolom: POLYLINE tertutup + SOLID (terisi). Ruang: POLYLINE tertutup + TEXT nama + TEXT luas.

## Ekspor untuk skill
**/arsdxf** — `…_ARS.dxf` (R2000), untuk **lantai yang sedang aktif** (ekspor per lantai), berisi: ruang sebagai LWPOLYLINE tertutup (layer A-RUANG), nama ruang (A-RUANG-NAMA, huruf besar), kode kusen (A-KUSEN), garis as (AS). Dibaca langsung oleh `sketsa_dxf.py` skill arsdxf:
```
python arsdxf.py template INPUT_ARS.xlsx
python sketsa_dxf.py sketsa-…_ARS.dxf INPUT_ARS.xlsx      # isi sheet RUANG, BUKAAN, GRID
```
Catatan: skill arsdxf butuh `pip install shapely`.

**/strdxf** — `…_STR.dxf` (R12) berisi garis as (layer AS) + label bubble (AS-BUBBLE) + kolom semua lantai (KOLOM, dengan elevasi & tinggi) + daftar lantai (TEXT `KODE=elevasi_mm` di layer LANTAI). Isi ke INPUT_STR.xlsx dengan skrip di proyek ini:
```
python strdxf.py template INPUT_STR.xlsx
python tools/sketsa_ke_str.py sketsa-…_STR.dxf INPUT_STR.xlsx [--tipe K1] [--ganti]
```
Sheet LANTAI (kode yang belum ada ditambahkan, elevasi dalam m), GRID (label dari bubble) dan KOLOM (ID C1.., X, Y, level bawah/atas dari elevasi kolom, Dim X/Y, rotasi) terisi; `--ganti` mengosongkan GRID/KOLOM lama dulu. Kolom di lantai teratas belum punya level atas → tambahkan lantai atap di aplikasi (atau isi `--level-atas`). DXF lama tanpa daftar lantai perlu `--level-bawah BASE --level-atas LT1`. Pastikan tipe kolom ada di TIPE_KOLOM.

## Tes
- `python tests/run_tests.py` — tes geometri + validasi DXF dengan ezdxf.
- `python -m http.server 8765` lalu buka `http://localhost:8765/tests/e2e.html` — simulasi menggambar dengan pena/jari.
- `http://localhost:8765/tests/dwg.html?f=tests/out/sample.dwg` — uji pembaca DWG (salin sebuah .dwg ke `tests/out/`, tidak ikut git). e2e juga membuka `tests/out/sample.dwg` bila ada.

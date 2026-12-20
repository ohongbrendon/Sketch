#!/usr/bin/env python3
"""sketsa_ke_str.py - isi sheet GRID dan KOLOM INPUT_STR.xlsx (/strdxf) dari ekspor "Untuk /strdxf" aplikasi Sketsa DXF.

Isi DXF yang dibaca:
  - garis as  = LINE di layer AS (vertikal -> GRID arah X, horizontal -> GRID arah Y)
  - label as  = TEXT di layer AS-BUBBLE (teks terdekat dengan ujung garis as)
  - kolom     = POLYLINE/LWPOLYLINE tertutup 4 titik di layer KOLOM (pusat, Dim X, Dim Y, rotasi;
                elevasi = level bawah, elevasi + thickness = level atas)
  - lantai    = TEXT "KODE=elevasi_mm" di layer LANTAI -> sheet LANTAI (kode yang belum ada ditambahkan)

Pakai (INPUT_STR.xlsx dibuat dulu dengan `strdxf.py template INPUT_STR.xlsx`):
  python -I tools/sketsa_ke_str.py SKETSA_STR.dxf INPUT_STR.xlsx [--tipe K1] [--ganti]
DXF lama (tanpa layer LANTAI) perlu --level-bawah BASE --level-atas LT1.

--ganti  : kosongkan baris GRID/KOLOM lama dulu (default: menambah di bawahnya)
Koordinat tidak digeser: titik (0,0) aplikasi = perpotongan as pertama bila grid dibuat dengan tombol Grid as.
"""
import argparse
import math
import sys

import ezdxf
import openpyxl


def _snap(v, step):
    return round(v / step) * step if step else v


def read_sketch(path, snap):
    doc = ezdxf.readfile(path)
    k = {4: 1.0, 5: 10.0, 6: 1000.0, 1: 25.4, 0: 1.0}.get(doc.header.get('$INSUNITS', 4), 1.0)
    msp = doc.modelspace()
    xs, ys, labels, cols, levels = [], [], [], [], []
    for e in msp:
        t, layer = e.dxftype(), e.dxf.layer.upper()
        if t == 'LINE' and layer == 'AS':
            a, b = e.dxf.start, e.dxf.end
            a, b = (a[0] * k, a[1] * k), (b[0] * k, b[1] * k)
            if abs(a[0] - b[0]) < 1:
                xs.append((_snap((a[0] + b[0]) / 2, snap), a, b))
            elif abs(a[1] - b[1]) < 1:
                ys.append((_snap((a[1] + b[1]) / 2, snap), a, b))
        elif t == 'TEXT' and layer == 'LANTAI' and '=' in e.dxf.text:
            code, _, z = e.dxf.text.partition('=')
            try:
                levels.append((code.strip(), float(z) * k))
            except ValueError:
                pass
        elif t in ('TEXT', 'MTEXT') and layer == 'AS-BUBBLE':
            s = e.plain_text() if t == 'MTEXT' else e.dxf.text
            p = e.dxf.align_point if t == 'TEXT' and e.dxf.get('halign', 0) else e.dxf.insert
            labels.append((s.strip(), (p[0] * k, p[1] * k)))
        elif layer == 'KOLOM' and t in ('LWPOLYLINE', 'POLYLINE'):
            pts = [(p[0] * k, p[1] * k) for p in (e.get_points() if t == 'LWPOLYLINE' else e.points())]
            closed = e.closed if t == 'LWPOLYLINE' else e.is_closed
            if pts and pts[0] == pts[-1]:
                pts = pts[:-1]
            z0 = (e.dxf.elevation if t == 'LWPOLYLINE' else e.dxf.elevation.z) * k
            hz = e.dxf.get('thickness', 0) * k
            if closed and len(pts) == 4:
                cx = sum(p[0] for p in pts) / 4
                cy = sum(p[1] for p in pts) / 4
                dx = math.dist(pts[0], pts[1])
                dy = math.dist(pts[1], pts[2])
                rot = math.degrees(math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])) % 180
                if abs(rot - 90) < 0.01:               # persegi diputar 90° = tukar dimensi
                    dx, dy, rot = dy, dx, 0.0
                cols.append((_snap(cx, 1), _snap(cy, 1), round(dx), round(dy), round(rot, 2), z0, hz))

    def uniq(items):
        out = {}
        for v, a, b in items:
            out.setdefault(v, (a, b))
        return sorted(out.items())

    def label_for(ends, default):
        best, bd = None, float('inf')
        for s, p in labels:
            for q in ends:
                d = math.dist(p, q)
                if d < bd:
                    best, bd = s, d
        return best if best is not None and bd < 3000 else default

    grid = []
    for i, (x, (a, b)) in enumerate(uniq(xs)):
        grid.append((label_for((a, b), str(i + 1)), 'X', x))
    for i, (y, (a, b)) in enumerate(uniq(ys)):
        grid.append((label_for((a, b), chr(ord('A') + i)), 'Y', y))
    return grid, cols, sorted(levels, key=lambda v: v[1])


def level_at(levels, z):
    for code, lz in levels:
        if abs(lz - z) <= 1:
            return code
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('dxf')
    ap.add_argument('xlsx')
    ap.add_argument('--level-bawah', help='kode level bawah kolom (wajib untuk DXF tanpa layer LANTAI)')
    ap.add_argument('--level-atas', help='kode level atas kolom (wajib untuk DXF tanpa layer LANTAI)')
    ap.add_argument('--tipe', default='K1', help='tipe kolom untuk semua kolom (ubah per kolom di Excel)')
    ap.add_argument('--snap', type=float, default=1.0, help='pembulatan koordinat grid (mm)')
    ap.add_argument('--ganti', action='store_true', help='hapus isi GRID/KOLOM lama dulu')
    a = ap.parse_args()

    grid, cols, levels = read_sketch(a.dxf, a.snap)
    if not grid and not cols:
        sys.exit('Tidak ada garis as (layer AS) atau kolom (layer KOLOM) di ' + a.dxf)
    if cols and not levels and not (a.level_bawah and a.level_atas):
        sys.exit('DXF ini tidak berisi daftar lantai (layer LANTAI): isi --level-bawah dan --level-atas')

    rows, tanpa_atas = [], []
    for i, (x, y, dx, dy, rot, z0, hz) in enumerate(cols, 1):
        bawah = (level_at(levels, z0) if levels else None) or a.level_bawah
        atas = (level_at(levels, z0 + hz) if levels and hz else None) or a.level_atas
        if not atas:
            tanpa_atas.append('C%d (%s)' % (i, bawah))
        rows.append(['C%d' % i, x, y, bawah, atas, dx, dy, rot, 'R', a.tipe, 'dari Sketsa DXF'])

    wb = openpyxl.load_workbook(a.xlsx)
    G, K = wb['GRID'], wb['KOLOM']
    lantai_baru = []
    if levels and 'LANTAI' in wb.sheetnames:
        Ls = wb['LANTAI']
        ada = {str(r[0]).strip() for r in Ls.iter_rows(min_row=2, values_only=True) if r and r[0] is not None}
        for code, z in levels:
            if code not in ada:
                Ls.append([code, code, round(z / 1000, 4)])
                lantai_baru.append(code)
    if a.ganti:
        for ws in (G, K):
            if ws.max_row > 1:
                ws.delete_rows(2, ws.max_row - 1)
    for lab, arah, v in grid:
        G.append([lab, arah, v, 'dari Sketsa DXF'])
    for r in rows:
        K.append(r)
    wb.save(a.xlsx)
    nx = sum(1 for g in grid if g[1] == 'X')
    pasangan = sorted({'%s -> %s' % (r[3], r[4] or '?') for r in rows})
    print('GRID %d X + %d Y, KOLOM %d (%s, tipe %s) ditulis ke %s'
          % (nx, len(grid) - nx, len(cols), ', '.join(pasangan) or '-', a.tipe, a.xlsx))
    if lantai_baru:
        print('LANTAI ditambahkan: ' + ', '.join(lantai_baru) + ' (lengkapi kolom lain di sheet LANTAI)')
    if tanpa_atas:
        print('Level atas kosong untuk %s: tidak ada lantai di atasnya. Tambahkan lantai atap di aplikasi '
              'atau isi --level-atas.' % ', '.join(tanpa_atas))
    if cols:
        print('Ingat: pastikan semua kode level ada di sheet LANTAI dan tipe %s ada di TIPE_KOLOM.' % a.tipe)


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""sketsa_ke_str.py - isi sheet GRID dan KOLOM INPUT_STR.xlsx (/strdxf) dari ekspor "Untuk /strdxf" aplikasi Sketsa DXF.

Isi DXF yang dibaca:
  - garis as  = LINE di layer AS (vertikal -> GRID arah X, horizontal -> GRID arah Y)
  - label as  = TEXT di layer AS-BUBBLE (teks terdekat dengan ujung garis as)
  - kolom     = POLYLINE/LWPOLYLINE tertutup 4 titik di layer KOLOM (pusat, Dim X, Dim Y, rotasi)

Pakai (INPUT_STR.xlsx dibuat dulu dengan `strdxf.py template INPUT_STR.xlsx`):
  python -I tools/sketsa_ke_str.py SKETSA_STR.dxf INPUT_STR.xlsx --level-bawah BASE --level-atas LT1 [--tipe K1] [--ganti]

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
    xs, ys, labels, cols = [], [], [], []
    for e in msp:
        t, layer = e.dxftype(), e.dxf.layer.upper()
        if t == 'LINE' and layer == 'AS':
            a, b = e.dxf.start, e.dxf.end
            a, b = (a[0] * k, a[1] * k), (b[0] * k, b[1] * k)
            if abs(a[0] - b[0]) < 1:
                xs.append((_snap((a[0] + b[0]) / 2, snap), a, b))
            elif abs(a[1] - b[1]) < 1:
                ys.append((_snap((a[1] + b[1]) / 2, snap), a, b))
        elif t in ('TEXT', 'MTEXT') and layer == 'AS-BUBBLE':
            s = e.plain_text() if t == 'MTEXT' else e.dxf.text
            p = e.dxf.align_point if t == 'TEXT' and e.dxf.get('halign', 0) else e.dxf.insert
            labels.append((s.strip(), (p[0] * k, p[1] * k)))
        elif layer == 'KOLOM' and t in ('LWPOLYLINE', 'POLYLINE'):
            pts = [(p[0] * k, p[1] * k) for p in (e.get_points() if t == 'LWPOLYLINE' else e.points())]
            closed = e.closed if t == 'LWPOLYLINE' else e.is_closed
            if pts and pts[0] == pts[-1]:
                pts = pts[:-1]
            if closed and len(pts) == 4:
                cx = sum(p[0] for p in pts) / 4
                cy = sum(p[1] for p in pts) / 4
                dx = math.dist(pts[0], pts[1])
                dy = math.dist(pts[1], pts[2])
                rot = math.degrees(math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0])) % 180
                if abs(rot - 90) < 0.01:               # persegi diputar 90° = tukar dimensi
                    dx, dy, rot = dy, dx, 0.0
                cols.append((_snap(cx, 1), _snap(cy, 1), round(dx), round(dy), round(rot, 2)))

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
    return grid, cols


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('dxf')
    ap.add_argument('xlsx')
    ap.add_argument('--level-bawah', required=True, help='kode level bawah kolom (sesuai sheet LANTAI)')
    ap.add_argument('--level-atas', required=True, help='kode level atas kolom (sesuai sheet LANTAI)')
    ap.add_argument('--tipe', default='K1', help='tipe kolom untuk semua kolom (ubah per kolom di Excel)')
    ap.add_argument('--snap', type=float, default=1.0, help='pembulatan koordinat grid (mm)')
    ap.add_argument('--ganti', action='store_true', help='hapus isi GRID/KOLOM lama dulu')
    a = ap.parse_args()

    grid, cols = read_sketch(a.dxf, a.snap)
    if not grid and not cols:
        sys.exit('Tidak ada garis as (layer AS) atau kolom (layer KOLOM) di ' + a.dxf)

    wb = openpyxl.load_workbook(a.xlsx)
    G, K = wb['GRID'], wb['KOLOM']
    if a.ganti:
        for ws in (G, K):
            if ws.max_row > 1:
                ws.delete_rows(2, ws.max_row - 1)
    for lab, arah, v in grid:
        G.append([lab, arah, v, 'dari Sketsa DXF'])
    for i, (x, y, dx, dy, rot) in enumerate(cols, 1):
        K.append(['C%d' % i, x, y, a.level_bawah, a.level_atas, dx, dy, rot, 'R', a.tipe, 'dari Sketsa DXF'])
    wb.save(a.xlsx)
    nx = sum(1 for g in grid if g[1] == 'X')
    print('GRID %d X + %d Y, KOLOM %d (%s -> %s, tipe %s) ditulis ke %s'
          % (nx, len(grid) - nx, len(cols), a.level_bawah, a.level_atas, a.tipe, a.xlsx))
    if cols:
        print('Ingat: pastikan kode level %s dan %s ada di sheet LANTAI, dan tipe %s ada di TIPE_KOLOM.'
              % (a.level_bawah, a.level_atas, a.tipe))


if __name__ == '__main__':
    main()

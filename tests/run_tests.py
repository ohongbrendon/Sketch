"""Run tests/tests.html in headless Chrome and check the DXF sample with ezdxf.

Usage: python tests/run_tests.py
"""
import html
import json
import tempfile
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
CHROME_CANDIDATES = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def chrome() -> str:
    for c in CHROME_CANDIDATES:
        if pathlib.Path(c).exists():
            return c
    sys.exit("Chrome/Edge not found")


def dump_dom(page: pathlib.Path) -> str:
    out = subprocess.run(
        [chrome(), "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
         "--virtual-time-budget=3000", "--dump-dom", page.as_uri()],
        capture_output=True, text=True, encoding="utf-8", timeout=60,
    )
    return out.stdout


def pre(dom: str, id_: str) -> str:
    m = re.search(rf'<pre id="{id_}">(.*?)</pre>', dom, re.S)
    return html.unescape(m.group(1)) if m else ""


def make_ezdxf_sample() -> None:
    """DXF gaya AutoCAD (R2010) untuk uji tombol Buka: ditulis sebagai tests/out/ezdxf_sample.js."""
    import io
    import ezdxf
    doc = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = 4
    doc.layers.add("A-WALL", color=3)
    doc.layers.add("A-TEXT", color=2)
    msp = doc.modelspace()
    msp.add_lwpolyline([(0, 0), (6000, 0), (6000, 4000), (0, 4000)], close=True, dxfattribs={"layer": "A-WALL"})
    msp.add_lwpolyline([(0, 0, 0, 0, 0.5), (1000, 0)], format="xyseb", dxfattribs={"layer": "A-WALL"})
    msp.add_line((0, 0), (0, 5000))
    msp.add_line((1000, 0), (1000, 5000))
    msp.add_line((2000, 0), (2000, 5000))
    msp.add_circle((3000, 2000), 300)
    msp.add_mtext("Ruang Tamu", dxfattribs={"layer": "A-TEXT", "char_height": 250, "insert": (2000, 2000)})
    msp.add_text("K1", height=200, dxfattribs={"layer": "A-TEXT", "insert": (500, 500)})
    blk = doc.blocks.new("KOL")
    blk.add_circle((0, 0), 150)
    blk.add_line((-150, 0), (150, 0))
    msp.add_blockref("KOL", (6000, 4000), dxfattribs={"rotation": 45})
    dim = msp.add_linear_dim(base=(0, -800), p1=(0, 0), p2=(5000, 0), override={"dimlfac": 1, "dimtxt": 250})
    dim.render()
    buf = io.StringIO()
    doc.write(buf)
    out = ROOT / "out"
    out.mkdir(exist_ok=True)
    (out / "ezdxf_sample.js").write_text("window.EZ_SAMPLE = " + json.dumps(buf.getvalue()) + ";\n", encoding="utf-8")


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    make_ezdxf_sample()
    dom = dump_dom(ROOT / "tests.html")
    out = pre(dom, "out")
    print(out or "(no output: script error?)")
    ok = bool(re.search(r"^PASS \d+/\d+$", out, re.M))


    raw = pre(dom, "dxf")
    dxf_text = json.loads(raw) if raw else ""
    try:
        import ezdxf
        # tulis ke file persis seperti yang diunduh browser (CRLF), lalu baca seperti AutoCAD
        with tempfile.TemporaryDirectory() as td:
            path = pathlib.Path(td) / "sample.dxf"
            path.write_bytes(dxf_text.encode("utf-8"))
            doc = ezdxf.readfile(str(path))
        msp = doc.modelspace()
        counts = {t: len(msp.query(t)) for t in ("LINE", "POLYLINE", "CIRCLE", "ARC", "TEXT")}
        layer_ok = "MY_LAYER" in doc.layers
        print("ezdxf:", counts, "layer MY_LAYER:", layer_ok)
        # dimensi di-explode: +5 LINE, +1 TEXT di layer DIM
        as_ok = doc.layers.get("AS").dxf.linetype == "CENTER" and "CENTER" in doc.linetypes
        as_txt = [t for t in msp.query("TEXT") if t.dxf.layer == "AS"]
        print("AS ltype CENTER:", as_ok, "AS text align:", [(t.dxf.halign, t.dxf.valign) for t in as_txt])
        if not as_ok or not as_txt or (as_txt[0].dxf.halign, as_txt[0].dxf.valign) != (1, 2):
            ok = False
        # +1 garis as, +8 muka dinding; +2 POLYLINE (kolom, ruang); +3 TEXT (nama, luas, P1); +1 SOLID
        print("SOLID:", len(msp.query("SOLID")))
        if len(msp.query("SOLID")) != 1:
            ok = False
        if counts != {"LINE": 15, "POLYLINE": 3, "CIRCLE": 1, "ARC": 1, "TEXT": 6} or not layer_ok:
            ok = False
        dim_txt = [t for t in msp.query("TEXT") if t.dxf.layer == "DIM"]
        print("dim text:", [(t.dxf.text, t.dxf.halign, tuple(t.dxf.align_point)[:2]) for t in dim_txt])
        if len(dim_txt) != 1 or dim_txt[0].dxf.text != "4500" or dim_txt[0].dxf.halign != 1:
            ok = False
        txt = [t for t in msp.query("TEXT") if t.dxf.layer == "MY_LAYER"][0]
        # AutoCAD menerjemahkan \U+XXXX menjadi karakter Unicode
        decoded = re.sub(r"\\U\+([0-9A-Fa-f]{4})", lambda m: chr(int(m.group(1), 16)), txt.dxf.text)
        print("text:", decoded, txt.dxf.height, txt.dxf.rotation, txt.dxf.layer)
        if decoded != "Kolom K1 30×30" or txt.dxf.height != 250 or txt.dxf.rotation != 90:
            ok = False
        errors = len(doc.audit().errors)
        print("audit errors:", errors)
        if errors:
            ok = False
    except Exception as e:  # noqa: BLE001
        print("ezdxf FAIL:", e)
        ok = False

    try:
        ok = check_3d(pre(dom, "dxf3d"), pre(dom, "str3d")) and ok
    except Exception as e:  # noqa: BLE001
        print("3D FAIL:", repr(e))
        ok = False

    try:
        ok = check_str_script(pre(dom, "str3d"), pre(dom, "str")) and ok
    except Exception as e:  # noqa: BLE001
        print("sketsa_ke_str FAIL:", repr(e))
        ok = False

    print("ALL OK" if ok else "FAILED")
    return 0 if ok else 1


def _read(raw):
    import ezdxf
    with tempfile.TemporaryDirectory() as td:
        path = pathlib.Path(td) / "x.dxf"
        path.write_bytes(json.loads(raw).encode("utf-8"))
        return ezdxf.readfile(str(path))


def check_3d(raw3d, rawstr) -> bool:
    """DXF 3D: Z lantai, thickness dinding/kolom, objek tampak via OCS, daftar lantai di STR."""
    from ezdxf.math import Vec3
    import math
    fails = []

    def chk(cond, what):
        if not cond:
            fails.append(what)

    def close(a, b, e=1e-3):
        return (Vec3(a) - Vec3(b)).magnitude < e

    doc = _read(raw3d)
    msp = doc.modelspace()
    lines = msp.query("LINE")
    l1 = [l for l in lines if l.dxf.layer == "0"]
    chk(l1 and close(l1[0].dxf.start, (0, 0, 4000)) and close(l1[0].dxf.end, (1000, 0, 4000)), "garis LT1 di z=4000")
    walls = [l for l in lines if l.dxf.layer == "DINDING"]
    chk(walls and all(abs(l.dxf.thickness - 4000) < 1e-6 and abs(l.dxf.start.z) < 1e-9 for l in walls),
        "muka dinding BASE thickness 4000")
    cols = sorted([p for p in msp.query("POLYLINE") if p.dxf.layer == "KOLOM"], key=lambda p: p.dxf.elevation.z)
    chk(len(cols) == 2 and abs(cols[0].dxf.elevation.z) < 1e-9 and abs(cols[1].dxf.elevation.z - 4000) < 1e-9,
        "elevasi kolom 0 & 4000")
    chk(len(cols) == 2 and abs(cols[0].dxf.thickness - 4000) < 1e-9 and abs(cols[1].dxf.thickness - 3500) < 1e-9,
        "thickness kolom 4000 & 3500")
    sol = msp.query("SOLID")
    chk(len(sol) == 2 and sorted(round(s.dxf.thickness) for s in sol) == [3500, 4000], "SOLID kolom thickness")
    beam = [l for l in lines if l.dxf.layer == "BALOK"]
    chk(beam and close(beam[0].dxf.start, (0, 0, 4000)) and close(beam[0].dxf.end, (0, 5000, 4000)), "garis tampak 3D")
    c = msp.query("CIRCLE")[0]
    chk(close(c.dxf.extrusion, (1, 0, 0)), "extrusion lingkaran tampak")
    chk(close(c.ocs().to_wcs(c.dxf.center), (0, 2000, 3000)), "pusat lingkaran tampak WCS")
    a = msp.query("ARC")[0]
    o = a.ocs()

    def arc_pt(ang):
        r = math.radians(ang)
        cc = a.dxf.center
        return o.to_wcs(Vec3(cc.x + a.dxf.radius * math.cos(r), cc.y + a.dxf.radius * math.sin(r), cc.z))
    chk(close(arc_pt(a.dxf.start_angle), (0, 1000, 0)) and close(arc_pt(a.dxf.end_angle), (0, 0, 1000)), "busur tampak")
    t = [t for t in msp.query("TEXT") if t.dxf.text == "B1"][0]
    to = t.ocs()
    chk(close(to.to_wcs(t.dxf.insert), (0, 1000, 4200)), "teks tampak posisi")
    r = math.radians(t.dxf.rotation)
    chk(close(to.to_wcs(Vec3(math.cos(r), math.sin(r), 0)), (0, 1, 0)), "teks tampak arah")
    pl3 = [p for p in msp.query("POLYLINE") if p.is_3d_polyline]
    chk(len(pl3) == 1 and close(list(pl3[0].points())[1], (0, 1000, 1000)), "polyline 3D tampak")
    asl = [l for l in lines if l.dxf.layer == "AS"]
    chk(asl and abs(asl[0].dxf.start.z) < 1e-9, "garis as di BASE")
    chk(len(doc.audit().errors) == 0, "audit 3D")

    st = _read(rawstr)
    sm = st.modelspace()
    lv = sorted(t.dxf.text for t in sm.query("TEXT") if t.dxf.layer == "LANTAI")
    chk(lv == ["BASE=0", "LT1=4000"], "STR daftar lantai " + str(lv))
    scol = [p for p in sm.query("POLYLINE") if p.dxf.layer == "KOLOM"]
    chk(sorted((round(p.dxf.elevation.z), round(p.dxf.thickness)) for p in scol) == [(0, 4000), (4000, 3500)], "STR kolom z/tinggi")
    print("3D:", "OK" if not fails else "FAIL " + "; ".join(fails))
    return not fails


def check_str_script(raw3d, rawold) -> bool:
    """tools/sketsa_ke_str.py: lantai & level kolom dari DXF 3D; DXF lama butuh --level-*."""
    import openpyxl
    script = ROOT.parent / "tools" / "sketsa_ke_str.py"
    fails = []
    with tempfile.TemporaryDirectory() as td:
        td = pathlib.Path(td)

        def book():
            wb = openpyxl.Workbook()
            wb.active.title = "LANTAI"
            wb["LANTAI"].append(["Kode (story ETABS)", "Nama gambar", "Elevasi (m)", "Prefix balok"])
            wb["LANTAI"].append(["BASE", "BASE", 0, ""])
            wb.create_sheet("GRID").append(["Label", "Arah", "Koordinat (mm)", "Keterangan"])
            wb.create_sheet("KOLOM").append(["ID", "X (mm)", "Y (mm)", "Level bawah", "Level atas", "Dim X", "Dim Y", "Rot", "Bentuk", "Tipe", "Ket"])
            x = td / "in.xlsx"
            wb.save(x)
            return x

        def run(raw, *args):
            d = td / "s.dxf"
            d.write_bytes(json.loads(raw).encode("utf-8"))
            x = book()
            r = subprocess.run([sys.executable, str(script), str(d), str(x), *args], capture_output=True, text=True, encoding="utf-8")
            return r, x

        r, x = run(raw3d)
        if r.returncode:
            fails.append("3D exit %d: %s" % (r.returncode, r.stderr.strip()[-200:]))
        else:
            wb = openpyxl.load_workbook(x)
            lan = [tuple(row[:3]) for row in wb["LANTAI"].iter_rows(min_row=2, values_only=True)]
            kol = sorted(tuple(row[3:5]) for row in wb["KOLOM"].iter_rows(min_row=2, values_only=True))
            if lan != [("BASE", "BASE", 0), ("LT1", "LT1", 4)]:
                fails.append("LANTAI " + str(lan))
            if kol != [("BASE", "LT1"), ("LT1", None)]:
                fails.append("KOLOM level " + str(kol))
            if "LT1" not in r.stdout or "atap" not in r.stdout.lower():
                fails.append("peringatan kolom teratas: " + r.stdout)
        r, _ = run(rawold)
        if r.returncode == 0:
            fails.append("DXF lama tanpa --level-* harus error")
        r, x = run(rawold, "--level-bawah", "BASE", "--level-atas", "LT1")
        kol = [tuple(row[3:5]) for row in openpyxl.load_workbook(x)["KOLOM"].iter_rows(min_row=2, values_only=True)]
        if r.returncode or kol != [("BASE", "LT1")]:
            fails.append("DXF lama dengan --level-*: %s %s" % (r.stderr[-200:], kol))
    print("sketsa_ke_str:", "OK" if not fails else "FAIL " + "; ".join(fails))
    return not fails


if __name__ == "__main__":
    sys.exit(main())

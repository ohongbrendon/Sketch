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


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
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

    print("ALL OK" if ok else "FAILED")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())

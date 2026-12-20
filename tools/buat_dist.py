"""Kumpulkan file aplikasi (tanpa tes/dokumen/skrip) ke folder dist/ untuk diunggah ke GitHub Pages.

  python tools/buat_dist.py

Setiap kali dijalankan, VERSION di sw.js dinaikkan otomatis supaya tablet mengambil versi baru.
"""
import pathlib, re, shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
FILES = ["index.html", "manifest.webmanifest", "sw.js", "js", "icons"]


def bump_version():
    sw = ROOT / "sw.js"
    s = sw.read_text(encoding="utf-8")
    m = re.search(r"const VERSION = 'sketsa-dxf-v(\d+)';", s)
    if not m:
        raise SystemExit("VERSION tidak ditemukan di sw.js")
    n = int(m.group(1)) + 1
    sw.write_text(s.replace(m.group(0), f"const VERSION = 'sketsa-dxf-v{n}';"), encoding="utf-8")
    return n


def main():
    n = bump_version()
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()
    for name in FILES:
        src = ROOT / name
        if src.is_dir():
            shutil.copytree(src, DIST / name)
        else:
            shutil.copy2(src, DIST / name)
    (DIST / ".nojekyll").write_text("", encoding="utf-8")
    files = [p for p in DIST.rglob("*") if p.is_file()]
    print(f"dist/ siap: {len(files)} file, versi sketsa-dxf-v{n}")
    print("Unggah SEMUA isi folder dist/ ke repo GitHub (lihat README bagian 'Pasang di tablet').")


if __name__ == "__main__":
    main()

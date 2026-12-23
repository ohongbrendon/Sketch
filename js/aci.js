// Palet warna AutoCAD (ACI 1–255) persis seperti AutoCAD, plus true color 24-bit. Global: ACI
// hex(i) → '#rrggbb'; rgbHex(n) → '#rrggbb' dari 0xRRGGBB; nearest(n) → indeks ACI terdekat untuk 0xRRGGBB
(function (root) {
  'use strict';

  const BASE = [null, [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255],
    [255, 255, 255], [128, 128, 128], [192, 192, 192]];
  const GRAY = [0x33, 0x50, 0x69, 0x82, 0xbe, 0xff];   // 250–255
  const VAL = [255, 255, 204, 204, 153, 153, 127, 127, 76, 76];

  // 10–249: 24 rona tiap 15°, 10 variasi (terang/gelap; ganjil = setengah jenuh)
  function rgbOf(i) {
    if (i >= 1 && i <= 9) return BASE[i];
    if (i >= 250 && i <= 255) { const v = GRAY[i - 250]; return [v, v, v]; }
    if (i < 10 || i > 249) return null;
    const hue = Math.floor((i - 10) / 10) * 15, k = (i - 10) % 10, V = VAL[k];
    const lo = k % 2 ? V * 0.5 : 0;
    const ch = (f) => Math.floor(lo + (V - lo) * f);
    const sec = Math.floor(hue / 60), f = (hue % 60) / 60;
    const up = ch(f), down = ch(1 - f), hi = ch(1), mn = ch(0);
    return [[hi, up, mn], [down, hi, mn], [mn, hi, up], [mn, down, hi], [up, mn, hi], [hi, mn, down]][sec];
  }

  const hx = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
  const TABLE = [];
  for (let i = 1; i <= 255; i++) TABLE[i] = hx(rgbOf(i));

  const hex = (i) => TABLE[i] || TABLE[7];
  const rgbHex = (n) => hx([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  function nearest(n) {
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    let best = 7, bd = Infinity;
    for (let i = 1; i <= 255; i++) {
      const c = rgbOf(i), d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  // warna tampilan objek: true color > warna objek (ACI) > warna layer
  const of = (e, layer) => e && e.tc != null ? rgbHex(e.tc) : e && e.color ? hex(e.color)
    : layer && layer.tc != null ? rgbHex(layer.tc) : hex(layer ? layer.color : 7);

  root.ACI = { hex, rgbHex, nearest, of, rgbOf };
})(typeof window !== 'undefined' ? window : globalThis);

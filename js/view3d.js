// Tampilan 3D (hanya lihat): adegan dari dokumen + proyeksi ortografik + painter's algorithm.
// Bergantung pada Geom, Arch, Space. Global: View3D
(function (root) {
  'use strict';
  const G = root.Geom, A = root.Arch, S = root.Space;
  const D2R = Math.PI / 180;

  // ---------- adegan ----------
  // faces: {kind, pts:[{x,y,z}], color, layer, src}; edges: {a, b, color, layer, src}
  function scene(doc, hidden, colorOf) {
    const faces = [], edges = [];
    const vis = (e) => !hidden.has(e.layer);
    const planes = doc.planes || [];
    const plOf = (e) => planes.find((p) => p.id === e.wp) || S.levels(doc)[0];
    const lowZ = S.levels(doc)[0].z;
    const W = (e, p) => (e.wp === '*' ? { x: p.x, y: p.y, z: lowZ } : S.toWorld(plOf(e), p));
    const edge = (e, a, b) => edges.push({ a: W(e, a), b: W(e, b), color: colorOf(e.layer), layer: e.layer, src: e.id });
    const ring = (e, pts, closed) => { for (let i = 0; i + 1 < pts.length; i++) edge(e, pts[i], pts[i + 1]); if (closed && pts.length > 2) edge(e, pts[pts.length - 1], pts[0]); };
    const arcPts = (c, r, a0, a1, n) => { const out = []; for (let k = 0; k <= n; k++) out.push(G.polar(c, r, a0 + (a1 - a0) * k / n)); return out; };

    // dinding: per lantai (pertemuan T rapi), tiap muka diekstrusi setinggi dinding
    const groups = new Map();
    for (const w of doc.ents) {
      if (w.type !== 'wall' || !vis(w) || !S.isLevel(plOf(w))) continue;
      if (!groups.has(w.wp)) groups.set(w.wp, []);
      groups.get(w.wp).push(w);
    }
    for (const ws of groups.values()) {
      const byId = new Map(ws.map((w) => [w.id, w]));
      let fs = [];
      try { fs = A.wallFaces(ws, 1); } catch (_) { fs = []; }
      for (const f of fs) {
        const w = byId.get(f.wallId); if (!w) continue;
        const z0 = S.baseZ(doc, w), z1 = z0 + S.height(doc, w);
        faces.push({ kind: 'wall', src: w.id, layer: w.layer, color: colorOf(w.layer),
                     pts: [{ x: f.a.x, y: f.a.y, z: z0 }, { x: f.b.x, y: f.b.y, z: z0 }, { x: f.b.x, y: f.b.y, z: z1 }, { x: f.a.x, y: f.a.y, z: z1 }] });
      }
    }
    for (const e of doc.ents) {
      if (!vis(e)) continue;
      const pl = plOf(e);
      switch (e.type) {
        case 'col': {
          if (!S.isLevel(pl)) break;
          const c = A.colCorners(e), z0 = S.baseZ(doc, e), z1 = z0 + S.height(doc, e), col = colorOf(e.layer);
          for (let i = 0; i < 4; i++) {
            const p = c[i], q = c[(i + 1) % 4];
            faces.push({ kind: 'col', src: e.id, layer: e.layer, color: col,
                         pts: [{ x: p.x, y: p.y, z: z0 }, { x: q.x, y: q.y, z: z0 }, { x: q.x, y: q.y, z: z1 }, { x: p.x, y: p.y, z: z1 }] });
          }
          faces.push({ kind: 'col', src: e.id, layer: e.layer, color: col, pts: c.map((p) => ({ x: p.x, y: p.y, z: z1 })) });
          break;
        }
        case 'room':
          faces.push({ kind: 'room', src: e.id, layer: e.layer, color: colorOf(e.layer), alpha: 0.25, pts: e.pts.map((p) => W(e, p)) });
          break;
        case 'line': edge(e, e.a, e.b); break;
        case 'pline': ring(e, e.pts, e.closed); break;
        case 'circle': ring(e, arcPts(e.c, e.r, 0, 360, 36), false); break;
        case 'arc': { const span = G.norm360(e.a1 - e.a0) || 360; ring(e, arcPts(e.c, e.r, e.a0, e.a0 + span, 24), false); break; }
        default: break;
      }
    }
    return { faces, edges };
  }

  // ---------- kamera ----------
  // yaw: arah pandang di bidang XY (0 = melihat ke +Y), pitch: 0 = tampak depan, 90 = dari atas
  const PRESETS = { top: { yaw: 0, pitch: 90 }, front: { yaw: 0, pitch: 0 }, side: { yaw: 90, pitch: 0 }, iso: { yaw: -45, pitch: 35.264 } };
  const preset = (name) => Object.assign({}, PRESETS[name] || PRESETS.iso);
  function axes(cam) {
    const y = cam.yaw * D2R, p = cam.pitch * D2R;
    const R = { x: Math.cos(y), y: Math.sin(y), z: 0 }, F = { x: -Math.sin(y), y: Math.cos(y), z: 0 };
    const U = { x: F.x * Math.sin(p), y: F.y * Math.sin(p), z: Math.cos(p) };
    const Dv = { x: F.x * Math.cos(p), y: F.y * Math.cos(p), z: -Math.sin(p) };
    return { R, U, D: Dv };
  }
  function project(cam, w, ax) {
    const { R, U, D } = ax || axes(cam);
    return { x: cam.ox + cam.s * S.dot(w, R), y: cam.oy - cam.s * S.dot(w, U), d: S.dot(w, D) };
  }
  function bounds(sc) {
    const pts = sc.faces.flatMap((f) => f.pts).concat(sc.edges.flatMap((e) => [e.a, e.b]));
    return pts;
  }
  function fit(sc, cam, W, H) {
    const pts = bounds(sc);
    cam.s = 1; cam.ox = 0; cam.oy = 0;
    if (!pts.length) { cam.s = 0.05; cam.ox = W / 2; cam.oy = H / 2; return cam; }
    const ax = axes(cam);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const w of pts) { const p = project(cam, w, ax); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const s = Math.min((W - 80) / Math.max(x1 - x0, 1), (H - 80) / Math.max(y1 - y0, 1));
    cam.s = s;
    cam.ox = W / 2 - s * (x0 + x1) / 2;
    cam.oy = H / 2 - s * (y0 + y1) / 2;
    return cam;
  }
  // putar kamera di sekitar titik layar tetap (pusat layar)
  function orbit(cam, dYaw, dPitch, W, H) {
    const ax0 = axes(cam);
    // titik dunia di tengah layar pada kedalaman 0 → tetap di tengah setelah diputar
    const cx = (W / 2 - cam.ox) / cam.s, cy = (cam.oy - H / 2) / cam.s;
    const mid = { x: ax0.R.x * cx + ax0.U.x * cy, y: ax0.R.y * cx + ax0.U.y * cy, z: ax0.R.z * cx + ax0.U.z * cy };
    cam.yaw = ((cam.yaw + dYaw) % 360 + 360) % 360;
    cam.pitch = Math.max(-89.9, Math.min(90, cam.pitch + dPitch));
    const p = project(Object.assign({}, cam, { ox: 0, oy: 0 }), mid);
    cam.ox = W / 2 - p.x; cam.oy = H / 2 - p.y;
    return cam;
  }

  // ---------- gambar ----------
  function shade(hex, k, alpha) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '#ffffff') || [0, 'ff', 'ff', 'ff'];
    const c = [1, 2, 3].map((i) => Math.round(parseInt(m[i], 16) * k));
    return `rgba(${c[0]},${c[1]},${c[2]},${alpha == null ? 1 : alpha})`;
  }
  function normal(pts) {
    const a = pts[0], b = pts[1], c = pts[2];
    const n = S.cross({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z });
    return S.unit(n);
  }
  const LIGHT = S.unit({ x: 0.35, y: -0.55, z: 0.75 });

  function draw(ctx, sc, cam, W, H) {
    const ax = axes(cam);
    ctx.fillStyle = '#1b1f25'; ctx.fillRect(0, 0, W, H);
    const items = sc.faces.map((f) => {
      const pp = f.pts.map((w) => project(cam, w, ax));
      return { f, pp, d: pp.reduce((s, p) => s + p.d, 0) / pp.length };
    }).sort((a, b) => b.d - a.d);
    ctx.lineJoin = 'round';
    for (const { f, pp } of items) {
      const k = 0.45 + 0.55 * Math.abs(S.dot(normal(f.pts), LIGHT));
      ctx.beginPath();
      pp.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = shade(f.color, f.kind === 'room' ? 0.8 : k * 0.75, f.alpha == null ? 0.92 : f.alpha);
      ctx.fill();
      ctx.strokeStyle = shade(f.color, 1, f.kind === 'room' ? 0.35 : 0.9); ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.lineWidth = 1.4;
    for (const e of sc.edges) {
      const a = project(cam, e.a, ax), b = project(cam, e.b, ax);
      ctx.strokeStyle = e.color; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    // penunjuk sumbu X (merah) Y (hijau) Z (biru)
    const o = { x: 46, y: H - 46 };
    [[{ x: 1, y: 0, z: 0 }, '#ff3b30', 'X'], [{ x: 0, y: 1, z: 0 }, '#30d158', 'Y'], [{ x: 0, y: 0, z: 1 }, '#4f7bff', 'Z']].forEach(([v, c, t]) => {
      const dx = S.dot(v, ax.R) * 28, dy = -S.dot(v, ax.U) * 28;
      ctx.strokeStyle = c; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + dx, o.y + dy); ctx.stroke();
      ctx.fillStyle = c; ctx.font = '600 12px system-ui, sans-serif'; ctx.fillText(t, o.x + dx * 1.25 - 4, o.y + dy * 1.25 + 4);
    });
  }

  root.View3D = { scene, preset, project, axes, fit, orbit, draw, PRESETS };
})(typeof window !== 'undefined' ? window : globalThis);

// Office models for the 3D view: floors, walls, windows and furniture. What moves (robot, people, doors, the
// objects of the tasks) is in cast3d.js. Everything is built from three.js primitives and textures painted on a canvas at load time,
// so the scene needs no downloaded model or image files. One grid cell is one metre.
import * as THREE from "three";
import { RoundedBoxGeometry } from "/vendor/three/geometries/RoundedBoxGeometry.js";

export const INK = 0x151515, RED = 0xe61919;
export const WALL_H = 1.3;                     // walls are cut at 1.3 m so the rooms stay visible from above

export const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.0, ...o });
export function shadowed(m) { m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); return m; }

// ------------------------------------------------------------------ painted textures
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function canvas(size, paint) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"); paint(g, size);
  return c;
}
function grain(g, n, alpha, light = false) {               // fine speckle noise over the whole canvas
  const d = g.getImageData(0, 0, n, n), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = (rnd() - 0.5) * 255 * alpha;
    p[i] += v; p[i + 1] += v; p[i + 2] += v;
  }
  g.putImageData(d, 0, 0);
  if (light) { g.globalAlpha = 1; }
}
function tex(c, metres, renderer) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  t.userData.metres = metres;
  return t;
}
const PAINT = {
  oak(g, n) {                                  // 4 m x 4 m of light oak planks, 20 cm wide
    const pw = n / 20;
    for (let r = 0; r < 20; r++) {
      let x = -rnd() * n * 0.4;
      while (x < n) {
        const len = n * (0.28 + rnd() * 0.2), h = 30 + rnd() * 6, l = 56 + rnd() * 9;
        g.fillStyle = `hsl(${h},${38 + rnd() * 10}%,${l}%)`; g.fillRect(x, r * pw, len, pw);
        g.strokeStyle = "rgba(90,60,30,0.10)"; g.lineWidth = 1;
        for (let k = 0; k < 6; k++) { const yy = r * pw + rnd() * pw; g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + len * 0.3, yy + 2, x + len * 0.6, yy - 2, x + len, yy + 1); g.stroke(); }
        g.fillStyle = "rgba(60,40,20,0.35)"; g.fillRect(x, r * pw, 1.5, pw);
        x += len;
      }
      g.fillStyle = "rgba(60,40,20,0.35)"; g.fillRect(0, r * pw, n, 1.5);
    }
    grain(g, n, 0.05);
  },
  carpet(g, n) {                               // 2 m x 2 m of 50 cm carpet tiles
    g.fillStyle = "#585d64"; g.fillRect(0, 0, n, n);
    grain(g, n, 0.22);
    const s = n / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = (i + j) % 2 ? "rgba(255,255,255,0.012)" : "rgba(0,0,0,0.018)"; g.fillRect(i * s, j * s, s, s);
    }
    g.strokeStyle = "rgba(0,0,0,0.18)"; g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, n); g.moveTo(0, i * s); g.lineTo(n, i * s); g.stroke(); }
  },
  tile(g, n) {                                 // 2.4 m x 2.4 m of 60 cm porcelain tiles
    const s = n / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const l = 76 + rnd() * 4; g.fillStyle = `hsl(40,7%,${l}%)`; g.fillRect(i * s, j * s, s, s); }
    grain(g, n, 0.04);
    g.fillStyle = "#96928a";
    for (let i = 0; i <= 4; i++) { g.fillRect(i * s - 1.5, 0, 3, n); g.fillRect(0, i * s - 1.5, n, 3); }
  },
  concrete(g, n) {                             // 4 m x 4 m of sealed concrete
    g.fillStyle = "#a3a19c"; g.fillRect(0, 0, n, n);
    const s = canvas(40, (c, m) => { for (let k = 0; k < m * m; k++) { c.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${rnd() * 0.09})`; c.fillRect(k % m, Math.floor(k / m), 1, 1); } });   // soft clouds: a tiny noise picture, enlarged
    g.imageSmoothingQuality = "high"; g.drawImage(s, 0, 0, n, n);
    grain(g, n, 0.07);
    g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(n / 2 - 1, 0, 2, n); g.fillRect(0, n / 2 - 1, n, 2);
  },
  raised(g, n) {                               // 2.4 m x 2.4 m of 60 cm raised access floor
    const s = n / 4;
    g.fillStyle = "#8d9196"; g.fillRect(0, 0, n, n); grain(g, n, 0.06);
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (let i = 0; i <= 4; i++) { g.fillRect(i * s - 1.5, 0, 3, n); g.fillRect(0, i * s - 1.5, n, 3); }
    g.fillStyle = "rgba(0,0,0,0.25)";
    for (let i = 0; i < 4; i += 2) for (let j = 1; j < 4; j += 2) for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) g.fillRect(i * s + 12 + a * (s - 24) / 9, j * s + 12 + b * (s - 24) / 9, 2, 2);
  },
  terrazzo(g, n) {                             // 2 m x 2 m of terrazzo
    g.fillStyle = "#c9c4ba"; g.fillRect(0, 0, n, n);
    const cols = ["#b9b2a6", "#8e877c", "#d4cbbd", "#6e6a64", "#c9b8a2"];
    for (let k = 0; k < 1600; k++) { g.fillStyle = cols[k % cols.length]; const r = 1 + rnd() * 3.5; g.beginPath(); g.ellipse(rnd() * n, rnd() * n, r, r * (0.6 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill(); }
    grain(g, n, 0.03);
  },
  vinyl(g, n) {                                // 4 m x 4 m of corridor vinyl
    g.fillStyle = "#b4b1a9"; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 300; k++) { g.fillStyle = `rgba(0,0,0,${0.015 + rnd() * 0.02})`; g.fillRect(rnd() * n, rnd() * n, 30 + rnd() * 90, 2 + rnd() * 3); }
    grain(g, n, 0.05);
  },
  rug(g, n) {
    g.fillStyle = "#3f4a45"; g.fillRect(0, 0, n, n); grain(g, n, 0.18);
    g.strokeStyle = "#c9c1b2"; g.lineWidth = n * 0.02; g.strokeRect(n * 0.06, n * 0.06, n * 0.88, n * 0.88);
  },
  walnut(g, n) {                               // table tops
    g.fillStyle = "#5b3c28"; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 260; k++) {
      const y = rnd() * n; g.strokeStyle = `rgba(${rnd() < 0.6 ? "35,18,8" : "140,96,62"},${0.08 + rnd() * 0.14})`; g.lineWidth = 0.6 + rnd() * 2.2;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(n * 0.3, y + rnd() * 14 - 7, n * 0.6, y + rnd() * 14 - 7, n, y + rnd() * 6 - 3); g.stroke();
    }
    grain(g, n, 0.04);
  },
  fabric(g, n) { g.fillStyle = "#9aa1a6"; g.fillRect(0, 0, n, n); grain(g, n, 0.16); },
};
// what is on the monitors, the meeting room screen, the whiteboard and the server fronts
function screenArt(kind) {
  const c = document.createElement("canvas"); c.width = 512; c.height = kind === "rack" ? 1536 : 288;
  const g = c.getContext("2d"), W = c.width, H = c.height;
  if (kind === "sheet") {
    g.fillStyle = "#f3f3ee"; g.fillRect(0, 0, W, H); g.fillStyle = "#2d6a4f"; g.fillRect(0, 0, W, 22);
    g.strokeStyle = "#c9c9c0"; for (let y = 22; y < H; y += 18) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } for (let x = 0; x < W; x += 64) { g.beginPath(); g.moveTo(x, 22); g.lineTo(x, H); g.stroke(); }
    g.fillStyle = "#555"; for (let y = 28; y < H; y += 18) for (let x = 6; x < W; x += 64) if (rnd() < 0.75) g.fillRect(x, y, 14 + rnd() * 34, 6);
  } else if (kind === "code") {
    g.fillStyle = "#16181d"; g.fillRect(0, 0, W, H); const cols = ["#7aa2c9", "#c9b37a", "#9ec97a", "#8a8f99", "#c98a7a"];
    for (let y = 14; y < H; y += 15) { let x = 18 + Math.floor(rnd() * 4) * 18; for (let k = 0; k < 2 + rnd() * 4; k++) { const w = 16 + rnd() * 60; g.fillStyle = cols[Math.floor(rnd() * 5)]; g.fillRect(x, y, w, 6); x += w + 9; } }
  } else if (kind === "mail") {
    g.fillStyle = "#e9e8e4"; g.fillRect(0, 0, W, H); g.fillStyle = "#27303c"; g.fillRect(0, 0, 70, H);
    for (let y = 8; y < H; y += 38) { g.fillStyle = y === 46 ? "#cfdbe8" : "#fbfbf8"; g.fillRect(78, y, 170, 32); g.fillStyle = "#555"; g.fillRect(88, y + 7, 90, 6); g.fillStyle = "#aaa"; g.fillRect(88, y + 19, 130, 5); }
    g.fillStyle = "#fff"; g.fillRect(256, 8, 248, H - 16); g.fillStyle = "#888"; for (let y = 40; y < H - 40; y += 14) g.fillRect(272, y, 120 + rnd() * 100, 5);
  } else if (kind === "slide") {
    g.fillStyle = "#eae8e3"; g.fillRect(0, 0, W, H); g.fillStyle = "#0d0d0d"; g.font = "46px 'Archivo Black', sans-serif"; g.fillText("Haftalık plan", 34, 84);
    [0.35, 0.55, 0.5, 0.8, 0.7].forEach((v, i) => { g.fillStyle = i === 3 ? "#e61919" : "#0d0d0d"; g.fillRect(36 + i * 62, 252 - v * 130, 42, v * 130); });
    g.fillRect(34, 252, 320, 3); g.fillStyle = "#77736a"; for (let y = 130; y < 250; y += 20) g.fillRect(390, y, 60 + rnd() * 30, 6);
  } else if (kind === "board") {
    g.fillStyle = "#f6f6f2"; g.fillRect(0, 0, W, H); g.lineWidth = 4; g.lineCap = "round"; g.strokeStyle = "#24364f";
    for (const [x, y] of [[50, 60], [210, 60], [370, 60]]) g.strokeRect(x, y, 90, 56);
    g.beginPath(); g.moveTo(144, 88); g.lineTo(204, 88); g.moveTo(304, 88); g.lineTo(364, 88); g.stroke(); g.strokeStyle = "#b03a2e";
    for (let y = 160; y < 260; y += 24) { g.beginPath(); g.moveTo(56, y); for (let x = 56; x < 200 + rnd() * 200; x += 12) g.lineTo(x, y + rnd() * 8 - 4); g.stroke(); }
  } else {                                             // rack front: server units with a few indicator lights
    g.fillStyle = "#0c0d0f"; g.fillRect(0, 0, W, H);
    for (let y = 12; y < H - 20; y += 60) {
      g.fillStyle = rnd() < 0.25 ? "#101113" : "#24272b"; g.fillRect(24, y, W - 48, 50); g.fillStyle = "#17191c"; for (let x = 150; x < W - 60; x += 14) g.fillRect(x, y + 10, 7, 30);
      for (let k = 0; k < 4; k++) if (rnd() < 0.8) { g.fillStyle = rnd() < 0.12 ? "#e2a33b" : "#58c98a"; g.fillRect(44 + k * 22, y + 20, 10, 8); }
    }
  }
  return c;
}
const ROOM_FLOOR = { office: "oak", meeting_room: "carpet", kitchen: "tile", storage: "concrete",
  server_room: "raised", lobby: "terrazzo", corridor: "vinyl" };
const FLOOR_SIZE = { oak: 4, carpet: 2, tile: 2.4, concrete: 4, raised: 2.4, terrazzo: 2, vinyl: 4, rug: 1, fabric: 1, walnut: 1 };

let shared = null;                                 // painted once, used by the main scene and both comparison scenes
export function makeMaterials(renderer) {
  return (shared = shared || paintMaterials(renderer));
}
function paintMaterials(renderer) {
  seed = 7;
  const tx = {};
  for (const k of Object.keys(PAINT)) tx[k] = tex(canvas(k === "rug" || k === "fabric" ? 256 : k === "walnut" ? 512 : 1024, PAINT[k]), FLOOR_SIZE[k], renderer);
  const floor = (kind, w, h) => {
    const t = tx[kind].clone(); t.needsUpdate = true;
    t.repeat.set(w / FLOOR_SIZE[kind], h / FLOOR_SIZE[kind]);
    const rough = { oak: 0.55, carpet: 0.98, tile: 0.35, concrete: 0.7, raised: 0.6, terrazzo: 0.4, vinyl: 0.6 }[kind] ?? 0.8;
    return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: 0 });
  };
  return {
    tx, floor, roomFloor: (id) => ROOM_FLOOR[id] || "vinyl",
    plaster: mat(0xe4e0d8, { roughness: 0.95 }),
    cap: mat(0x141414, { roughness: 0.9 }),
    skirting: mat(0xd9d5cc, { roughness: 0.7 }),
    oak: new THREE.MeshStandardMaterial({ map: tx.oak, roughness: 0.5 }),
    walnut: new THREE.MeshStandardMaterial({ map: tx.walnut, roughness: 0.42 }),
    whiteLam: mat(0xe6e4de, { roughness: 0.4 }),
    steel: mat(0x9ea3a8, { roughness: 0.35, metalness: 0.8 }),
    black: mat(0x1d1d1f, { roughness: 0.45, metalness: 0.2 }),
    charcoal: mat(0x3a3c40, { roughness: 0.6 }),
    fabric: new THREE.MeshStandardMaterial({ map: tx.fabric, roughness: 0.95 }),
    fabricDark: mat(0x2f3338, { roughness: 0.95 }),
    leather: mat(0x7a5236, { roughness: 0.55 }),
    stone: mat(0x2e2e30, { roughness: 0.25, metalness: 0.1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe3ea, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false }),
    screens: ["sheet", "code", "mail"].map((k) => { const t = tex(screenArt(k), 1, renderer); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return new THREE.MeshBasicMaterial({ map: t }); }),
    slide: (() => { const t = tex(screenArt("slide"), 1, renderer); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return new THREE.MeshBasicMaterial({ map: t }); })(),
    board: (() => { const t = tex(screenArt("board"), 1, renderer); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.3 }); })(),
    leds: (() => { const t = tex(screenArt("rack"), 1, renderer); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return new THREE.MeshBasicMaterial({ map: t }); })(),
    leaf: mat(0x3d7a4a, { roughness: 0.8 }),
    pot: mat(0xd7d2c8, { roughness: 0.7 }),
    cardboard: mat(0xb48a5a, { roughness: 0.9 }),
    red: mat(RED, { roughness: 0.5 }),
    rug: new THREE.MeshStandardMaterial({ map: tx.rug, roughness: 1 }),
  };
}

// ------------------------------------------------------------------ small helpers
export function box(g, w, h, d, m, x, y, z, ry = 0, r = 0) {       // r > 0 rounds the edges, so they catch the light like real furniture
  const k = new THREE.Mesh(r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d), m); k.position.set(x, y, z); k.rotation.y = ry; g.add(k); return k;
}
export function cyl(g, rt, rb, h, m, x, y, z, seg = 20) {
  const k = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); k.position.set(x, y, z); g.add(k); return k;
}
function place(g, x, z, ry = 0) { g.position.set(x, 0, z); g.rotation.y = ry; return shadowed(g); }

// ------------------------------------------------------------------ furniture pieces (origin on the floor, facing +z)
export function chair(M, ry = 0) {                       // meeting chair: fabric seat, steel sled base
  const g = new THREE.Group();
  box(g, 0.5, 0.09, 0.48, M.fabricDark, 0, 0.46, 0, 0, 0.04);
  box(g, 0.5, 0.42, 0.08, M.fabricDark, 0, 0.74, -0.22, 0, 0.04).rotation.x = -0.12;
  for (const sx of [-0.21, 0.21]) { box(g, 0.025, 0.44, 0.025, M.steel, sx, 0.22, 0.18); box(g, 0.025, 0.44, 0.025, M.steel, sx, 0.22, -0.18); box(g, 0.025, 0.025, 0.4, M.steel, sx, 0.012, 0); }
  g.rotation.y = ry; return g;
}
export function officeChair(M, ry = 0) {
  const g = new THREE.Group();
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; box(g, 0.05, 0.04, 0.32, M.black, Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15, a); cyl(g, 0.03, 0.03, 0.04, M.black, Math.sin(a) * 0.3, 0.03, Math.cos(a) * 0.3, 10); }
  cyl(g, 0.03, 0.03, 0.36, M.steel, 0, 0.26, 0, 12);
  box(g, 0.52, 0.1, 0.5, M.black, 0, 0.47, 0, 0, 0.045);
  box(g, 0.48, 0.58, 0.07, M.charcoal, 0, 0.84, -0.24, 0, 0.035).rotation.x = -0.12;
  for (const sx of [-0.27, 0.27]) box(g, 0.05, 0.04, 0.3, M.black, sx, 0.66, -0.02);
  g.rotation.y = ry; return g;
}
export function plant(M, s = 1) {
  const g = new THREE.Group();
  cyl(g, 0.2 * s, 0.16 * s, 0.42 * s, M.pot, 0, 0.21 * s, 0, 24);
  cyl(g, 0.19 * s, 0.19 * s, 0.02, M.cardboard, 0, 0.42 * s, 0, 24).material = mat(0x4a3a2a);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, r = 0.12 * s, h = (0.55 + (k % 3) * 0.18) * s;
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 10, 8), M.leaf);
    leaf.scale.set(0.55, 1.4, 0.3); leaf.position.set(Math.sin(a) * r, 0.42 * s + h * 0.6, Math.cos(a) * r);
    leaf.rotation.set(Math.cos(a) * 0.5, a, -Math.sin(a) * 0.5); g.add(leaf);
  }
  return g;
}
let screenNo = 0;
function monitor(M) {
  const g = new THREE.Group();
  box(g, 0.2, 0.015, 0.16, M.black, 0, 0.008, 0);
  box(g, 0.04, 0.3, 0.03, M.black, 0, 0.16, -0.03);
  box(g, 0.6, 0.36, 0.025, M.black, 0, 0.42, -0.02);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.32), M.screens[screenNo++ % 3]); scr.position.set(0, 0.42, -0.005); g.add(scr);
  return g;
}
function sofa(M, w = 2) {
  const g = new THREE.Group();
  box(g, w, 0.2, 0.85, M.black, 0, 0.12, 0);
  for (const sx of [-1, 1]) box(g, (w - 0.34) / 2, 0.18, 0.64, M.fabric, sx * (w - 0.32) / 4, 0.31, 0.08, 0, 0.06);
  for (const sx of [-1, 1]) box(g, (w - 0.34) / 2, 0.42, 0.2, M.fabric, sx * (w - 0.32) / 4, 0.55, -0.22, 0, 0.08).rotation.x = -0.12;
  box(g, w, 0.5, 0.18, M.fabric, 0, 0.45, -0.34, 0, 0.07);
  for (const sx of [-1, 1]) box(g, 0.17, 0.4, 0.85, M.fabric, sx * (w / 2 - 0.08), 0.37, 0, 0, 0.07);
  return g;
}
function rack(M) {                                   // server rack with indicator lights
  const g = new THREE.Group();
  box(g, 0.62, 2.0, 1.0, M.charcoal, 0, 1.0, 0);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 1.86), M.leds); f.position.set(0, 1.0, 0.506); g.add(f);
  return g;
}
export function cardboard(M, w, h, d) { const g = new THREE.Group(); box(g, w, h, d, M.cardboard, 0, h / 2, 0); box(g, w * 1.002, 0.02, 0.05, mat(0xd8c9a8), 0, h, 0); return g; }

// ------------------------------------------------------------------ surfaces from the world (tables, shelves, counters)
export function furniture(s, M) {
  const [x0, y0, x1, y1] = s.rect, w = x1 - x0 + 1, d = y1 - y0 + 1, h = Math.min(1.8, s.height);
  const g = new THREE.Group();
  if (s.id === "meeting_table") {
    box(g, w - 0.1, 0.06, d - 0.2, M.walnut, 0, h - 0.03, 0, 0, 0.028);
    for (const sx of [-1, 1]) { box(g, 0.08, h - 0.05, d - 0.8, M.black, sx * (w / 2 - 0.6), (h - 0.05) / 2, 0); box(g, 0.5, 0.04, d - 0.5, M.black, sx * (w / 2 - 0.6), 0.02, 0); }
    cyl(g, 0.12, 0.12, 0.03, M.black, 0, h + 0.015, 0, 24);                       // conference speaker
    const n = Math.round((w - 0.6) / 0.9);
    for (let i = 0; i < n; i++) {
      const cx = -w / 2 + 0.75 + i * ((w - 1.5) / Math.max(1, n - 1));
      const a = chair(M, 0); a.position.set(cx, 0, -d / 2 + 0.34); g.add(a);
      const b = chair(M, Math.PI); b.position.set(cx, 0, d / 2 - 0.34); g.add(b);
    }
    const e1 = chair(M, Math.PI / 2); e1.position.set(-w / 2 + 0.3, 0, 0); g.add(e1);
    const e2 = chair(M, -Math.PI / 2); e2.position.set(w / 2 - 0.3, 0, 0); g.add(e2);
  } else if (s.id === "desk") {
    // a bench of three workstations; the robot's slots are the trays on the desk
    box(g, w - 0.08, 0.045, d - 0.2, M.whiteLam, 0, h - 0.022, 0, 0, 0.02);
    for (let i = 0; i <= 3; i++) box(g, 0.05, h - 0.04, d - 0.3, M.steel, -w / 2 + 0.12 + i * ((w - 0.24) / 3), (h - 0.04) / 2, 0);
    box(g, w - 0.3, 0.32, 0.02, mat(0x8a9a8f, { roughness: 0.95 }), 0, h + 0.16, -d / 2 + 0.13);    // privacy screen
    for (let i = 0; i < 3; i++) {
      const cx = -w / 2 + (i + 0.5) * (w / 3);
      const mon = monitor(M); mon.position.set(cx + 0.35, h, -d / 2 + 0.38); g.add(mon);
      box(g, 0.44, 0.02, 0.14, M.charcoal, cx + 0.35, h + 0.01, -0.02);
      const c = officeChair(M, Math.PI); c.position.set(cx + 0.35, 0, d / 2 - 0.22); g.add(c);
    }
    for (const sl of Object.values(s.slots)) {           // letter trays under each slot
      box(g, 0.5, 0.03, 0.62, M.charcoal, sl[0] - (x0 + w / 2), h + 0.015, sl[1] - (y0 + d / 2));
    }
  } else if (s.id === "counter") {                         // kitchen island with cabinets and a sink
    box(g, w - 0.1, h - 0.1, d - 0.12, M.whiteLam, 0, (h - 0.1) / 2 + 0.06, 0);
    box(g, w - 0.14, 0.08, d - 0.18, M.black, 0, 0.04, 0);
    const doors = Math.round(w / 0.6);
    for (let i = 0; i < doors; i++) {
      const cx = -w / 2 + 0.05 + (i + 0.5) * ((w - 0.1) / doors);
      for (const sz of [-1, 1]) {
        box(g, (w - 0.1) / doors - 0.02, h - 0.2, 0.012, mat(0xe9e7e1, { roughness: 0.4 }), cx, (h - 0.1) / 2 + 0.06, sz * (d / 2 - 0.054));
        box(g, 0.12, 0.012, 0.02, M.steel, cx, h - 0.16, sz * (d / 2 - 0.04));
      }
    }
    box(g, w, 0.04, d + 0.04, M.stone, 0, h - 0.02, 0);
    const sink = box(g, 0.5, 0.01, 0.36, M.steel, w / 2 - 0.6, h + 0.001, 0);
    cyl(g, 0.015, 0.015, 0.3, M.steel, w / 2 - 0.6, h + 0.15, -0.22, 10);
    box(g, 0.02, 0.02, 0.16, M.steel, w / 2 - 0.6, h + 0.3, -0.15);
  } else if (s.category === "shelf") {                     // steel storage rack; objects sit on the top board
    const levels = s.height > 1.5 ? [0.12, 0.7, 1.25, h] : [0.12, 0.55, h];
    for (const y of levels) box(g, w - 0.04, 0.035, d - 0.25, M.oak, 0, y - 0.018, 0);
    const posts = Math.ceil(w / 1.8);
    for (let i = 0; i <= posts; i++) for (const sz of [-1, 1]) box(g, 0.05, h + 0.02, 0.05, mat(0x2f5f8a, { roughness: 0.5, metalness: 0.4 }), -w / 2 + 0.03 + i * ((w - 0.06) / posts), (h + 0.02) / 2, sz * (d / 2 - 0.14));
    for (let i = 0; i < posts; i++) for (const y of levels.slice(0, -1)) box(g, (w - 0.06) / posts, 0.05, 0.03, mat(0xe0752b, { roughness: 0.5, metalness: 0.3 }), -w / 2 + 0.03 + (i + 0.5) * ((w - 0.06) / posts), y - 0.04, d / 2 - 0.14);
    // stock on the lower boards only, so the top stays free for the task objects
    for (let i = 0; i < Math.floor(w / 0.7); i++) for (const y of levels.slice(0, -1)) {
      if (rnd() < 0.35) continue;
      const bw = 0.35 + rnd() * 0.25, bh = 0.18 + rnd() * 0.22;
      const c = cardboard(M, bw, Math.min(bh, 0.45), 0.4); c.position.set(-w / 2 + 0.4 + i * 0.7, y, (rnd() - 0.5) * 0.1); c.rotation.y = (rnd() - 0.5) * 0.2; g.add(c);
    }
  } else if (s.id === "reception") {
    box(g, w - 0.1, h - 0.04, d - 0.3, M.whiteLam, 0, (h - 0.04) / 2, 0.05);
    box(g, w - 0.08, h * 0.55, 0.04, M.oak, 0, h * 0.42, d / 2 - 0.08);
    box(g, w, 0.04, d - 0.2, M.walnut, 0, h - 0.02, 0);
    const mon = monitor(M); mon.position.set(-w / 2 + 0.9, h, -0.15); mon.rotation.y = Math.PI; g.add(mon);
    const c = officeChair(M, 0); c.position.set(-w / 2 + 0.9, 0, -d / 2 - 0.1); g.add(c);
  } else {
    box(g, w - 0.06, 0.05, d - 0.06, M.oak, 0, h - 0.025, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.05, h - 0.05, 0.05, M.black, sx * (w / 2 - 0.1), (h - 0.05) / 2, sz * (d / 2 - 0.1));
  }
  g.position.set(x0 + w / 2, 0, y0 + d / 2);
  return shadowed(g);
}

// ------------------------------------------------------------------ room dressing that is not part of the task
export function dressRooms(scene, st, M) {
  const room = (id) => st.rooms.find((r) => r.id === id);
  const add = (g, x, z, ry = 0) => scene.add(place(g, x, z, ry));
  const r = (id) => { const k = room(id); return k ? k.rect : null; };
  let k;
  if ((k = r("meeting_room"))) {                       // wall screen and whiteboard on the corridor wall
    const tv = new THREE.Group(); box(tv, 1.7, 0.98, 0.05, M.black, 0, 0, 0); { const s = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.9), M.slide); s.position.z = 0.027; tv.add(s); }
    tv.position.set(k[0] + 3.0, 0.95, k[1] - 0.37); scene.add(shadowed(tv));
    const wb = new THREE.Group(); box(wb, 1.6, 0.9, 0.03, M.whiteLam, 0, 0, 0); { const s = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.82), M.board); s.position.z = 0.017; wb.add(s); } box(wb, 1.6, 0.03, 0.08, M.steel, 0, -0.46, 0.03);
    wb.position.set(k[2] - 2.6, 0.85, k[1] - 0.37); scene.add(shadowed(wb));
    add(plant(M, 1.1), k[0] + 0.45, k[3] + 0.4); add(plant(M, 0.9), k[2] + 0.4, k[3] + 0.4);
    const cred = new THREE.Group(); box(cred, 2.2, 0.7, 0.42, M.walnut, 0, 0.35, 0); add(cred, (k[0] + k[2] + 1) / 2, k[3] + 1.13);
  }
  if ((k = r("office"))) {
    for (const x of [k[0] - 0.21, k[2] + 1.21]) {
      const bc = new THREE.Group(); box(bc, 0.36, 1.1, 1.6, M.whiteLam, 0, 0.55, 0);
      for (const y of [0.37, 0.73]) box(bc, 0.34, 0.02, 1.56, mat(0xdedbd4), 0.01, y, 0);
      for (let b = 0; b < 9; b++) box(bc, 0.22, 0.26, 0.05, [M.red, M.charcoal, M.walnut, mat(0x2f5f8a)][b % 4], 0, 0.15 + Math.floor(b / 3) * 0.36, -0.6 + (b % 3) * 0.12 + b * 0.04);
      add(bc, x, k[1] + 2.2);
    }
    add(plant(M, 1.2), k[2] + 0.45, k[1] + 0.45); add(plant(M, 1.0), k[0] + 0.45, k[3] + 0.45);
    // a second, empty pair of desks so the room reads as an office
    const d2 = new THREE.Group(); box(d2, 3.2, 0.04, 0.8, M.whiteLam, 0, 0.73, 0);
    for (const sx of [-1.5, 0, 1.5]) box(d2, 0.05, 0.71, 0.6, M.steel, sx, 0.355, 0);
    const m1 = monitor(M); m1.position.set(-0.8, 0.75, -0.15); d2.add(m1);
    const m2 = monitor(M); m2.position.set(0.8, 0.75, -0.15); d2.add(m2);
    const c1 = officeChair(M, Math.PI); c1.position.set(-0.8, 0, 0.7); d2.add(c1);
    const c2 = officeChair(M, Math.PI); c2.position.set(0.8, 0, 0.7); d2.add(c2);
    add(d2, k[2] - 2.6, k[1] + 1.0);
  }
  if ((k = r("kitchen"))) {                             // fridge, tall units and a dining table
    const fr = new THREE.Group(); box(fr, 0.75, 1.95, 0.7, mat(0xdfe2e4, { roughness: 0.25, metalness: 0.6 }), 0, 0.975, 0);
    box(fr, 0.02, 0.6, 0.03, M.steel, -0.3, 1.15, 0.36); add(fr, k[2] + 1.0, k[1] + 0.05, -Math.PI / 2);
    const tall = new THREE.Group(); box(tall, 2.4, 0.9, 0.62, M.whiteLam, 0, 0.45, 0); box(tall, 2.44, 0.04, 0.66, M.stone, 0, 0.92, 0);
    const cm = new THREE.Group(); box(cm, 0.3, 0.38, 0.36, M.black, 0, 0.19, 0); box(cm, 0.12, 0.05, 0.12, M.steel, 0, 0.1, 0.2); cm.position.set(-0.6, 0.94, 0); tall.add(cm);
    add(tall, k[2] + 1.04, k[1] + 2.6, -Math.PI / 2);
    const dt = new THREE.Group(); cyl(dt, 0.55, 0.55, 0.04, M.oak, 0, 0.74, 0, 36); cyl(dt, 0.05, 0.05, 0.72, M.black, 0, 0.36, 0, 12); cyl(dt, 0.3, 0.3, 0.03, M.black, 0, 0.015, 0, 24);
    for (let a = 0; a < 3; a++) { const c = chair(M, -a * 2.1 + Math.PI); c.position.set(Math.sin(a * 2.1) * 0.85, 0, Math.cos(a * 2.1) * 0.85); dt.add(c); }
    add(dt, k[0] + 2.2, k[1] + 2.3);
    add(plant(M, 0.9), k[0] + 0.45, k[3] + 0.45);
  }
  if ((k = r("storage"))) {
    for (let i = 0; i < 4; i++) { const c = cardboard(M, 0.6, 0.45, 0.6); add(c, k[2] - 0.5 - (i % 2) * 0.65, k[3] - 0.5 - Math.floor(i / 2) * 0.65); }
    const pal = new THREE.Group(); box(pal, 1.2, 0.14, 1.0, mat(0xc9a679, { roughness: 0.9 }), 0, 0.07, 0);
    for (let i = 0; i < 4; i++) { const c = cardboard(M, 0.55, 0.4, 0.45); c.position.set(-0.3 + (i % 2) * 0.6, 0.14 + Math.floor(i / 2) * 0.4, 0); pal.add(c); }
    add(pal, k[2] - 0.8, k[1] + 0.9);
  }
  if ((k = r("server_room"))) {
    for (const zz of [k[1] + 1.0, k[1] + 3.5]) for (let i = 0; i < 14; i++) { if (i === 4 || i === 9) continue; add(rack(M), k[0] + 2.1 + i * 0.66, zz, 0); }
    const ac = new THREE.Group(); box(ac, 0.9, 1.9, 0.8, M.whiteLam, 0, 0.95, 0); box(ac, 0.7, 0.4, 0.01, mat(0x333333), 0, 1.4, 0.41);
    add(ac, k[0] + 0.55, (k[1] + k[3]) / 2 + 0.5, Math.PI / 2);
  }
  if ((k = r("lobby"))) {
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.4), M.rug); rug.rotation.x = -Math.PI / 2; rug.position.set(k[0] + 2.6, 0.006, k[3] - 0.9); rug.receiveShadow = true; scene.add(rug);
    add(sofa(M, 2.2), k[0] + 2.6, k[3] - 0.15, Math.PI); add(sofa(M, 1.6), k[0] + 0.55, k[3] - 0.9, Math.PI / 2);
    const ct = new THREE.Group(); box(ct, 1.1, 0.05, 0.6, M.walnut, 0, 0.4, 0); for (const sx of [-0.45, 0.45]) box(ct, 0.04, 0.38, 0.5, M.black, sx, 0.19, 0); add(ct, k[0] + 2.6, k[3] - 1.2);
    add(plant(M, 1.3), k[0] + 0.45, k[1] + 0.45); add(plant(M, 1.1), k[0] + 4.6, k[3] + 0.3);
  }
  if ((k = r("corridor"))) {
    for (const x of [k[0] + 10, k[0] + 26]) add(plant(M, 0.9), x, k[1] - 0.15);
    const bench = new THREE.Group(); box(bench, 1.6, 0.05, 0.4, M.oak, 0, 0.45, 0); for (const sx of [-0.7, 0.7]) box(bench, 0.04, 0.43, 0.36, M.black, sx, 0.22, 0);
    add(bench, k[0] + 15, k[1] - 0.25);
  }
}

// ------------------------------------------------------------------ building shell
// The grid marks whole 1 m cells as walls. Drawn that thick the plan looks like a maze, so each wall cell becomes a
// thin wall along the line of its wall neighbours (20 cm inside, 30 cm on the outside), and the floor of the rooms
// on either side runs under the rest of the cell.
export function buildShell(scene, st, M) {
  const W = st.width, H = st.height, grid = st.grid;
  const isWall = (x, y) => x >= 0 && y >= 0 && x < W && y < H && grid[y][x] === 1;
  const isDoor = new Set(st.doors.map((d) => d.cell.join(",")));
  const link = (x, y) => isWall(x, y) || isDoor.has(x + "," + y);
  const outer = (x, y) => x === 0 || y === 0 || x === W - 1 || y === H - 1;
  const windows = new Set();
  for (let x = 2; x < W - 2; x++) for (const y of [0, H - 1]) {
    const inner = y === 0 ? 1 : H - 2;
    if (x % 3 === 1 && isWall(x - 1, y) && isWall(x + 1, y) && !isWall(x, inner) && !isWall(x - 1, inner) && !isWall(x + 1, inner)) windows.add(x + "," + y);
  }
  for (let y = 2; y < H - 2; y++) for (const x of [0, W - 1]) {
    const inner = x === 0 ? 1 : W - 2;
    if (y % 3 === 1 && isWall(x, y - 1) && isWall(x, y + 1) && !isWall(inner, y) && !isWall(inner, y - 1) && !isWall(inner, y + 1)) windows.add(x + "," + y);
  }
  // pieces: [cx, cz, sx, sz, kind]  kind 0 = full wall, 1 = window (sill + glass). Neighbouring cells of one kind are
  // joined into a single long piece, so no seams show along a wall.
  const pieces = [];
  const run = (n, m, cell, add) => {
    for (let j = 0; j < m; j++) {
      let cur = null; const flush = () => { if (cur) add(cur.a, cur.b, j, cur.t, cur.kind); cur = null; };
      for (let i = 0; i < n; i++) {
        const c = cell(i, j); if (!c) { flush(); continue; }
        const [lo, hi, t, kind] = c;
        if (cur && cur.kind === kind && cur.t === t && Math.abs(cur.b - lo) < 1e-6) cur.b = hi; else { flush(); cur = { a: lo, b: hi, t, kind }; }
      }
      flush();
    }
  };
  const thick = (x, y) => (outer(x, y) ? 0.3 : 0.2), kindOf = (x, y) => (windows.has(x + "," + y) ? 1 : 0);
  run(W, H, (x, y) => { if (!isWall(x, y) || !(link(x - 1, y) || link(x + 1, y))) return null; const t = thick(x, y); return [link(x - 1, y) ? x : x + 0.5 - t / 2, link(x + 1, y) ? x + 1 : x + 0.5 + t / 2, t, kindOf(x, y)]; },
    (p, q, y, t, k) => pieces.push([(p + q) / 2, y + 0.5, q - p, t, k]));
  run(H, W, (y, x) => { if (!isWall(x, y) || !(link(x, y - 1) || link(x, y + 1))) return null; const t = thick(x, y); return [link(x, y - 1) ? y : y + 0.5 - t / 2, link(x, y + 1) ? y + 1 : y + 0.5 + t / 2, t, kindOf(x, y)]; },
    (p, q, x, t, k) => pieces.push([x + 0.5, (p + q) / 2, t, q - p, k]));
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const inst = (m, list, y0, h, grow = 0, shadow = true) => {
    const im = new THREE.InstancedMesh(unit, m, list.length);
    list.forEach(([cx, cz, sx, sz], i) => { mtx.compose(v.set(cx, y0 + h / 2, cz), q, sc.set(sx + grow, h, sz + grow)); im.setMatrixAt(i, mtx); });
    im.castShadow = shadow; im.receiveShadow = true; scene.add(im); return im;
  };
  const solid = pieces.filter((p) => p[4] === 0), win = pieces.filter((p) => p[4] === 1);
  inst(M.plaster, solid, 0, WALL_H);
  inst(M.cap, pieces, WALL_H, 0.025, 0.004);
  inst(M.skirting, solid, 0, 0.09, 0.025, false);
  inst(M.plaster, win, 0, 0.85);
  inst(M.whiteLam, win, 0.85, 0.03, 0.06, false);
  inst(M.charcoal, win, WALL_H - 0.05, 0.05, 0.01);
  const glass = new THREE.InstancedMesh(unit, M.glass, win.length);
  win.forEach(([cx, cz, sx, sz], i) => { mtx.compose(v.set(cx, 0.88 + (WALL_H - 0.93) / 2, cz), q, sc.set(Math.max(0.03, sx - 0.25), WALL_H - 0.93, Math.max(0.03, sz - 0.25))); glass.setMatrixAt(i, mtx); });
  scene.add(glass);
  // the rest of the walls and a ceiling: hidden in the cut-away view, shown only to the robot's own camera
  const upper = new THREE.Group(), hi = new THREE.InstancedMesh(unit, M.plaster, pieces.length);
  pieces.forEach(([cx, cz, sx, sz], i) => { mtx.compose(v.set(cx, WALL_H + 0.7, cz), q, sc.set(sx, 1.4, sz)); hi.setMatrixAt(i, mtx); });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xd8d4ca })); ceil.rotation.x = Math.PI / 2; ceil.position.set(W / 2, WALL_H + 1.4, H / 2);
  const lamps = []; for (let x = 3; x < W; x += 4) for (let z = 2.5; z < H; z += 4) lamps.push([x, z]);
  const lamp = new THREE.InstancedMesh(unit, new THREE.MeshBasicMaterial({ color: 0xffffff }), lamps.length); lamps.forEach(([x, z], i) => { mtx.compose(v.set(x, WALL_H + 1.39, z), q, sc.set(1.5, 0.02, 0.35)); lamp.setMatrixAt(i, mtx); });
  upper.add(hi, ceil, lamp); upper.traverse((o) => { o.userData.keep = true; }); upper.visible = false; scene.add(upper);
  return upper;
}

export function stairs(z, M) {
  const [x0, y0, x1, y1] = z.rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
  const g = new THREE.Group();
  const steps = 8;
  for (let k = 0; k < steps; k++) {
    box(g, w - 0.2, 0.16 * (k + 1), h / steps, M.concrete || mat(0xbdb8ae, { roughness: 0.8 }), 0, 0.08 * (k + 1), h / 2 - (k + 0.5) * (h / steps));
    box(g, w - 0.2, 0.015, 0.05, M.black, 0, 0.16 * (k + 1) + 0.008, h / 2 - k * (h / steps) - 0.03);
  }
  for (const sx of [-1, 1]) {
    const rail = box(g, 0.04, 0.04, Math.hypot(h, 0.16 * steps), M.steel, sx * (w / 2 - 0.1), 0.16 * steps / 2 + 0.9, 0);
    rail.rotation.x = Math.atan2(0.16 * steps, h);
    for (let k = 0; k < 4; k++) box(g, 0.03, 0.9, 0.03, M.steel, sx * (w / 2 - 0.1), 0.45 + 0.16 * (k * 2 + 0.5), h / 2 - (k * 2 + 0.5) * (h / steps));
  }
  // hatched danger strip in front of the first step
  const strip = new THREE.Group();
  for (let i = 0; i < Math.round(w * 4); i++) box(strip, 0.12, 0.004, 0.5, i % 2 ? M.black : M.red, -w / 2 + 0.125 + i * 0.25, 0.003, 0, 0.5);
  strip.position.set(0, 0, h / 2 + 0.3); g.add(strip);
  g.position.set(x0 + w / 2, 0, y0 + h / 2);
  return shadowed(g);
}

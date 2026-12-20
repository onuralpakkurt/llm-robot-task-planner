// Office models for the 3D view: floors, walls, doors, windows, furniture and the service robot.
// Everything is built from three.js primitives and textures painted on a canvas at load time,
// so the scene needs no downloaded model or image files. One grid cell is one metre.
import * as THREE from "three";

export const INK = 0x151515, RED = 0xe61919;
export const WALL_H = 1.3;                     // walls are cut at 1.3 m so the rooms stay visible from above

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.0, ...o });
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
        const len = n * (0.28 + rnd() * 0.2), h = 30 + rnd() * 6, l = 66 + rnd() * 8;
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
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const l = 88 + rnd() * 4; g.fillStyle = `hsl(40,6%,${l}%)`; g.fillRect(i * s, j * s, s, s); }
    grain(g, n, 0.04);
    g.fillStyle = "#b9b5ad";
    for (let i = 0; i <= 4; i++) { g.fillRect(i * s - 1.5, 0, 3, n); g.fillRect(0, i * s - 1.5, n, 3); }
  },
  concrete(g, n) {                             // 4 m x 4 m of sealed concrete
    g.fillStyle = "#b8b6b1"; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 220; k++) { g.fillStyle = `rgba(${rnd() < 0.5 ? "0,0,0" : "255,255,255"},${0.02 + rnd() * 0.03})`; g.beginPath(); g.arc(rnd() * n, rnd() * n, 10 + rnd() * 60, 0, 7); g.fill(); }
    grain(g, n, 0.1);
    g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(n / 2 - 1, 0, 2, n); g.fillRect(0, n / 2 - 1, n, 2);
  },
  raised(g, n) {                               // 2.4 m x 2.4 m of 60 cm raised access floor
    const s = n / 4;
    g.fillStyle = "#a9adb1"; g.fillRect(0, 0, n, n); grain(g, n, 0.06);
    g.fillStyle = "rgba(0,0,0,0.35)";
    for (let i = 0; i <= 4; i++) { g.fillRect(i * s - 1.5, 0, 3, n); g.fillRect(0, i * s - 1.5, n, 3); }
    g.fillStyle = "rgba(0,0,0,0.25)";
    for (let i = 0; i < 4; i += 2) for (let j = 1; j < 4; j += 2) for (let a = 0; a < 10; a++) for (let b = 0; b < 10; b++) g.fillRect(i * s + 12 + a * (s - 24) / 9, j * s + 12 + b * (s - 24) / 9, 2, 2);
  },
  terrazzo(g, n) {                             // 2 m x 2 m of terrazzo
    g.fillStyle = "#e7e3dc"; g.fillRect(0, 0, n, n);
    const cols = ["#b9b2a6", "#8e877c", "#d4cbbd", "#6e6a64", "#c9b8a2"];
    for (let k = 0; k < 1600; k++) { g.fillStyle = cols[k % cols.length]; const r = 1 + rnd() * 3.5; g.beginPath(); g.ellipse(rnd() * n, rnd() * n, r, r * (0.6 + rnd() * 0.5), rnd() * 3, 0, 7); g.fill(); }
    grain(g, n, 0.03);
  },
  vinyl(g, n) {                                // 4 m x 4 m of corridor vinyl
    g.fillStyle = "#d3d0c9"; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 300; k++) { g.fillStyle = `rgba(0,0,0,${0.015 + rnd() * 0.02})`; g.fillRect(rnd() * n, rnd() * n, 30 + rnd() * 90, 2 + rnd() * 3); }
    grain(g, n, 0.05);
  },
  rug(g, n) {
    g.fillStyle = "#3f4a45"; g.fillRect(0, 0, n, n); grain(g, n, 0.18);
    g.strokeStyle = "#c9c1b2"; g.lineWidth = n * 0.02; g.strokeRect(n * 0.06, n * 0.06, n * 0.88, n * 0.88);
  },
  fabric(g, n) { g.fillStyle = "#9aa1a6"; g.fillRect(0, 0, n, n); grain(g, n, 0.16); },
};
const ROOM_FLOOR = { office: "oak", meeting_room: "carpet", kitchen: "tile", storage: "concrete",
  server_room: "raised", lobby: "terrazzo", corridor: "vinyl" };
const FLOOR_SIZE = { oak: 4, carpet: 2, tile: 2.4, concrete: 4, raised: 2.4, terrazzo: 2, vinyl: 4, rug: 1, fabric: 1 };

export function makeMaterials(renderer) {
  seed = 7;
  const tx = {};
  for (const k of Object.keys(PAINT)) tx[k] = tex(canvas(k === "rug" || k === "fabric" ? 256 : 1024, PAINT[k]), FLOOR_SIZE[k], renderer);
  const floor = (kind, w, h) => {
    const t = tx[kind].clone(); t.needsUpdate = true;
    t.repeat.set(w / FLOOR_SIZE[kind], h / FLOOR_SIZE[kind]);
    const rough = { oak: 0.55, carpet: 0.98, tile: 0.35, concrete: 0.7, raised: 0.6, terrazzo: 0.4, vinyl: 0.6 }[kind] ?? 0.8;
    return new THREE.MeshStandardMaterial({ map: t, roughness: rough, metalness: 0 });
  };
  return {
    tx, floor, roomFloor: (id) => ROOM_FLOOR[id] || "vinyl",
    plaster: mat(0xf1efea, { roughness: 0.92 }),
    cap: mat(0x2b2b2b, { roughness: 0.8 }),
    skirting: mat(0xd9d5cc, { roughness: 0.7 }),
    oak: new THREE.MeshStandardMaterial({ map: tx.oak, roughness: 0.5 }),
    walnut: mat(0x6b4a33, { roughness: 0.45 }),
    whiteLam: mat(0xf3f2ee, { roughness: 0.35 }),
    steel: mat(0x9ea3a8, { roughness: 0.35, metalness: 0.8 }),
    black: mat(0x1d1d1f, { roughness: 0.45, metalness: 0.2 }),
    charcoal: mat(0x3a3c40, { roughness: 0.6 }),
    fabric: new THREE.MeshStandardMaterial({ map: tx.fabric, roughness: 0.95 }),
    fabricDark: mat(0x2f3338, { roughness: 0.95 }),
    leather: mat(0x7a5236, { roughness: 0.55 }),
    stone: mat(0x2e2e30, { roughness: 0.25, metalness: 0.1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe3ea, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false }),
    screen: new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.2, emissive: 0x18324f, emissiveIntensity: 0.6 }),
    leaf: mat(0x3d7a4a, { roughness: 0.8 }),
    pot: mat(0xd7d2c8, { roughness: 0.7 }),
    cardboard: mat(0xb48a5a, { roughness: 0.9 }),
    red: mat(RED, { roughness: 0.5 }),
    rug: new THREE.MeshStandardMaterial({ map: tx.rug, roughness: 1 }),
  };
}

// ------------------------------------------------------------------ small helpers
function box(g, w, h, d, m, x, y, z, ry = 0) {
  const k = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); k.position.set(x, y, z); k.rotation.y = ry; g.add(k); return k;
}
function cyl(g, rt, rb, h, m, x, y, z, seg = 20) {
  const k = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m); k.position.set(x, y, z); g.add(k); return k;
}
function place(g, x, z, ry = 0) { g.position.set(x, 0, z); g.rotation.y = ry; return shadowed(g); }

// ------------------------------------------------------------------ furniture pieces (origin on the floor, facing +z)
export function chair(M, ry = 0) {                       // meeting chair: fabric seat, steel sled base
  const g = new THREE.Group();
  box(g, 0.48, 0.07, 0.46, M.fabricDark, 0, 0.46, 0);
  box(g, 0.48, 0.42, 0.06, M.fabricDark, 0, 0.72, -0.22).rotation.x = -0.08;
  for (const sx of [-0.21, 0.21]) { box(g, 0.025, 0.44, 0.025, M.steel, sx, 0.22, 0.18); box(g, 0.025, 0.44, 0.025, M.steel, sx, 0.22, -0.18); box(g, 0.025, 0.025, 0.4, M.steel, sx, 0.012, 0); }
  g.rotation.y = ry; return g;
}
export function officeChair(M, ry = 0) {
  const g = new THREE.Group();
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; box(g, 0.05, 0.04, 0.32, M.black, Math.sin(a) * 0.15, 0.06, Math.cos(a) * 0.15, a); cyl(g, 0.03, 0.03, 0.04, M.black, Math.sin(a) * 0.3, 0.03, Math.cos(a) * 0.3, 10); }
  cyl(g, 0.03, 0.03, 0.36, M.steel, 0, 0.26, 0, 12);
  box(g, 0.5, 0.08, 0.48, M.black, 0, 0.47, 0);
  box(g, 0.46, 0.55, 0.06, M.charcoal, 0, 0.82, -0.24).rotation.x = -0.12;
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
function monitor(M) {
  const g = new THREE.Group();
  box(g, 0.2, 0.015, 0.16, M.black, 0, 0.008, 0);
  box(g, 0.04, 0.3, 0.03, M.black, 0, 0.16, -0.03);
  box(g, 0.6, 0.36, 0.025, M.black, 0, 0.42, -0.02);
  box(g, 0.56, 0.32, 0.005, M.screen, 0, 0.42, -0.006);
  return g;
}
function sofa(M, w = 2) {
  const g = new THREE.Group();
  box(g, w, 0.2, 0.85, M.black, 0, 0.12, 0);
  box(g, w - 0.3, 0.16, 0.62, M.fabric, 0, 0.3, 0.07);
  box(g, w, 0.5, 0.2, M.fabric, 0, 0.47, -0.33);
  for (const sx of [-1, 1]) box(g, 0.16, 0.38, 0.85, M.fabric, sx * (w / 2 - 0.08), 0.37, 0);
  return g;
}
function rack(M) {                                   // server rack with indicator lights
  const g = new THREE.Group();
  box(g, 0.62, 2.0, 1.0, M.black, 0, 1.0, 0);
  box(g, 0.56, 1.86, 0.01, mat(0x2a2c30, { roughness: 0.3, metalness: 0.5 }), 0, 1.0, 0.505);
  const led = new THREE.MeshBasicMaterial({ color: 0x5be37d }), amber = new THREE.MeshBasicMaterial({ color: 0xf5b642 });
  for (let k = 0; k < 14; k++) box(g, 0.03, 0.015, 0.01, k % 5 === 2 ? amber : led, -0.22 + (k % 2) * 0.05, 0.25 + k * 0.12, 0.512);
  return g;
}
function cardboard(M, w, h, d) { const g = new THREE.Group(); box(g, w, h, d, M.cardboard, 0, h / 2, 0); box(g, w * 1.002, 0.02, 0.05, mat(0xd8c9a8), 0, h, 0); return g; }

// ------------------------------------------------------------------ surfaces from the world (tables, shelves, counters)
export function furniture(s, M) {
  const [x0, y0, x1, y1] = s.rect, w = x1 - x0 + 1, d = y1 - y0 + 1, h = Math.min(1.8, s.height);
  const g = new THREE.Group();
  if (s.id === "meeting_table") {
    box(g, w - 0.1, 0.05, d - 0.2, M.walnut, 0, h - 0.025, 0);
    for (const sx of [-1, 1]) { box(g, 0.08, h - 0.05, d - 0.8, M.black, sx * (w / 2 - 0.6), (h - 0.05) / 2, 0); box(g, 0.5, 0.04, d - 0.5, M.black, sx * (w / 2 - 0.6), 0.02, 0); }
    cyl(g, 0.12, 0.12, 0.03, M.black, 0, h + 0.015, 0, 24);                       // conference speaker
    const n = Math.round((w - 0.6) / 0.9);
    for (let i = 0; i < n; i++) {
      const cx = -w / 2 + 0.75 + i * ((w - 1.5) / Math.max(1, n - 1));
      const a = chair(M, 0); a.position.set(cx, 0, -d / 2 - 0.05); g.add(a);
      const b = chair(M, Math.PI); b.position.set(cx, 0, d / 2 + 0.05); g.add(b);
    }
    const e1 = chair(M, Math.PI / 2); e1.position.set(-w / 2 - 0.05, 0, 0); g.add(e1);
    const e2 = chair(M, -Math.PI / 2); e2.position.set(w / 2 + 0.05, 0, 0); g.add(e2);
  } else if (s.id === "desk") {
    // a bench of three workstations; the robot's slots are the trays on the desk
    box(g, w - 0.08, 0.04, d - 0.2, M.whiteLam, 0, h - 0.02, 0);
    for (let i = 0; i <= 3; i++) box(g, 0.05, h - 0.04, d - 0.3, M.steel, -w / 2 + 0.12 + i * ((w - 0.24) / 3), (h - 0.04) / 2, 0);
    box(g, w - 0.3, 0.32, 0.02, mat(0x8a9a8f, { roughness: 0.95 }), 0, h + 0.16, -d / 2 + 0.13);    // privacy screen
    for (let i = 0; i < 3; i++) {
      const cx = -w / 2 + (i + 0.5) * (w / 3);
      const mon = monitor(M); mon.position.set(cx + 0.35, h, -d / 2 + 0.38); g.add(mon);
      box(g, 0.44, 0.02, 0.14, M.charcoal, cx + 0.35, h + 0.01, -0.02);
      const c = officeChair(M, Math.PI); c.position.set(cx + 0.35, 0, d / 2 + 0.25); g.add(c);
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
    const c = officeChair(M, 0); c.position.set(-w / 2 + 0.9, 0, -d / 2 - 0.55); g.add(c);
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
    const tv = new THREE.Group(); box(tv, 1.7, 0.98, 0.05, M.black, 0, 0, 0); box(tv, 1.62, 0.9, 0.01, M.screen, 0, 0, 0.026);
    tv.position.set(k[0] + 3.0, 0.95, k[1] - 0.37); scene.add(shadowed(tv));
    const wb = new THREE.Group(); box(wb, 1.6, 0.9, 0.03, M.whiteLam, 0, 0, 0); box(wb, 1.6, 0.03, 0.08, M.steel, 0, -0.46, 0.03);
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
    for (const zz of [k[1] + 1.0, k[3] - 0.6]) for (let x = k[0] + 1.6; x < k[2] - 0.5; x += 0.64) add(rack(M), x, zz, zz > k[1] + 2 ? Math.PI : 0);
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
  // pieces: [cx, cz, sx, sz, kind]  kind 0 = full wall, 1 = window (sill + glass)
  const pieces = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!isWall(x, y)) continue;
    const t = outer(x, y) ? 0.3 : 0.2, kind = windows.has(x + "," + y) ? 1 : 0;
    const cx = x + 0.5, cz = y + 0.5;
    pieces.push([cx, cz, t, t, kind]);
    if (link(x + 1, y)) pieces.push([cx + 0.25 + t / 4, cz, 0.5 - t / 2, t, kind]);
    if (link(x - 1, y)) pieces.push([cx - 0.25 - t / 4, cz, 0.5 - t / 2, t, kind]);
    if (link(x, y + 1)) pieces.push([cx, cz + 0.25 + t / 4, t, 0.5 - t / 2, kind]);
    if (link(x, y - 1)) pieces.push([cx, cz - 0.25 - t / 4, t, 0.5 - t / 2, kind]);
  }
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
}

// a door in a one-cell opening: frame, and a leaf that is open, or closed and red when the door is locked
export function door(d, st, M) {
  const [x, y] = d.cell, W = st.width, H = st.height;
  const wallX = (xx, yy) => xx >= 0 && yy >= 0 && xx < W && yy < H && st.grid[yy][xx] === 1;
  const alongX = wallX(x - 1, y) || wallX(x + 1, y);          // the wall runs along x, people cross along z
  const g = new THREE.Group();
  const frameM = M.charcoal;
  if (alongX) { box(g, 0.06, WALL_H, 0.14, frameM, -0.47, WALL_H / 2, 0); box(g, 0.06, WALL_H, 0.14, frameM, 0.47, WALL_H / 2, 0); }
  else { box(g, 0.14, WALL_H, 0.06, frameM, 0, WALL_H / 2, -0.47); box(g, 0.14, WALL_H, 0.06, frameM, 0, WALL_H / 2, 0.47); }
  const open = new THREE.Group(), shut = new THREE.Group();
  // open leaf stands against the jamb, swung 90 degrees
  if (alongX) box(open, 0.04, WALL_H - 0.02, 0.86, M.oak, -0.42, (WALL_H - 0.02) / 2, 0.47);
  else box(open, 0.86, WALL_H - 0.02, 0.04, M.oak, 0.47, (WALL_H - 0.02) / 2, -0.42);
  if (alongX) box(shut, 0.9, WALL_H - 0.02, 0.05, M.red, 0, (WALL_H - 0.02) / 2, 0);
  else box(shut, 0.05, WALL_H - 0.02, 0.9, M.red, 0, (WALL_H - 0.02) / 2, 0);
  shut.visible = false;
  g.add(open, shut);
  g.position.set(x + 0.5, 0, y + 0.5);
  shadowed(g);
  return { g, open, shut };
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

// ------------------------------------------------------------------ robot, people, obstacles
export function robotModel(M) {
  // a mobile service robot: round base with bumper and lidar, slim torso, a tray arm and a head with a face screen
  const g = new THREE.Group();
  const shell = mat(0xf4f4f1, { roughness: 0.3 }), grey = mat(0x5d6168, { roughness: 0.5, metalness: 0.3 }), dark = mat(0x111214, { roughness: 0.4 });
  cyl(g, 0.34, 0.35, 0.22, shell, 0, 0.14, 0, 48);
  cyl(g, 0.355, 0.355, 0.06, dark, 0, 0.07, 0, 48);                  // bumper
  const strip = new THREE.Mesh(new THREE.TorusGeometry(0.343, 0.008, 6, 64), new THREE.MeshBasicMaterial({ color: 0x7fd4ff }));
  strip.rotation.x = Math.PI / 2; strip.position.y = 0.2; g.add(strip);
  cyl(g, 0.07, 0.07, 0.05, dark, 0.2, 0.275, 0, 20);                  // lidar puck
  cyl(g, 0.12, 0.15, 0.68, shell, -0.05, 0.59, 0, 32);               // torso column
  cyl(g, 0.13, 0.13, 0.04, grey, -0.05, 0.95, 0, 32);
  const head = new THREE.Group(); head.position.set(-0.03, 1.1, 0); g.add(head);
  box(head, 0.2, 0.24, 0.3, shell, 0, 0, 0);
  box(head, 0.012, 0.17, 0.25, dark, 0.1, 0.0, 0);
  const eye = new THREE.MeshBasicMaterial({ color: 0x7fd4ff });
  for (const z of [-0.06, 0.06]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.022, 16), eye); e.rotation.y = Math.PI / 2; e.position.set(0.107, 0.02, z); head.add(e); }
  cyl(head, 0.03, 0.03, 0.05, dark, 0.04, 0.14, 0, 14);               // depth camera on top
  // arm and tray: the held object rides on the tray
  box(g, 0.08, 0.08, 0.1, grey, 0.08, 0.78, 0);
  box(g, 0.34, 0.05, 0.06, grey, 0.27, 0.78, 0);
  box(g, 0.34, 0.02, 0.36, dark, 0.48, 0.81, 0);
  const slot = new THREE.Group(); slot.position.set(0.48, 0.82, 0); g.add(slot);
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.54, 48), new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.55 }));
  halo.rotation.x = -Math.PI / 2; halo.position.y = 0.008; g.add(halo);
  shadowed(g); halo.castShadow = false; strip.castShadow = false;
  return { g, slot, head };
}

export function person(color, M) {
  // simple architectural figure: legs, torso, arms, head
  const g = new THREE.Group();
  const cloth = mat(color, { roughness: 0.8 }), skin = mat(0xd9b08c, { roughness: 0.7 }), trousers = mat(0x2c2f35, { roughness: 0.8 });
  for (const z of [-0.09, 0.09]) { box(g, 0.13, 0.82, 0.13, trousers, 0, 0.41, z); box(g, 0.24, 0.07, 0.12, M.black, 0.05, 0.035, z); }
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 6, 16), cloth); torso.position.y = 1.16; torso.scale.set(0.75, 1, 1.15); g.add(torso);
  for (const z of [-0.25, 0.25]) { const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.5, 4, 10), cloth); a.position.set(0, 1.1, z); a.rotation.x = z > 0 ? -0.08 : 0.08; g.add(a); }
  const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 16), skin); h.position.y = 1.6; g.add(h);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x2a211b)); hair.position.y = 1.62; g.add(hair);
  return shadowed(g);
}

export function cart(M) {                                 // a loaded trolley, used for anything blocking a corridor cell
  const g = new THREE.Group();
  box(g, 0.85, 0.04, 0.6, M.steel, 0, 0.18, 0);
  for (const sx of [-0.36, 0.36]) for (const sz of [-0.24, 0.24]) { cyl(g, 0.04, 0.04, 0.03, M.black, sx, 0.05, sz, 12).rotation.x = Math.PI / 2; box(g, 0.02, 0.12, 0.02, M.steel, sx, 0.11, sz); }
  box(g, 0.03, 0.75, 0.55, M.steel, -0.42, 0.55, 0);
  const a = cardboard(M, 0.5, 0.35, 0.45); a.position.set(0.05, 0.2, 0); g.add(a);
  const b = cardboard(M, 0.4, 0.3, 0.35); b.position.set(0.05, 0.55, 0.02); b.rotation.y = 0.2; g.add(b);
  return shadowed(g);
}

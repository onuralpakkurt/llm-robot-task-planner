// The things in the 3D scene that move or change: the service robot, people, doors, obstacles and the task objects.
// All of it is built from three.js primitives, like the office itself (office3d.js).
import * as THREE from "three";
import { box, cyl, mat, cardboard, shadowed, INK, RED, WALL_H } from "./office3d.js";

export const OBJ = { red: 0xd62828, orange: 0xf08019, blue: 0x2563c9, green: 0x2f8f4e, black: 0x26272b, gray: 0x9a9fa6, white: 0xf4f3ee };
export const TR_COLOR = { red: "kırmızı", orange: "turuncu", blue: "mavi", green: "yeşil", black: "siyah", gray: "gri", white: "beyaz" };
export const TR_CAT = { file: "dosya", laptop: "laptop", box: "alet kutusu", plant: "bitki", mug: "kupa", bottle: "su şişesi", knife: "bıçak", coffee: "kahve" };

// ------------------------------------------------------------------ robot
// Differential-drive base with a bumper and a lidar, a slim column with a lift, a tray on two forks, and a pan-tilt
// head that turns towards what the robot is looking at.
export function robotModel(M) {
  const g = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color: 0xf1efe9, roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.25 });
  const grey = mat(0x50545a, { roughness: 0.45, metalness: 0.4 }), dark = mat(0x101113, { roughness: 0.35 });
  const light = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const lathe = (pts, m, y, seg = 56) => { const k = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg), m); k.position.y = y; g.add(k); return k; };
  lathe([[0, 0], [0.35, 0], [0.37, 0.02], [0.37, 0.09], [0.35, 0.11], [0, 0.11]], dark, 0.03);                                  // bumper
  lathe([[0, 0], [0.34, 0], [0.345, 0.05], [0.33, 0.12], [0.27, 0.165], [0.16, 0.18], [0, 0.18]], shell, 0.155);                // body
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.352, 0.011, 8, 72), light); ring.rotation.x = Math.PI / 2; ring.position.y = 0.148; g.add(ring);
  for (const z of [-0.3, 0.3]) { const w = cyl(g, 0.085, 0.085, 0.05, dark, 0, 0.085, z, 24); w.rotation.x = Math.PI / 2; }
  const lidar = cyl(g, 0.065, 0.065, 0.055, dark, 0.2, 0.345, 0, 28);
  const lidarSpin = box(g, 0.02, 0.022, 0.131, light, 0.2, 0.35, 0);
  // column and head
  box(g, 0.17, 0.78, 0.2, shell, -0.1, 0.7, 0, 0, 0.07);
  box(g, 0.02, 0.6, 0.07, dark, -0.009, 0.7, 0, 0, 0.008);                         // lift rail
  cyl(g, 0.045, 0.055, 0.09, grey, -0.1, 1.12, 0, 20);
  const head = new THREE.Group(); head.position.set(-0.08, 1.27, 0); g.add(head);
  box(head, 0.2, 0.22, 0.36, shell, 0, 0, 0, 0, 0.09);
  box(head, 0.03, 0.15, 0.3, dark, 0.092, 0.0, 0, 0, 0.014);
  const eyes = [];
  for (const z of [-0.07, 0.07]) { const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.022, 4, 12), light); e.position.set(0.107, 0.005, z); head.add(e); eyes.push(e); }
  cyl(head, 0.02, 0.02, 0.02, grey, 0.1, 0.092, 0, 16).rotation.z = Math.PI / 2;   // camera above the visor
  // lift, forks and tray (the object in hand rides here)
  const arm = new THREE.Group(); arm.position.set(0, 0.72, 0); g.add(arm);
  box(arm, 0.07, 0.12, 0.13, grey, 0.02, 0, 0, 0, 0.02);
  const fork = new THREE.Group(); arm.add(fork);
  for (const z of [-0.11, 0.11]) box(fork, 0.42, 0.03, 0.035, grey, 0.22, -0.01, z, 0, 0.01);
  box(fork, 0.4, 0.02, 0.46, dark, 0.42, 0.015, 0, 0, 0.009);
  box(fork, 0.4, 0.03, 0.015, shell, 0.42, 0.035, 0.225); box(fork, 0.4, 0.03, 0.015, shell, 0.42, 0.035, -0.225);
  const slot = new THREE.Group(); slot.position.set(0.42, 0.027, 0); fork.add(slot);
  shadowed(g); ring.castShadow = lidarSpin.castShadow = false;
  return { g, slot, head, arm, fork, light, lidarSpin, eyes, lidar };
}

// ------------------------------------------------------------------ people and obstacles
export function person(color, M) {
  const g = new THREE.Group();
  const cloth = mat(color, { roughness: 0.85 }), skin = mat(0xcfa27c, { roughness: 0.65 }), trousers = mat(0x2a2d33, { roughness: 0.85 });
  const cap = (r, l, m, x, y, z, rx = 0, rz = 0) => { const k = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 18), m); k.position.set(x, y, z); k.rotation.set(rx, 0, rz); g.add(k); return k; };
  for (const z of [-0.09, 0.09]) { cap(0.075, 0.68, trousers, 0, 0.45, z); box(g, 0.27, 0.08, 0.11, M.black, 0.05, 0.04, z, 0, 0.035); }
  const hip = cap(0.13, 0.08, trousers, 0, 0.88, 0); hip.scale.set(0.8, 1, 1.2);
  const torso = cap(0.17, 0.34, cloth, 0, 1.2, 0); torso.scale.set(0.72, 1, 1.18);
  for (const z of [-1, 1]) { cap(0.05, 0.27, cloth, 0, 1.24, z * 0.235, z * -0.1); cap(0.042, 0.22, cloth, 0.07, 0.98, z * 0.255, 0, 0.55); const h = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), skin); h.position.set(0.15, 0.87, z * 0.255); g.add(h); }
  cap(0.045, 0.06, skin, 0, 1.46, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 26, 20), skin); head.scale.set(0.95, 1.12, 0.88); head.position.y = 1.61; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.122, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.52), mat(0x231c18, { roughness: 0.9 }));
  hair.scale.set(1, 1.1, 0.92); hair.position.set(-0.012, 1.625, 0); hair.rotation.z = 0.22; g.add(hair);
  return shadowed(g);
}

export function cart(M) {                                 // a loaded trolley, for an obstacle in the corridor
  const g = new THREE.Group();
  box(g, 0.88, 0.05, 0.6, M.steel, 0, 0.18, 0, 0, 0.02);
  for (const sx of [-0.36, 0.36]) for (const sz of [-0.24, 0.24]) { cyl(g, 0.055, 0.055, 0.035, M.black, sx, 0.06, sz, 16).rotation.x = Math.PI / 2; box(g, 0.02, 0.1, 0.02, M.steel, sx, 0.12, sz); }
  for (const z of [-0.26, 0.26]) box(g, 0.03, 0.8, 0.03, M.steel, -0.42, 0.58, z);
  box(g, 0.03, 0.03, 0.55, M.steel, -0.42, 0.97, 0);
  const a = cardboard(M, 0.52, 0.36, 0.46); a.position.set(0.05, 0.205, 0); g.add(a);
  const b = cardboard(M, 0.42, 0.3, 0.36); b.position.set(0.03, 0.575, 0.02); b.rotation.y = 0.2; g.add(b);
  return shadowed(g);
}

// a hinged door in a one-cell opening. swing: 0 = closed, 1 = open.  A locked door is red.
export function door(d, st, M) {
  const [x, y] = d.cell, W = st.width, H = st.height, h = WALL_H - 0.02;
  const wall = (xx, yy) => xx >= 0 && yy >= 0 && xx < W && yy < H && st.grid[yy][xx] === 1;
  const g = new THREE.Group(), hinge = new THREE.Group(), leafM = M.oak;
  for (const s of [-1, 1]) box(g, 0.06, WALL_H + 0.02, 0.24, M.charcoal, s * 0.47, (WALL_H + 0.02) / 2, 0);
  hinge.position.set(-0.44, 0, 0);
  const leaf = box(hinge, 0.88, h, 0.045, leafM, 0.44, h / 2, 0, 0, 0.012);
  for (const z of [-0.05, 0.05]) box(hinge, 0.12, 0.022, 0.022, M.steel, 0.78, 0.98, z, 0, 0.008);
  const sign = box(hinge, 0.5, 0.12, 0.052, M.red, 0.44, 0.72, 0); sign.visible = false;
  g.add(hinge);
  if (!(wall(x - 1, y) || wall(x + 1, y))) g.rotation.y = Math.PI / 2;      // the wall runs along z
  g.position.set(x + 0.5, 0, y + 0.5);
  shadowed(g);
  let swing = 1;
  return {
    g, cell: d.cell, target: 1,
    set(shut, locked) { this.target = shut ? 0 : 1; leaf.material = locked ? M.red : leafM; sign.visible = shut && !locked; },
    tick(dt) { swing += (this.target - swing) * Math.min(1, dt * 5); hinge.rotation.y = -swing * Math.PI * 0.53; return Math.abs(this.target - swing) > 0.002; },
  };
}

// ------------------------------------------------------------------ task objects
export function objectModel(o) {
  const g = new THREE.Group(), c = OBJ[o.color] ?? 0xcccccc;
  const add = (geo, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); g.add(k); return k; };
  switch (o.category) {
    case "file": {                                        // a lever-arch folder lying on its side
      const cover = mat(c, { roughness: 0.5 }), paper = mat(0xf7f5ee, { roughness: 0.95 });
      box(g, 0.44, 0.014, 0.58, cover, 0, 0.008, 0); box(g, 0.44, 0.014, 0.58, cover, 0, 0.1, 0);
      box(g, 0.02, 0.1, 0.58, cover, -0.21, 0.054, 0, 0, 0.008); box(g, 0.39, 0.074, 0.54, paper, 0.005, 0.054, 0);
      box(g, 0.2, 0.004, 0.13, paper, 0.03, 0.109, -0.12); box(g, 0.13, 0.002, 0.012, mat(0x333333), 0.03, 0.112, -0.14); box(g, 0.09, 0.002, 0.012, mat(0x333333), 0.01, 0.112, -0.105);
      break;
    }
    case "laptop": {
      const body = mat(0x3b3d42, { metalness: 0.6, roughness: 0.35 });
      box(g, 0.6, 0.026, 0.42, body, 0, 0.014, 0, 0, 0.01); box(g, 0.5, 0.003, 0.2, mat(0x17181a), 0, 0.028, -0.06); box(g, 0.16, 0.003, 0.1, mat(0x55585e), 0, 0.028, 0.12);
      const lid = new THREE.Group(); lid.position.set(0, 0.026, -0.2); lid.rotation.x = -0.32; g.add(lid);
      box(lid, 0.6, 0.4, 0.018, body, 0, 0.2, 0, 0, 0.008);
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.35), new THREE.MeshBasicMaterial({ color: 0x9fb4c9 })); s.position.set(0, 0.2, 0.0101); lid.add(s);
      const t = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.2), new THREE.MeshBasicMaterial({ color: 0xf2f1ec })); t.position.set(0.02, 0.2, 0.011); lid.add(t);
      break;
    }
    case "mug": {
      const m = mat(c, { roughness: 0.25 });
      const k = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.105, 0], [0.12, 0.02], [0.125, 0.24], [0.112, 0.24], [0.105, 0.03], [0, 0.03]].map(([r, h]) => new THREE.Vector2(r, h)), 40), m); g.add(k);
      add(new THREE.TorusGeometry(0.068, 0.018, 12, 28, Math.PI * 1.1), m, 0.12, 0.13, 0).rotation.z = -Math.PI * 0.55;
      break;
    }
    case "bottle": {
      const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.12, transparent: true, opacity: 0.82, clearcoat: 1 });
      g.add(new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.085, 0], [0.095, 0.02], [0.095, 0.3], [0.08, 0.37], [0.038, 0.44], [0.036, 0.49], [0, 0.49]].map(([r, h]) => new THREE.Vector2(r, h)), 36), m));
      add(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 24), mat(0xf1efe9), 0, 0.51); add(new THREE.CylinderGeometry(0.0965, 0.0965, 0.11, 36, 1, true), mat(0xf1efe9), 0, 0.19);
      break;
    }
    case "knife": {
      box(g, 0.36, 0.008, 0.055, mat(0xc9cdd2, { metalness: 0.95, roughness: 0.18 }), -0.12, 0.02, 0); box(g, 0.2, 0.035, 0.045, mat(0x26272b), 0.15, 0.02, 0, 0, 0.015);
      box(g, 0.62, 0.018, 0.3, mat(0xb98a55, { roughness: 0.7 }), 0, 0.004, 0, 0, 0.008);
      break;
    }
    case "coffee": {
      const m = mat(c, { roughness: 0.25 });
      add(new THREE.CylinderGeometry(0.2, 0.13, 0.025, 40), m, 0, 0.0125);
      g.add(Object.assign(new THREE.Mesh(new THREE.LatheGeometry([[0, 0.02], [0.07, 0.02], [0.12, 0.09], [0.13, 0.17], [0.12, 0.17], [0.1, 0.09], [0, 0.05]].map(([r, h]) => new THREE.Vector2(r, h)), 40), m)));
      add(new THREE.CylinderGeometry(0.118, 0.118, 0.004, 32), mat(0x3b2213, { roughness: 0.2 }), 0, 0.15); add(new THREE.TorusGeometry(0.045, 0.013, 10, 22, Math.PI * 1.1), m, 0.13, 0.11, 0).rotation.z = -Math.PI * 0.55;
      break;
    }
    case "plant": {
      add(new THREE.CylinderGeometry(0.15, 0.11, 0.22, 28), mat(0xb7683e, { roughness: 0.8 }), 0, 0.11);
      const leafM = mat(c, { roughness: 0.75, side: THREE.DoubleSide });
      for (let k = 0; k < 16; k++) { const a = k * 2.4, r = 0.05 + (k % 4) * 0.035, l = add(new THREE.SphereGeometry(0.1, 10, 8), leafM, Math.cos(a) * r, 0.27 + (k % 5) * 0.055, Math.sin(a) * r); l.scale.set(0.5, 1.35, 0.22); l.rotation.set(Math.sin(a) * 0.7, -a, Math.cos(a) * 0.7); }
      break;
    }
    case "box": {                                         // steel toolbox
      const m = mat(c, { metalness: 0.35, roughness: 0.4 });
      box(g, 0.74, 0.24, 0.36, m, 0, 0.12, 0, 0, 0.015); box(g, 0.76, 0.07, 0.38, m, 0, 0.27, 0, 0, 0.02); box(g, 0.76, 0.012, 0.382, mat(0x1b1c1f), 0, 0.235, 0);
      for (const x of [-0.2, 0.2]) { box(g, 0.06, 0.08, 0.02, mat(0xc9cdd2, { metalness: 0.9, roughness: 0.3 }), x, 0.235, 0.187); box(g, 0.03, 0.09, 0.03, mat(0x1b1c1f), x * 0.8, 0.34, 0); }
      box(g, 0.38, 0.035, 0.045, mat(0x1b1c1f), 0, 0.39, 0, 0, 0.015);
      break;
    }
    default: add(new THREE.SphereGeometry(0.18, 18, 14), mat(c), 0, 0.18);
  }
  return shadowed(g);
}

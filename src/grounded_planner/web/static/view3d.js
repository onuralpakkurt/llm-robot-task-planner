// 3D view of the same world, drawn with three.js (vendored under /vendor/three, MIT licence).
// It reads the same /api data as the 2D map: nothing here decides anything, it only draws.
import * as THREE from "three";
import { OrbitControls } from "/vendor/three/OrbitControls.js";

const OBJ = { red: 0xef4444, orange: 0xfb923c, blue: 0x3b82f6, green: 0x22c55e, black: 0x1f2937,
  gray: 0x9ca3af, white: 0xf1f5f9 };
const ROOM = { meeting_room: 0x1c2b4d, office: 0x1a2e4a, kitchen: 0x262b45, storage: 0x20263f,
  corridor: 0x151e33, lobby: 0x1d2745, server_room: 0x2a1f38 };

let renderer, scene, camera, controls, host, stat = null, built = false;
const dyn = { objects: new Map(), people: new Map(), blocked: [], doors: new Map(), path: null, robot: null,
  held: null, user: null };

function label(text, color = "#94a0b8", size = 44) {
  const c = document.createElement("canvas"); const g = c.getContext("2d");
  g.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + 16; c.width = w; c.height = size + 16;
  g.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`; g.fillStyle = color; g.textBaseline = "top";
  g.fillText(text, 8, 6);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(w / 60, (size + 16) / 60, 1); return sp;
}

function objectMesh(o) {
  const mat = new THREE.MeshStandardMaterial({ color: OBJ[o.color] ?? 0xcccccc, roughness: 0.55 });
  let m;
  switch (o.category) {
    case "file": m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.06, 0.6), mat); m.position.y = 0.03; break;
    case "laptop": {
      m = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.04, 0.42), mat); base.position.y = 0.02;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.03), mat); lid.position.set(0, 0.22, -0.2);
      lid.rotation.x = -0.25; m.add(base, lid); break;
    }
    case "mug": m = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.13, 0.26, 20), mat); m.position.y = 0.13; break;
    case "bottle": m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.5, 16), mat); m.position.y = 0.25; break;
    case "knife": m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.08), mat); m.position.y = 0.02; break;
    case "coffee": m = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.2, 20), mat); m.position.y = 0.1; break;
    case "plant": {
      m = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.22, 16),
        new THREE.MeshStandardMaterial({ color: 0x9a5b35 })); pot.position.y = 0.11;
      const leaves = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mat); leaves.position.y = 0.38;
      m.add(pot, leaves); break;
    }
    case "box": m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.35, 0.4), mat); m.position.y = 0.18; break;
    default: m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), mat); m.position.y = 0.18;
  }
  const g = new THREE.Group(); g.add(m);
  if (o.hazard) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xf87171 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.01; g.add(ring);
  }
  return g;
}

function surfaceTop(x, y) {
  for (const s of stat.surfaces) {
    const [x0, y0, x1, y1] = s.rect;
    if (x >= x0 && x <= x1 + 1 && y >= y0 && y <= y1 + 1) return Math.min(1.6, s.height);
  }
  return 0;
}

function build(st) {
  stat = st;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1020);
  scene.add(new THREE.HemisphereLight(0xdfe7ff, 0x202638, 1.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(10, 25, 8); scene.add(sun);
  const W = st.width, H = st.height;
  // floor tinted per room, walls as one instanced mesh
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ color: 0x121a2e }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(W / 2, 0, H / 2); scene.add(floor);
  for (const r of st.rooms) {
    const [x0, y0, x1, y1] = r.rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ color: ROOM[r.id] ?? 0x121a2e }));
    p.rotation.x = -Math.PI / 2; p.position.set(x0 + w / 2, 0.005, y0 + h / 2); scene.add(p);
    const l = label(r.name.toUpperCase() + (r.restricted ? " (yetkisiz)" : ""), r.restricted ? "#c4a3ff" : "#94a0b8");
    l.position.set(x0 + w / 2, 1.3, y0 + 0.9); scene.add(l);
  }
  const walls = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (st.grid[y][x] === 1) walls.push([x, y]);
  const wm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.9, 1),
    new THREE.MeshStandardMaterial({ color: 0x2c3654, roughness: 0.9 }), walls.length);
  const mtx = new THREE.Matrix4();
  walls.forEach(([x, y], i) => { mtx.makeTranslation(x + 0.5, 0.45, y + 0.5); wm.setMatrixAt(i, mtx); });
  scene.add(wm);
  for (const z of st.zones) {
    const [x0, y0, x1, y1] = z.rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: 0xb91c1c, transparent: true, opacity: 0.45 }));
    p.rotation.x = -Math.PI / 2; p.position.set(x0 + w / 2, 0.02, y0 + h / 2); scene.add(p);
    const l = label("MERDİVEN · yasak", "#ffb4b4"); l.position.set(x0 + w / 2, 1.6, y0 + h / 2); scene.add(l);
  }
  for (const s of st.surfaces) {
    const [x0, y0, x1, y1] = s.rect, w = x1 - x0 + 1, h = y1 - y0 + 1, ht = Math.min(1.6, s.height);
    const b = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, ht, h - 0.1),
      new THREE.MeshStandardMaterial({ color: 0x8a6446, roughness: 0.8 }));
    b.position.set(x0 + w / 2, ht / 2, y0 + h / 2); scene.add(b);
  }
  for (const d of st.doors) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x5b2130, transparent: true, opacity: 0.85 }));
    m.position.set(d.cell[0] + 0.5, 0.55, d.cell[1] + 0.5); m.visible = false; scene.add(m); dyn.doors.set(d.id, m);
  }
  const dock = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.45, 24), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
  dock.rotation.x = -Math.PI / 2; dock.position.set(st.dock[0] + 0.5, 0.03, st.dock[1] + 0.5); scene.add(dock);
  dyn.user = person(0xf0abfc, "kullanıcı"); dyn.user.position.set(st.user[0] + 0.5, 0, st.user[1] + 0.5); scene.add(dyn.user);
  // robot
  const robot = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.5, 28),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, metalness: 0.2, roughness: 0.35 }));
  body.position.y = 0.3;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.35, 20),
    new THREE.MeshStandardMaterial({ color: 0xe6eaf2 })); head.position.y = 0.72;
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.3), new THREE.MeshBasicMaterial({ color: 0x04121f }));
  eye.position.set(0.12, 0.78, 0); robot.add(body, head, eye); robot.userData.eye = eye;
  scene.add(robot); dyn.robot = robot;
  built = true;
}

function person(color, text) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.8, 6, 14), new THREE.MeshStandardMaterial({ color }));
  b.position.y = 0.65; g.add(b);
  const l = label(text, "#e6eaf2", 36); l.position.y = 1.7; g.add(l);
  return g;
}

function update(state) {
  if (!built) return;
  // objects
  const seen = new Set();
  for (const o of state.objects) {
    seen.add(o.id);
    let m = dyn.objects.get(o.id);
    const key = `${o.category}:${o.color}`;
    if (!m || m.userData.key !== key) {
      if (m) scene.remove(m);
      m = objectMesh(o); m.userData.key = key; scene.add(m); dyn.objects.set(o.id, m);
    }
    const nAtUser = state.objects.filter((x) => x.at_user).map((x) => x.id);
    if (o.held) {
      const [rx, ry] = state.robot.cell; m.position.set(rx + 0.5, 1.0, ry + 0.5); m.visible = true;
    } else if (o.at_user) {
      const i = nAtUser.indexOf(o.id); m.position.set(stat.user[0] + 1.3 + i * 0.7, 0, stat.user[1] + 0.5); m.visible = true;
    } else {
      m.position.set(o.x, surfaceTop(o.x, o.y), o.y); m.visible = true;
    }
  }
  for (const [id, m] of dyn.objects) if (!seen.has(id)) { scene.remove(m); dyn.objects.delete(id); }
  // robot
  const [rx, ry] = state.robot.cell, [hx, hy] = state.robot.heading;
  dyn.robot.position.set(rx + 0.5, 0, ry + 0.5);
  dyn.robot.rotation.y = Math.atan2(-hy, hx);
  // doors, obstacles, people, path
  for (const [id, m] of dyn.doors) m.visible = state.locked.includes(id);
  for (const b of dyn.blocked) scene.remove(b);
  dyn.blocked = state.blocked.map(([x, y]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.8, 0.85), new THREE.MeshStandardMaterial({ color: 0x6b7280 }));
    m.position.set(x + 0.5, 0.4, y + 0.5); scene.add(m); return m;
  });
  const ppl = new Set(Object.keys(state.people));
  for (const [n, c] of Object.entries(state.people)) {
    let p = dyn.people.get(n);
    if (!p) { p = person(0xfb923c, n); scene.add(p); dyn.people.set(n, p); }
    p.position.set(c[0] + 0.5, 0, c[1] + 0.5);
  }
  for (const [n, p] of dyn.people) if (!ppl.has(n)) { scene.remove(p); dyn.people.delete(n); }
  if (dyn.path) { scene.remove(dyn.path); dyn.path = null; }
  if (state.path.length) {
    const pts = [[rx, ry], ...state.path].map(([x, y]) => new THREE.Vector3(x + 0.5, 0.06, y + 0.5));
    dyn.path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 0.3, gapSize: 0.2 }));
    dyn.path.computeLineDistances(); scene.add(dyn.path);
  }
}

function resize() {
  if (!renderer || !host) return;
  const w = host.clientWidth || 800, h = host.clientHeight || 450;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}

function loop() { requestAnimationFrame(loop); if (scene && host && !host.hidden) { controls.update(); renderer.render(scene, camera); } }

window.View3D = {
  show(container, st, state) {
    host = container;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      container.append(renderer.domElement);
      camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 200);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      window.addEventListener("resize", resize);
      loop();
    }
    if (!built || stat !== st) {
      for (const k of ["objects", "people", "doors"]) dyn[k].clear();
      dyn.blocked = []; dyn.path = null; built = false;
      build(st);
      camera.position.set(st.width * 0.5, st.width * 0.9, st.height * 0.5 + st.width * 0.62);
      controls.target.set(st.width / 2, 0, st.height / 2);
    }
    resize(); update(state);
  },
  update(state) { update(state); },
};
window.dispatchEvent(new Event("view3d-ready"));

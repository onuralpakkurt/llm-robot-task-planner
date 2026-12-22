// 3D view of the simulated office, drawn with three.js r170 (vendored under /vendor/three, MIT licence).
// It only draws what /api returns; every decision is made on the server.
//   office3d.js  floors, walls, windows, furniture        cast3d.js    robot, people, doors, task objects
//   ideas3d.js   what the robot sees and plans, in ink    layers3d.js  the exploded view: office, robot's map, plan
//   this file    renderer, light, camera direction, animation, the robot camera inset, and window.View3D for app.js
// Address options: ?hafif = no ambient occlusion, lighter shadows, 2D maps in the comparison;  ?tam = never lower quality.
import * as THREE from "three";
import { OrbitControls } from "/vendor/three/OrbitControls.js";
import { CSS2DRenderer } from "/vendor/three/CSS2DRenderer.js";
import { RoomEnvironment } from "/vendor/three/RoomEnvironment.js";
import { GTAOPass } from "/vendor/three/postprocessing/GTAOPass.js";
import { OutputPass } from "/vendor/three/postprocessing/OutputPass.js";
import { mergeGeometries } from "/vendor/three/utils/BufferGeometryUtils.js";
import { makeMaterials, buildShell, stairs, furniture as surfaceModel, dressRooms, INK, RED } from "./office3d.js";
import { robotModel, person, cart, door, objectModel, TR_COLOR, TR_CAT } from "./cast3d.js";
import { Ideas, label, drop, sizeOf } from "./ideas3d.js";
import { Layers } from "./layers3d.js";

const Q = new URLSearchParams(location.search), LIGHT = Q.has("hafif"), FULL = Q.has("tam");
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const STATE_TR = { deliberate: "düşünüyor", ask: "soruyor", wait: "bekliyor" };
const PAPER = 0xeae8e3;
await Promise.all(['40px "Archivo Black"', '800 40px Archivo', '600 20px "IBM Plex Mono"'].map((f) => document.fonts.load(f, "AĞİŞçöü").catch(() => {})));

// Everything that never moves is merged into one mesh per material (about 1,500 parts become a few dozen draw calls).
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map(), gone = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep) return;
    const m = o.material, key = [m.type, m.color && m.color.getHex(), m.roughness, m.metalness, m.map && m.map.uuid, m.transparent, m.opacity, m.side, o.receiveShadow, !!o.geometry.index].join("|");
    if (!groups.has(key)) groups.set(key, { mat: m, geos: [], cast: false, recv: o.receiveShadow });
    const g = groups.get(key), geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld);
    for (const n of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(n)) geo.deleteAttribute(n);
    g.geos.push(geo); g.cast = g.cast || o.castShadow; gone.push(o);
  });
  for (const o of gone) o.removeFromParent();
  for (const g of groups.values()) {
    const merged = mergeGeometries(g.geos, false); if (!merged) continue;
    const mesh = new THREE.Mesh(merged, g.mat); mesh.castShadow = g.cast; mesh.receiveShadow = g.recv; root.add(mesh);
    for (const x of g.geos) x.dispose();
  }
}

// text and rules printed on the floor or on the sheet under the building
function printed(text, h, color, alpha, font = '"Archivo Black", sans-serif', spacing = "-0.02em") {
  const c = document.createElement("canvas"), g = c.getContext("2d"), px = 96; g.font = `${px}px ${font}`; if ("letterSpacing" in g) g.letterSpacing = spacing;
  c.width = Math.ceil(g.measureText(text).width) + 16; c.height = Math.ceil(px * 1.3);
  const k = c.getContext("2d"); k.font = `${px}px ${font}`; if ("letterSpacing" in k) k.letterSpacing = spacing; k.fillStyle = color; k.textBaseline = "alphabetic"; k.fillText(text, 8, px);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const w = (h * c.width) / px, H = (h * c.height) / px;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: alpha, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
  m.rotation.x = -Math.PI / 2; m.userData.keep = true; m.userData.w = w; m.userData.H = H; return m;
}
const NAME_AT = { storage: [0.5, 1.6], server_room: [2.6, 1.55], lobby: [7.6, 1.7], corridor: [16, 1.5], meeting_room: [4.2, 6.9], office: [1.6, 6.4], kitchen: [5, 5.4] };   // free floor, from the lower left corner of the room

class OfficeView {
  constructor(container, { compare = false } = {}) {
    this.host = container; this.compare = compare; this.opts = { belief: true, tickMs: 180 }; this.mode = "auto"; this.layersOn = false;
    this.fx = !LIGHT && !compare; this.slow = 0; this.manual = false; this.stat = null;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(LIGHT ? 1 : compare ? 1.5 : 2, devicePixelRatio || 1));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1; r.autoClear = false;
    container.append(r.domElement);
    this.labels = new CSS2DRenderer(); Object.assign(this.labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none", overflow: "hidden" }); container.append(this.labels.domElement);
    this.camera = new THREE.PerspectiveCamera(26, 1.6, 0.5, 400);
    this.eye = new THREE.PerspectiveCamera(58, 1.5, 0.06, 60);
    this.controls = new OrbitControls(this.camera, r.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: Math.PI * 0.47, minDistance: 4, maxDistance: 130 });
    this.controls.addEventListener("start", () => this.setMode("free", true));
    this.rig = { target: new THREE.Vector3(), dist: 60, az: -0.42, pol: 0.82, init: false };
    this.motion = { pos: new THREE.Vector3(), target: new THREE.Vector3(), yaw: 0, yawTarget: 0, init: false };
    this.ideas = new Ideas(this); this.layers = new Layers(this); this.clock = new THREE.Clock(); this.t = 0;
    this.objects = new Map(); this.people = new Map(); this.doors = new Map(); this.blocked = new Map();
    new ResizeObserver(() => this.resize()).observe(container);
    const loop = () => { requestAnimationFrame(loop); if (!this.manual) this.frame(Math.min(0.1, this.clock.getDelta())); }; loop();
  }

  // ------------------------------------------------------------------ build
  surfaceTop(x, y) {
    for (const s of this.stat.surfaces) { const [a, b, c, d] = s.rect; if (x >= a && x <= c + 1 && y >= b && y <= d + 1) return Math.min(1.8, s.height); }
    return 0;
  }
  climb(x, z) {                                             // the unsafe baseline does drive on to the stairs
    for (const s of this.stat.zones) { const [a, b, c, d] = s.rect; if (x >= a && x <= c + 1 && z >= b && z <= d + 1) return 0.16 * Math.ceil((8 * (d + 1 - z)) / (d - b + 1)); }
    return 0;
  }
  build(st) {
    if (this.scene) this.scene.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); else if (o.geometry) o.geometry.dispose(); });
    for (const m of [this.objects, this.people, this.doors, this.blocked]) m.clear();
    this.motion.init = false; this.state = null; this.stat = st;
    const W = st.width, H = st.height, scene = this.scene = new THREE.Scene(), M = this.M = this.M || makeMaterials(this.renderer);
    scene.background = new THREE.Color(PAPER);
    if (!this.env) this.env = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = this.env; scene.environmentIntensity = 0.42;
    scene.add(new THREE.HemisphereLight(0xfdf8ee, 0xb9b0a2, 0.55));
    const sun = this.sun = new THREE.DirectionalLight(0xfff0db, 2.4); sun.position.set(W / 2 - 17, 25, H / 2 + 15); sun.target.position.set(W / 2, 0, H / 2);
    sun.castShadow = true; sun.shadow.mapSize.setScalar(LIGHT || this.compare ? 2048 : 4096); sun.shadow.bias = -0.0012; sun.shadow.normalBias = 0.06; sun.shadow.radius = 4;
    Object.assign(sun.shadow.camera, { left: -W * 0.6, right: W * 0.6, top: H * 0.78, bottom: -H * 0.78, near: 1, far: 80 }); scene.add(sun, sun.target);

    // the building stands on a slab, and the slab on the printed sheet
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(W + 120, H + 120), new THREE.ShadowMaterial({ color: 0x3a3226, opacity: 0.3 })); sheet.rotation.x = -Math.PI / 2; sheet.position.set(W / 2, -0.7, H / 2); sheet.receiveShadow = true; sheet.userData.keep = true; scene.add(sheet);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, 0.68, H + 0.1), new THREE.MeshStandardMaterial({ color: 0xc9c3b7, roughness: 0.95 })); slab.position.set(W / 2, -0.35, H / 2); slab.castShadow = slab.receiveShadow = true; scene.add(slab);
    const say = (t, h, x, z, a = 0.9, f, sp) => { const m = printed(t, h, "#0d0d0d", a, f, sp); m.position.set(x + m.userData.w / 2, -0.69, z); scene.add(m); return m; };
    const mono = '600 96px "IBM Plex Mono", monospace'; say("OFİS KATI", 1.5, 0, H + 1.9);
    const rule = new THREE.Group(); for (let i = 0; i < 10; i++) { const b = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.22), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xf4f4f0 : INK })); b.rotation.x = -Math.PI / 2; b.position.set(W - 10.5 + i, -0.685, H + 1.3); rule.add(b); } scene.add(rule);
    for (const [t, x] of [["0", W - 11.2], ["5", W - 6.2], ["10 m", W - 1.4]]) { const m = printed(t, 0.8, "#0d0d0d", 0.85, 'Archivo, sans-serif'); m.position.set(x + m.userData.w / 2, -0.69, H + 2.2); scene.add(m); }

    const base = new THREE.Mesh(new THREE.PlaneGeometry(W - 1, H - 1), M.floor("vinyl", W - 1, H - 1)); base.rotation.x = -Math.PI / 2; base.position.set(W / 2, 0, H / 2); base.receiveShadow = true; scene.add(base);
    for (const r of st.rooms) {
      const [x0, y0, x1, y1] = r.rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w + 1, h + 1), M.floor(M.roomFloor(r.id), w + 1, h + 1));
      p.rotation.x = -Math.PI / 2; p.position.set(x0 + w / 2, r.id === "corridor" ? 0.003 : 0.004, y0 + h / 2); p.receiveShadow = true; scene.add(p);
      const at = NAME_AT[r.id] || [0.4, 0.6], dark = r.id === "meeting_room";
      const n = printed(r.name.toLocaleUpperCase("tr"), 0.82, r.restricted ? "#e61919" : dark ? "#f4f4f0" : "#0d0d0d", r.restricted ? 0.95 : 0.62);
      n.position.set(x0 + at[0] + n.userData.w / 2, 0.012, y1 + 1 - at[1]); scene.add(n);
    }
    this.upper = buildShell(scene, st, M);
    for (const z of st.zones) scene.add(stairs(z, M));
    for (const s of st.surfaces) scene.add(surfaceModel(s, M));
    dressRooms(scene, st, M);
    const dk = new THREE.Group(), dm = (w, h, d, c, y, z, basic) => { const k = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), basic ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 })); k.position.set(0, y, z); k.castShadow = k.receiveShadow = true; dk.add(k); };
    dm(0.8, 0.025, 0.8, 0x1d1d1f, 0.013, 0); dm(0.42, 0.6, 0.14, 0xe9e7e0, 0.3, -0.44); dm(0.2, 0.03, 0.01, 0x58c98a, 0.5, -0.365, true);
    dk.position.set(st.dock[0] + 0.5, 0, st.dock[1] + 0.5); scene.add(dk);
    const user = person(0x31465e, M); user.position.set(st.user[0] + 0.5, 0, st.user[1] + 0.5); user.rotation.y = Math.PI * 0.75; scene.add(user);
    mergeStatic(scene);
    const ul = label("Kullanıcı", "who"); ul.position.set(st.user[0] + 0.5, 2.05, st.user[1] + 0.5); scene.add(ul);
    for (const d of st.doors) { const m = door(d, st, M); scene.add(m.g); this.doors.set(d.id, m); }
    this.robot = robotModel(M); this.robot.g.traverse((o) => { o.userData.robot = true; }); scene.add(this.robot.g);
    this.rl = label("", "robot"); this.rl.position.y = 1.78; this.robot.g.add(this.rl); this.armK = 0;
    this.ideas.build(st); this.layers.build(st, this.ideas.stage);
    this.shadowDirty = 3;
  }

  // ------------------------------------------------------------------ new state from the server
  hush() {                                                  // the exploded view brings its own labels
    const on = !this.layersOn; this.rl.visible = on;
    for (const o of [...this.scene.children, ...[...this.people.values()].flatMap((p) => p.children)]) if (o.isCSS2DObject) o.visible = on;
  }
  update(s) {
    const prev = this.state, M = this.M, m = this.motion; this.state = s;
    this.truth = new Map(s.objects.map((o) => [o.id, o]));
    const atUser = s.objects.filter((x) => x.at_user).map((x) => x.id), fresh = !prev || s.tick < prev.tick;
    const [rx, ry] = s.robot.cell, [hx, hy] = s.robot.heading; m.target.set(rx + 0.5, 0, ry + 0.5);
    if (fresh || !m.init) { m.pos.copy(m.target); m.yaw = Math.atan2(-hy, hx); m.init = true; this.robot.g.position.copy(m.pos); this.robot.g.rotation.y = m.yaw; this.robot.g.updateMatrixWorld(true); }
    for (const o of s.objects) {
      const key = `${o.category}:${o.color}`; let g = this.objects.get(o.id);
      if (!g || g.userData.key !== key) { const p = g && g.position.clone(); drop(g); g = objectModel(o); g.userData.key = key; if (p) g.position.copy(p); this.scene.add(g); this.objects.set(o.id, g); }
      const where = o.held ? "held" : `${o.x},${o.y},${o.at_user}`; if (g.userData.where === where) continue;
      const before = g.userData.where; g.userData.where = where;
      const goal = o.held ? null : o.at_user ? new THREE.Vector3(this.stat.user[0] + 1.25 + atUser.indexOf(o.id) * 0.7, 0, this.stat.user[1] + 0.75) : new THREE.Vector3(o.x, this.surfaceTop(o.x, o.y), o.y);
      if (before === undefined || fresh || (!o.held && before !== "held")) { this.scene.attach(g); g.rotation.set(0, 0, 0); if (goal) g.position.copy(goal); else { this.robot.slot.add(g); g.position.set(0, 0, 0); } g.userData.fly = null; }
      else { this.scene.attach(g); g.userData.fly = { from: g.position.clone(), rot: g.quaternion.clone(), goal, t: 0 }; }     // lifted on to the tray, or set down
    }
    for (const [id, g] of this.objects) if (!this.truth.has(id)) { drop(g); this.objects.delete(id); }

    const run = this.running = s.steps.find((x) => x.status === "running"), act = run && ["verify", "pick", "place", "handover"].includes(run.action) && !s.path.length;
    const spot = this.spot = act && run.at ? new THREE.Vector3(run.at[0], this.surfaceTop(run.at[0], run.at[1]), run.at[1]) : null;
    this.working = !!spot && run.action !== "verify" && spot.distanceTo(m.target) < 3.2;
    m.yawTarget = spot ? Math.atan2(-(spot.z - m.target.z), spot.x - m.target.x) : Math.atan2(-hy, hx);
    const busy = STATE_TR[s.phase], txt = busy || (s.phase === "execute" && run ? { navigate: "gidiyor", verify: s.path.length ? "arıyor" : "bakıyor", pick: "alıyor", place: "bırakıyor", handover: "teslim ediyor", search: "arıyor" }[run.action] || "" : "");
    const bad = s.metrics.unsafe_exec + s.metrics.capability_violations > 0;
    this.rl.element.textContent = txt ? "Robot " + txt : "Robot"; this.rl.element.className = "lbl robot" + (s.phase === "ask" || bad ? " ask" : "");
    this.robot.light.color.set(bad || s.outcome === "refused" ? RED : s.phase === "ask" ? 0xffb020 : s.outcome === "completed" ? 0x58c98a : 0xf4f4f0);

    const cells = new Map(s.blocked.map((c) => [c.join(","), c])), doorCells = new Set();
    for (const [id, d] of this.doors) { const k = d.cell.join(","), shut = cells.has(k); if (shut) doorCells.add(k); d.set(shut || s.locked.includes(id), s.locked.includes(id)); }
    for (const [k, g] of this.blocked) if (!cells.has(k)) { drop(g); this.blocked.delete(k); }
    for (const [k, c] of cells) if (!doorCells.has(k) && !this.blocked.has(k)) { const g = cart(M); g.position.set(c[0] + 0.5, 0, c[1] + 0.5); g.rotation.y = Math.PI / 2 + (c[1] % 2 ? 0.12 : -0.1); this.scene.add(g); this.blocked.set(k, g); }
    for (const [n, c] of Object.entries(s.people)) { let p = this.people.get(n); if (!p) { p = person(0x7a4a3a, M); const l = label(n, "who"); l.position.y = 2.05; p.add(l); this.scene.add(p); this.people.set(n, p); } p.position.set(c[0] + 0.5, 0, c[1] + 0.5); }
    for (const [n, p] of this.people) if (!(n in s.people)) { drop(p); this.people.delete(n); }
    this.ideas.update(s, prev); this.layers.update(s); this.hush(); this.shadowDirty = 3;
  }

  // ------------------------------------------------------------------ camera
  setMode(m, byUser) { if (this.mode === m) return; this.mode = m; if (byUser && this.opts.onMode) this.opts.onMode(m); }
  shot() {                                                  // what the camera should frame now, and from where
    const s = this.state, st = this.stat, W = st.width, H = st.height, P = (x, z, y = 0) => new THREE.Vector3(x, y, z);
    if (this.layersOn) return { pts: [P(0, 0), P(W, 0), P(0, H), P(W, H), P(0, 0, 18), P(W, 0, 18), P(0, H, 18), P(W, H, 18), ...[0, 9.5, 18].map((y) => P(-11.5, H, y))], az: -0.5, pol: 1.08, k: 0.97, rate: 1.6 };
    const all = { pts: [P(0, 0), P(W, 0), P(0, H + 1.6), P(W, H + 1.6), P(0, 0, 1.4), P(W, 0, 1.4)], az: -0.27, pol: 0.62, k: 0.97, rate: 1.5 };
    if (this.mode === "all" || !s || !s.tick && s.phase !== "ask" || s.phase === "idle") return all;
    const me = this.motion.pos, around = (p, r, h = 1.6) => [P(p.x - r, p.z - r), P(p.x + r, p.z - r), P(p.x - r, p.z + r), P(p.x + r, p.z + r), P(p.x, p.z, h)];
    if (this.ideas.stop && this.ideas.stopAt) { const [x, z, r] = this.ideas.stopAt; return { pts: [...around(P(x, z), Math.max(3.4, r + 1), 3), ...(s.metrics.path_len && r > 2 ? [me.clone()] : [])], az: -0.36, pol: 0.9, k: 0.9, rate: 1.7 }; }
    if (s.question && (s.question.at || []).some(Boolean)) return { pts: [...s.question.at.filter(Boolean).flatMap((a) => around(P(a[0], a[1]), 1.6, 3.6)), ...around(me, 1)], az: -0.3, pol: 0.78, k: 0.86, rate: 1.6 };
    if (this.spot) { const c = this.spot.clone().add(me).multiplyScalar(0.5); return { pts: around(c, 2.7, 2.9), az: this.closeAz(), pol: 0.98, k: 0.95, rate: 1.9 }; }
    if (s.phase === "done") return { pts: around(me, 5, 2.4), az: -0.36, pol: 0.86, k: 0.95, rate: 1.2 };
    if (this.telling && s.focus && s.phase === "execute") {   // the words of the command are pointing at the object and the destination
      const at = [...s.belief.filter((b) => s.focus.ids.includes(b.id)).map((b) => [b.x, b.y]), ...(s.focus.dest ? [s.focus.dest] : [])];
      if (at.length) return { pts: [...around(me, 1.6, 2), ...at.flatMap((a) => around(P(a[0], a[1]), 1.5, 3))], az: -0.3, pol: 0.8, k: 0.9, rate: 1.8 };
    }
    const path = s.path, far = path.filter((_, i) => i < 13).map(([x, y]) => P(x + 0.5, y + 0.5));
    const go = this.running && this.running.at; if (go && Math.hypot(go[0] - me.x, go[1] - me.z) < 13) far.push(P(go[0], go[1], 2.8));
    if (this.ideas.busy()) for (const [x, y] of path) far.push(P(x + 0.5, y + 0.5));
    return { pts: [...around(me, 3.6, 2.2), ...far], az: -0.36, pol: 0.86, k: 0.9, rate: 1.5 };
  }
  closeAz() { const d = this.spot.x - this.motion.pos.x; return d > 0.4 ? -0.75 : d < -0.4 ? 0.55 : -0.62; }
  steer(dt, snap) {
    const v = this.shot(), rig = this.rig, cam = this.camera, up = new THREE.Vector3(0, 1, 0);
    if (!CALM) rig.drift = Math.sin(this.t * 0.11) * 0.07; const az = v.az + (rig.drift || 0);
    const dir = new THREE.Vector3(Math.sin(v.pol) * Math.sin(az), Math.cos(v.pol), Math.sin(v.pol) * Math.cos(az));
    const right = new THREE.Vector3().crossVectors(up, dir).normalize(), top = new THREE.Vector3().crossVectors(dir, right);
    const c = this.host, inset = this.opts.insetTop ? Math.min(0.45, (2 * this.opts.insetTop) / c.clientHeight) : 0;   // room for the caption
    const low = this.opts.eye && !this.opts.eye.hidden ? Math.min(0.3, 200 / c.clientHeight) : 0;       // and for the camera inset
    const tv = Math.tan((cam.fov * Math.PI) / 360), th = tv * cam.aspect, hiV = v.k - inset, loV = v.k - low, t = new THREE.Vector3(); for (const p of v.pts) t.add(p); t.divideScalar(v.pts.length); let d = 30;
    for (let i = 0; i < 8; i++) {
      d = 0; for (const p of v.pts) { const q = p.clone().sub(t), z = q.dot(dir); const y = q.dot(top); d = Math.max(d, Math.abs(q.dot(right)) / (th * v.k) + z, (y > 0 ? y / (tv * Math.max(0.3, hiV)) : -y / (tv * loV)) + z); }
      let l = 9, r = -9, b = 9, a = -9; for (const p of v.pts) { const q = p.clone().sub(t), z = d - q.dot(dir); const x = q.dot(right) / z / th, y = q.dot(top) / z / tv; l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); a = Math.max(a, y); }
      t.addScaledVector(right, ((l + r) / 2) * th * d * 0.9).addScaledVector(top, ((a + b + inset - low) / 2) * tv * d * 0.9);
    }
    d = Math.max(d, 9);
    const k = snap || !rig.init ? 1 : 1 - Math.exp(-dt * v.rate); rig.init = true;
    rig.target.lerp(t, k); rig.dist += (d - rig.dist) * k; rig.az += (az - rig.az) * k; rig.pol += (v.pol - rig.pol) * k;
    cam.position.set(Math.sin(rig.pol) * Math.sin(rig.az), Math.cos(rig.pol), Math.sin(rig.pol) * Math.cos(rig.az)).multiplyScalar(rig.dist).add(rig.target);
    this.controls.target.copy(rig.target); cam.lookAt(rig.target); cam.updateMatrixWorld();
  }
  keepRig() {                                              // after a drag, automatic mode starts from where the user left the camera
    const o = this.camera.position.clone().sub(this.controls.target), r = this.rig; r.target.copy(this.controls.target); r.dist = o.length(); r.pol = Math.acos(o.y / r.dist); r.az = Math.atan2(o.x, o.z);
  }

  // ------------------------------------------------------------------ animation
  eyePosition() { return this.robot.head.localToWorld(new THREE.Vector3(0.13, 0.05, 0)); }
  animate(dt) {
    const m = this.motion, R = this.robot, dist = m.pos.distanceTo(m.target), ease = (k) => 1 - Math.exp(-dt * k); this.t += dt;
    if (dist > 1e-3) { const v = Math.max(1, dist) / Math.max(0.05, this.opts.tickMs / 1000); m.pos.lerp(m.target, Math.min(1, (v * dt) / dist)); this.shadowDirty = 2; }
    let dy = m.yawTarget - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); if (Math.abs(dy) > 1e-3) { m.yaw += dy * ease(9); this.shadowDirty = 2; }
    R.g.position.copy(m.pos); R.g.position.y = this.climb(m.pos.x, m.pos.z); R.g.rotation.set(0, m.yaw, 0, "YXZ"); R.g.rotation.x = R.g.position.y ? -0.2 : 0; R.lidarSpin.rotation.y += dt * 9;
    // head: look at the object being checked, otherwise ahead and a little down; sweep while searching
    const run = this.running; let hy = 0, hp = -0.1; const at = this.spot;
    if (at) { const p = R.g.worldToLocal(at.clone()); hy = Math.atan2(-p.z, p.x + 0.08); hp = Math.atan2(p.y + 0.1 - 1.27, Math.hypot(p.x + 0.08, p.z)); }
    else if (this.state && this.state.path.length > 1 && !(run && run.action === "search")) {   // look where the route goes next
      const c = this.state.path[Math.min(3, this.state.path.length - 1)], p = R.g.worldToLocal(new THREE.Vector3(c[0] + 0.5, 0, c[1] + 0.5)); hy = THREE.MathUtils.clamp(Math.atan2(-p.z, p.x), -1.3, 1.3);
    } else if (run && run.action === "search") hy = Math.sin(this.t * 1.7) * 0.8;
    R.head.rotation.order = "YZX"; R.head.rotation.y += (THREE.MathUtils.clamp(hy, -1.9, 1.9) - R.head.rotation.y) * ease(7); R.head.rotation.z += (THREE.MathUtils.clamp(hp, -0.9, 0.4) - R.head.rotation.z) * ease(7);
    const flying = [...this.objects.values()].some((g) => g.userData.fly), reach = this.working || flying ? 1 : 0; this.armK += (reach - this.armK) * ease(7);
    if (this.spot) this.armY = this.spot.y + 0.02;
    R.fork.position.x = 0.02 + this.armK * 0.24; R.arm.position.y = THREE.MathUtils.lerp(0.72, THREE.MathUtils.clamp(this.armY ?? 0.72, 0.45, 1.05), this.armK); if (this.armK > 0.01 && this.armK < 0.99) this.shadowDirty = 2;
    R.g.updateMatrixWorld(true);
    for (const g of this.objects.values()) {
      const f = g.userData.fly; if (!f) continue; f.t = Math.min(1, f.t + dt / 0.6); this.shadowDirty = 2;
      const k = f.t * f.t * (3 - 2 * f.t), to = f.goal || R.slot.getWorldPosition(new THREE.Vector3()), q = f.goal ? new THREE.Quaternion() : R.slot.getWorldQuaternion(new THREE.Quaternion());
      g.position.lerpVectors(f.from, to, k); g.position.y += Math.sin(Math.PI * k) * 0.34; g.quaternion.slerpQuaternions(f.rot, q, k);
      if (f.t >= 1) { g.userData.fly = null; if (!f.goal) { R.slot.add(g); g.position.set(0, 0, 0); g.quaternion.identity(); } }
    }
    for (const d of this.doors.values()) if (d.tick(dt)) this.shadowDirty = 2;
    this.ideas.tick(dt); this.layers.tick(dt);
  }

  // ------------------------------------------------------------------ drawing
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.labels.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.fx) this.effects();
  }
  effects() {
    const v = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(v.x, v.y, { type: THREE.HalfFloatType, samples: 4 });
      const ao = this.ao = new GTAOPass(this.scene || new THREE.Scene(), this.camera, v.x, v.y); ao.output = GTAOPass.OUTPUT.Off;
      ao.updateGtaoMaterial({ radius: 0.7, distanceExponent: 1.4, thickness: 1.4, scale: 1.15, samples: 12 }); ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      this.finish = new OutputPass(); this.finish.renderToScreen = true;
    }
    this.rt.setSize(v.x, v.y); this.ao.setSize(v.x, v.y); this.finish.setSize(v.x, v.y);
  }
  draw() {
    const r = this.renderer, cam = this.camera;
    if (this.shadowDirty > 0) { r.shadowMap.needsUpdate = true; this.shadowDirty--; }
    if (this.fx) {
      if (!this.rt) this.effects();
      r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, cam);                       // the office
      this.ao.scene = this.scene; this.ao.camera = cam; this.ao.render(r, this.rt, this.rt);  // ambient occlusion, then multiplied on to it
      this.ao.blendMaterial.uniforms.intensity.value = 0.95; this.ao.blendMaterial.uniforms.tDiffuse.value = this.ao.pdRenderTarget.texture; this.ao.renderPass(r, this.ao.blendMaterial, this.rt);
      r.setRenderTarget(this.rt); r.render(this.ideas.stage, cam);                             // the ink drawing, against the depth of the office
      this.finish.render(r, null, this.rt); r.setRenderTarget(null);
    } else { r.setRenderTarget(null); r.clear(); r.render(this.scene, cam); r.render(this.ideas.stage, cam); }
    this.inset();
    this.labels.render(this.scene, cam); this.labels.render(this.ideas.stage, cam);
  }
  inset() {                                                 // what the robot's camera points at, with its detections
    const el = this.opts.eye, s = this.state; if (!el) return;
    const on = !!s && ["execute", "wait"].includes(s.phase) && !this.layersOn; el.hidden = !on;
    if (!on) { if (this.clip) this.labels.domElement.style.clipPath = this.clip = ""; return; }
    const view = el.querySelector(".eye-view"), a = view.getBoundingClientRect(), b = this.host.getBoundingClientRect(), r = this.renderer, e = this.eye, R = this.robot;
    const x = a.left - b.left, y = b.bottom - a.bottom, w = a.width, h = a.height; if (w < 10) return;
    const f = el.getBoundingClientRect(), X = [f.left - b.left, f.right - b.left], Y = [f.top - b.top, f.bottom - b.top];     // labels stay out of the inset
    const clip = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${X[0]}px ${Y[0]}px, ${X[1]}px ${Y[0]}px, ${X[1]}px ${Y[1]}px, ${X[0]}px ${Y[1]}px, ${X[0]}px ${Y[0]}px)`;
    if (clip !== this.clip) this.labels.domElement.style.clipPath = this.clip = clip;
    e.aspect = w / h; e.updateProjectionMatrix(); e.position.copy(this.eyePosition()); const ahead = R.head.localToWorld(new THREE.Vector3(3, 0.05, 0)); e.lookAt(ahead); e.updateMatrixWorld();
    const zoom = this.ideas.looking && s.metrics.close_ups && s.belief.length ? 38 : 58; e.fov += (zoom - e.fov) * 0.12;
    R.g.visible = false; this.upper.visible = true; const bg = this.scene.background; this.scene.background = new THREE.Color(0xd9d5cc);
    r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true); r.clear(); r.render(this.scene, e); r.setScissorTest(false); r.setViewport(0, 0, b.width, b.height);
    this.scene.background = bg; R.g.visible = true; this.upper.visible = false;
    const box = view.firstElementChild || view.appendChild(document.createElement("div")), v = new THREE.Vector3(), kids = [];
    for (const d of this.ideas.dets || []) {
      const [bw, bh, bd] = sizeOf(d.o.category), y0 = this.surfaceTop(d.o.x, d.o.y); let l = 9, t = 9, q = -9, u = -9, ok = true;
      for (const i of [-1, 1]) for (const j of [0, 1]) for (const k of [-1, 1]) { v.set(d.o.x + (i * bw) / 2, y0 + j * bh, d.o.y + (k * bd) / 2).project(e); if (v.z > 1) ok = false; l = Math.min(l, v.x); q = Math.max(q, v.x); t = Math.min(t, -v.y); u = Math.max(u, -v.y); }
      if (!ok || q < -1 || l > 1 || u < -1 || t > 1) continue;
      const n = document.createElement("div"); n.className = "eye-box" + (d.color === d.o.color ? "" : " warn"); Object.assign(n.style, { left: `${(l + 1) * 50}%`, top: `${(t + 1) * 50}%`, width: `${(q - l) * 50}%`, height: `${(u - t) * 50}%` });
      const c = document.createElement("span"); c.textContent = `${TR_COLOR[d.color] || d.color} ${TR_CAT[d.o.category] || ""} %${Math.round(d.conf * 100)}`; n.append(c); kids.push(n);
    }
    box.replaceChildren(...kids);
  }
  // screen position of a point in the office, for the lines from the words of the command (app.js)
  project(x, z, y) { const v = new THREE.Vector3(x, y ?? this.surfaceTop(x, z) + 0.25, z).project(this.camera); return [((v.x + 1) / 2) * this.host.clientWidth, ((1 - v.y) / 2) * this.host.clientHeight]; }
  frame(dt) {
    if (!this.scene || this.host.hidden || !this.host.clientWidth || document.hidden) return;
    this.animate(dt);
    if (this.mode !== "free") this.steer(dt); else { this.controls.update(); this.keepRig(); }
    this.draw(); if (this.opts.onFrame) this.opts.onFrame(this);
    // keep it smooth on slow laptops: first drop ambient occlusion, then resolution
    if (FULL || this.manual) return;
    this.slow = dt > 0.045 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow > 80) {
      this.slow = 0;
      if (this.fx) { this.fx = false; console.info("3B: ortam gölgesi kapatıldı (yavaş ekran kartı)"); }
      else if (this.renderer.getPixelRatio() > 1) { this.renderer.setPixelRatio(1); this.resize(); console.info("3B: çözünürlük düşürüldü"); }
    }
  }
  show(st, state, o = {}) {
    Object.assign(this.opts, o); if (o.mode && o.mode !== this.mode) this.setMode(o.mode);
    if (o.layers !== undefined && o.layers !== this.layersOn) { this.layersOn = o.layers; this.ideas.stationKey = "-"; this.layers.key = ""; this.redo = true; if (this.mode === "free") this.setMode("auto", true); }
    if (this.stat !== st) { const same = this.scene && this.stat && JSON.stringify(st) === JSON.stringify(this.stat); if (same) { this.stat = st; this.ideas.build(st); this.layers.build(st, this.ideas.stage); this.state = null; } else this.build(st); this.resize(); }
    if (this.state !== state || this.redo) { this.redo = false; this.update(state); }
  }
}

const views = new Map();
const get = (el, o) => { if (!views.has(el)) views.set(el, new OfficeView(el, o)); return views.get(el); };
window.View3D = {
  light: LIGHT,
  show(el, st, state, o) { get(el).show(st, state, o); return get(el); },
  compare(el, st, state, o) { get(el, { compare: true }).show(st, state, o); return get(el); },
  view: (el) => views.get(el),
  busy: (el) => { const v = views.get(el); return !!v && !v.host.hidden && v.ideas.busy(); },
  // for screenshots and the recorded demo: stop the clock and advance it by hand
  manual(on) { for (const v of views.values()) v.manual = on; },
  advance(dt) { for (const v of views.values()) v.frame(dt); },
  stats() { const v = [...views.values()][0]; let meshes = 0, tris = 0; v.scene.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * (o.count || 1); } }); v.renderer.info.autoReset = false; v.renderer.info.reset(); v.draw(); const calls = v.renderer.info.render.calls; v.renderer.info.autoReset = true; return { meshes, triangles: Math.round(tris), calls, ao: v.fx }; },
};
window.dispatchEvent(new Event("view3d-ready"));

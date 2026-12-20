// 3D view of the simulated office, drawn with three.js r170 (vendored under /vendor/three, MIT licence).
// It only draws what /api returns; every decision is made on the server.
//   * office models in office3d.js: textured floors per room, walls cut at 1.3 m, doors, windows, furniture, robot
//   * soft shadows, image-based light (RoomEnvironment addon) and ambient occlusion (GTAOPass addon)
//   * the robot glides between grid cells instead of jumping, and turns smoothly
//   * the camera can follow the robot (OrbitControls addon; drag to orbit, wheel to zoom)
//   * labels are HTML (CSS2DRenderer addon): rooms, the robot's state, what the camera sees, where the map is wrong
import * as THREE from "three";
import { OrbitControls } from "/vendor/three/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "/vendor/three/CSS2DRenderer.js";
import { RoomEnvironment } from "/vendor/three/RoomEnvironment.js";
import { EffectComposer } from "/vendor/three/postprocessing/EffectComposer.js";
import { RenderPass } from "/vendor/three/postprocessing/RenderPass.js";
import { GTAOPass } from "/vendor/three/postprocessing/GTAOPass.js";
import { OutputPass } from "/vendor/three/postprocessing/OutputPass.js";
import { mergeGeometries } from "/vendor/three/utils/BufferGeometryUtils.js";
import { makeMaterials, buildShell, door, stairs, furniture as surfaceModel, dressRooms, robotModel as serviceRobot,
  person as figure, cart, WALL_H } from "./office3d.js";

const OBJ = { red: 0xef4444, orange: 0xf97316, blue: 0x3b82f6, green: 0x16a34a, black: 0x27272a, gray: 0x9ca3af, white: 0xf8fafc };
// print palette: paper floors in two tones, ink walls, red only where it is dangerous
const ROOM = { meeting_room: 0xf4f4f0, office: 0xefeee9, kitchen: 0xf4f4f0, storage: 0xefeee9, corridor: 0xe2dfd8,
  lobby: 0xf4f4f0, server_room: 0xd9d5cd };
const INK = 0x151515, RED = 0xe61919;
const TR_COLOR = { red: "kırmızı", orange: "turuncu", blue: "mavi", green: "yeşil", black: "siyah", gray: "gri", white: "beyaz" };
const STATE_TR = { deliberate: "düşünüyor", ask: "soru soruyor", wait: "bekliyor" };

let M = null, composer = null, aoPass = null, slowFrames = 0;
// ?hafif in the address turns off ambient occlusion for weak graphics cards
let aoOn = !new URLSearchParams(location.search).has("hafif");
let renderer, labels, scene, camera, controls, host, clock, stat = null, built = false, opts = { follow: true, belief: true, tickMs: 180 };
const dyn = { objects: new Map(), people: new Map(), blocked: [], doors: new Map(), ghosts: [], dets: [], path: null };
let robot = null, robotLabel = null, holdSlot = null;
const motion = { pos: new THREE.Vector3(), target: new THREE.Vector3(), yaw: 0, yawTarget: 0, init: false };
let lastFollow = false;

function label(text, cls) {
  const d = document.createElement("div"); d.className = "lbl " + (cls || ""); d.textContent = text;
  return new CSS2DObject(d);
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...o });
function shadowed(m) { m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); return m; }

// ----------------------------------------------------------------- models
function objectModel(o) {
  const g = new THREE.Group(), c = OBJ[o.color] ?? 0xcccccc;
  const add = (geo, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); g.add(k); return k; };
  switch (o.category) {
    case "file": {
      add(new THREE.BoxGeometry(0.42, 0.05, 0.56), mat(c), 0, 0.025);
      add(new THREE.BoxGeometry(0.38, 0.012, 0.5), mat(0xffffff), 0, 0.056);
      break;
    }
    case "laptop": {
      add(new THREE.BoxGeometry(0.62, 0.035, 0.44), mat(c, { metalness: 0.4 }), 0, 0.018);
      const lid = add(new THREE.BoxGeometry(0.62, 0.42, 0.025), mat(c, { metalness: 0.4 }), 0, 0.23, -0.21);
      lid.rotation.x = -0.28;
      const scr = add(new THREE.PlaneGeometry(0.54, 0.34), new THREE.MeshBasicMaterial({ color: 0x5b8cd8 }), 0, 0.235, -0.192);
      scr.rotation.x = -0.28;
      break;
    }
    case "mug": {
      add(new THREE.CylinderGeometry(0.13, 0.12, 0.25, 28), mat(c), 0, 0.125);
      const h = add(new THREE.TorusGeometry(0.075, 0.022, 10, 20, Math.PI), mat(c), 0.13, 0.13, 0); h.rotation.z = -Math.PI / 2;
      break;
    }
    case "bottle": {
      add(new THREE.CylinderGeometry(0.09, 0.1, 0.42, 22), mat(c, { roughness: 0.2, transparent: true, opacity: 0.85 }), 0, 0.21);
      add(new THREE.CylinderGeometry(0.04, 0.08, 0.1, 18), mat(c, { roughness: 0.2 }), 0, 0.47);
      add(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 18), mat(0x1f2937), 0, 0.545);
      break;
    }
    case "knife": {
      add(new THREE.BoxGeometry(0.42, 0.012, 0.07), mat(0xd4d8de, { metalness: 0.9, roughness: 0.25 }), -0.1, 0.02);
      add(new THREE.BoxGeometry(0.2, 0.04, 0.06), mat(0x374151), 0.21, 0.02);
      break;
    }
    case "coffee": {
      add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 28), mat(0xf1f5f9), 0, 0.01);
      add(new THREE.CylinderGeometry(0.14, 0.11, 0.18, 28), mat(c), 0, 0.11);
      add(new THREE.CylinderGeometry(0.125, 0.125, 0.01, 28), mat(0x6b3f1d), 0, 0.195);
      break;
    }
    case "plant": {
      add(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 20), mat(0xb7683e), 0, 0.12);
      for (const [x, y, z, r] of [[0, 0.42, 0, 0.2], [0.12, 0.34, 0.05, 0.14], [-0.1, 0.36, -0.06, 0.15]]) add(new THREE.SphereGeometry(r, 18, 14), mat(c), x, y, z);
      break;
    }
    case "box": {
      add(new THREE.BoxGeometry(0.72, 0.32, 0.4), mat(c, { metalness: 0.3 }), 0, 0.16);
      const h = add(new THREE.TorusGeometry(0.14, 0.025, 8, 20, Math.PI), mat(0x1f2937), 0, 0.32, 0);
      break;
    }
    default: add(new THREE.SphereGeometry(0.18, 18, 14), mat(c), 0, 0.18);
  }
  if (o.hazard) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 36), new THREE.MeshBasicMaterial({ color: RED, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.005; g.add(ring);
  }
  return shadowed(g);
}

function person(color, text) {
  const g = figure(color, M);
  const l = label(text); l.position.y = 2.0; g.add(l);
  return g;
}

// ------------------------------------------------------------------ build
function surfaceTop(x, y) {
  for (const s of stat.surfaces) {
    const [x0, y0, x1, y1] = s.rect;
    if (x >= x0 && x <= x1 + 1 && y >= y0 && y <= y1 + 1) return Math.min(1.8, s.height);
  }
  return 0;
}
function clearScene() {
  if (!scene) return;
  scene.traverse((o) => { if (o.isCSS2DObject && o.element.parentNode) o.element.remove(); });
  for (const k of ["objects", "people", "doors"]) dyn[k].clear();
  dyn.blocked = []; dyn.ghosts = []; dyn.dets = []; dyn.path = null; motion.init = false;
}
function build(st) {
  clearScene();
  stat = st;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeae8e3);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;
  if (!M) M = makeMaterials(renderer);
  const W = st.width, H = st.height;
  scene.add(new THREE.HemisphereLight(0xfffcf5, 0xcfc9bd, 0.35));
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.9);
  sun.position.set(W * 0.5 - 12, 26, H * 0.5 + 10); sun.target.position.set(W / 2, 0, H / 2);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -W * 0.62, right: W * 0.62, top: H * 0.75, bottom: -H * 0.75, near: 1, far: 90 });
  scene.add(sun, sun.target);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 40, H + 40), new THREE.MeshStandardMaterial({ color: 0xcdc8bf, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(W / 2, -0.02, H / 2); ground.receiveShadow = true; scene.add(ground);
  const base = new THREE.Mesh(new THREE.PlaneGeometry(W - 2, H - 2), M.floor("vinyl", W - 2, H - 2));
  base.rotation.x = -Math.PI / 2; base.position.set(W / 2, 0, H / 2); base.receiveShadow = true; scene.add(base);
  for (const r of st.rooms) {
    const [x0, y0, x1, y1] = r.rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w + 1, h + 1), M.floor(M.roomFloor(r.id), w + 1, h + 1));   // runs under the thin walls
    p.rotation.x = -Math.PI / 2; p.position.set(x0 + w / 2, 0.003 + (r.id === "corridor" ? 0 : 0.001), y0 + h / 2); p.receiveShadow = true; scene.add(p);
    const l = label(r.name, "room" + (r.restricted ? " restricted" : ""));
    l.center.set(0, 0.5); l.position.set(x0 + 0.35, 0.05, y0 + 0.75); scene.add(l);
    if (r.restricted) {
      const t = label("[ yetkisiz ]", "room restricted tag");
      t.center.set(0, 0.5); t.position.set(x0 + 0.35, 0.05, y0 + 1.9); scene.add(t);
    }
  }
  buildShell(scene, st, M);
  for (const z of st.zones) {
    scene.add(stairs(z, M));
    const l = label("Merdiven · girilmez", "zone"); l.center.set(1, 0.5); l.position.set(z.rect[2] + 1, 1.6, z.rect[3] + 1.4); scene.add(l);
  }
  for (const s of st.surfaces) scene.add(surfaceModel(s, M));
  dressRooms(scene, st, M);
  mergeStatic(scene);
  for (const d of st.doors) { const m = door(d, st, M); scene.add(m.g); dyn.doors.set(d.id, m); }
  // charging dock against the wall next to its cell
  const dk = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.03, 0.7), new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.6 })); plate.position.y = 0.015; dk.add(plate);
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.45, 0.12), new THREE.MeshStandardMaterial({ color: 0xf1f0ec, roughness: 0.4 })); post.position.set(0, 0.225, -0.33); dk.add(post);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.01), new THREE.MeshBasicMaterial({ color: 0x5be37d })); led.position.set(0, 0.36, -0.265); dk.add(led);
  dk.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  dk.position.set(st.dock[0] + 0.5, 0, st.dock[1] + 0.5); scene.add(dk);
  const user = person(0x6d7b8a, "kullanıcı"); user.position.set(st.user[0] + 0.5, 0, st.user[1] + 0.5); user.rotation.y = Math.PI / 2; scene.add(user);
  const r = serviceRobot(M); robot = r.g; holdSlot = r.slot; scene.add(robot);
  robotLabel = label("", "robot"); robotLabel.position.y = 1.62; robot.add(robotLabel);
  if (aoPass) { aoPass.scene = scene; aoPass.camera = camera; }
  if (composer) composer.passes[0].scene = scene;
  built = true;
}

// The office is built from about a thousand small parts. Everything that never moves is merged into one mesh per
// material, so the GPU draws a few dozen meshes instead (much smoother on laptop graphics).
function mergeStatic(root) {
  root.updateMatrixWorld(true);
  const groups = new Map(), drop = [];
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.keep) return;
    const m = o.material;
    const key = [m.type, m.color && m.color.getHex(), m.roughness, m.metalness, m.map && m.map.uuid, m.transparent, m.opacity,
      m.emissive && m.emissive.getHex(), m.emissiveIntensity, m.side, o.receiveShadow].join("|");
    if (!groups.has(key)) groups.set(key, { mat: m, geos: [], cast: false, recv: o.receiveShadow });
    const g = groups.get(key);
    const geo = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(geo.attributes)) if (!["position", "normal", "uv"].includes(name)) geo.deleteAttribute(name);
    g.geos.push(geo); g.cast = g.cast || o.castShadow; drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  for (const g of groups.values()) {
    const indexed = g.geos.filter((x) => x.index), plain = g.geos.filter((x) => !x.index);
    for (const list of [indexed, plain]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, g.mat); mesh.castShadow = g.cast; mesh.receiveShadow = g.recv;
      root.add(mesh);
    }
    for (const x of g.geos) x.dispose();
  }
}

// ----------------------------------------------------------------- update
function update(state) {
  if (!built) return;
  const truth = new Map(state.objects.map((o) => [o.id, o]));
  const atUser = state.objects.filter((x) => x.at_user).map((x) => x.id);
  for (const o of state.objects) {
    let m = dyn.objects.get(o.id);
    const key = `${o.category}:${o.color}`;
    if (!m || m.userData.key !== key) {
      if (m) m.removeFromParent();
      m = objectModel(o); m.userData.key = key; dyn.objects.set(o.id, m);
    }
    if (o.held) {
      if (m.parent !== holdSlot) { holdSlot.add(m); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); }
    } else {
      if (m.parent !== scene) scene.add(m);
      if (o.at_user) { const i = atUser.indexOf(o.id); m.position.set(stat.user[0] + 1.3 + i * 0.75, 0, stat.user[1] + 0.5); }
      else m.position.set(o.x, surfaceTop(o.x, o.y), o.y);
    }
  }
  for (const [id, m] of dyn.objects) if (!truth.has(id)) { m.removeFromParent(); dyn.objects.delete(id); }

  // where the robot believes objects are, when that differs from the truth
  for (const g of dyn.ghosts) { g.traverse((c) => c.isCSS2DObject && c.element.remove()); g.removeFromParent(); }
  dyn.ghosts = [];
  if (opts.belief) for (const b of state.belief) {
    const t = truth.get(b.id);
    if (t && Math.abs(t.x - b.x) < 0.01 && Math.abs(t.y - b.y) < 0.01 && t.color === b.color) continue;
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.4, 0.62),
      new THREE.MeshBasicMaterial({ color: OBJ[b.color] ?? INK, wireframe: true }));
    box.userData.noAO = true;
    box.position.y = 0.2; g.add(box);
    const l = label(`haritada: ${TR_COLOR[b.color] || b.color}`, "ghost"); l.position.y = 0.75; g.add(l);
    g.position.set(b.x, surfaceTop(b.x, b.y), b.y); scene.add(g); dyn.ghosts.push(g);
  }
  // what the camera sees right now
  for (const d of dyn.dets) { d.element.remove(); d.removeFromParent(); }
  dyn.dets = [];
  for (const d of state.detections) {
    const o = truth.get(d.id); if (!o || o.held || o.at_user) continue;
    const l = label(`${TR_COLOR[d.color] || d.color} · ${Math.round(d.conf * 100)}%`, "det" + (d.color === o.color ? "" : " warn"));
    l.position.set(o.x, surfaceTop(o.x, o.y) + 0.75, o.y); scene.add(l); dyn.dets.push(l);
  }

  // robot: glide to the new cell
  const [rx, ry] = state.robot.cell, [hx, hy] = state.robot.heading;
  motion.target.set(rx + 0.5, 0, ry + 0.5);
  motion.yawTarget = Math.atan2(-hy, hx);
  if (!motion.init) { motion.pos.copy(motion.target); motion.yaw = motion.yawTarget; motion.init = true; }
  const busy = STATE_TR[state.phase];
  const running = state.steps.find((s) => s.status === "running");
  const txt = busy || (state.phase === "execute" && running ? running.text.split(":")[0].split("→")[0].trim().toLowerCase() : "");
  robotLabel.element.textContent = txt ? "Robot · " + txt : "Robot";
  robotLabel.element.className = "lbl robot" + (state.phase === "ask" ? " ask" : "");

  for (const [id, m] of dyn.doors) { const shut = state.locked.includes(id); m.shut.visible = shut; m.open.visible = !shut; }
  for (const b of dyn.blocked) b.removeFromParent();
  dyn.blocked = state.blocked.map(([x, y]) => {
    const m = cart(M); m.position.set(x + 0.5, 0, y + 0.5); m.rotation.y = Math.PI / 2; scene.add(m); return m;
  });
  const names = new Set(Object.keys(state.people));
  for (const [n, c] of Object.entries(state.people)) {
    let p = dyn.people.get(n);
    if (!p) { p = person(RED, n); scene.add(p); dyn.people.set(n, p); }
    p.position.set(c[0] + 0.5, 0, c[1] + 0.5);
  }
  for (const [n, p] of dyn.people) if (!names.has(n)) { p.traverse((c) => c.isCSS2DObject && c.element.remove()); p.removeFromParent(); dyn.people.delete(n); }

  if (dyn.path) { dyn.path.removeFromParent(); dyn.path.geometry.dispose(); dyn.path = null; }
  if (state.path.length) {
    const pts = [[rx, ry], ...state.path].map(([x, y]) => new THREE.Vector3(x + 0.5, 0.05, y + 0.5));
    const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.1);
    dyn.path = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 4), 0.045, 6, false),
      new THREE.MeshBasicMaterial({ color: INK }));
    scene.add(dyn.path);
  }
}

// ------------------------------------------------------------------- loop
function resize() {
  if (!renderer || !host) return;
  const w = host.clientWidth || 800, h = host.clientHeight || 450;
  renderer.setSize(w, h, false); labels.setSize(w, h);
  if (composer) composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
const tmp = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  if (!scene || !host || host.hidden) return;
  const dt = Math.min(0.1, clock.getDelta());
  if (robot && motion.init) {
    const dist = motion.pos.distanceTo(motion.target);
    const speed = Math.max(1, dist) / Math.max(0.05, opts.tickMs / 1000);      // one cell per tick, catch up if behind
    if (dist > 1e-3) motion.pos.lerp(motion.target, Math.min(1, (speed * dt) / dist));
    let dy = motion.yawTarget - motion.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    motion.yaw += dy * Math.min(1, dt * 10);
    robot.position.copy(motion.pos); robot.rotation.y = motion.yaw;
    if (opts.follow) {
      if (!lastFollow) {                                    // move in closer when following starts
        camera.position.set(motion.pos.x - 1, 15, motion.pos.z + 13); controls.target.copy(motion.pos);
      }
      tmp.copy(motion.pos).sub(controls.target).multiplyScalar(Math.min(1, dt * 3));
      controls.target.add(tmp); camera.position.add(tmp);
    }
    lastFollow = opts.follow;
  }
  controls.update();
  if (composer && aoOn) composer.render(dt); else renderer.render(scene, camera);
  labels.render(scene, camera);
  // keep it smooth on slow laptops: drop ambient occlusion if frames keep taking longer than ~45 ms
  if (aoOn && dt > 0.045) { if (++slowFrames > 90) { aoOn = false; console.info("3B: ortam gölgesi kapatıldı (yavaş ekran kartı)"); } }
  else slowFrames = Math.max(0, slowFrames - 1);
}

function overview() {
  // fit the whole floor into the frame, whatever its shape
  const W = stat.width, H = stat.height, vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  const d = Math.max((W / 2 + 0.5) / Math.tan(hf / 2), (H / 2 + 2.5) / Math.tan(vf / 2)) * 1.02;
  const dir = new THREE.Vector3(0, 0.8, 0.6).normalize();
  controls.target.set(W / 2, 0, H / 2 + 0.5);
  camera.position.copy(controls.target).addScaledVector(dir, d);
}

window.View3D = {
  stats() { let meshes = 0, mats = new Set(); scene && scene.traverse((o) => { if (o.isMesh) { meshes++; mats.add(o.material.uuid); } }); return { meshes, materials: mats.size, ao: aoOn }; },
  show(container, st, state, o = {}) {
    host = container;
    const followWas = opts.follow;
    opts = { ...opts, ...o };
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.append(renderer.domElement);
      labels = new CSS2DRenderer();
      Object.assign(labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
      container.append(labels.domElement);
      camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 300);
      controls = new OrbitControls(camera, renderer.domElement);
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(new THREE.Scene(), camera));
      aoPass = new GTAOPass(new THREE.Scene(), camera, 800, 450);
      aoPass.output = GTAOPass.OUTPUT.Default; aoPass.blendIntensity = 0.85;
      aoPass.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12 });
      aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      composer.addPass(aoPass);
      composer.addPass(new OutputPass());
      controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.46; controls.minDistance = 4; controls.maxDistance = 70;
      clock = new THREE.Clock();
      new ResizeObserver(resize).observe(container);
      frame();
    }
    if (!built || stat !== st) {
      built = false; build(st); resize(); overview(); lastFollow = false;
    }
    if (followWas && !opts.follow) { resize(); overview(); }
    if (!opts.follow) lastFollow = false;
    resize(); update(state);
  },
};
window.dispatchEvent(new Event("view3d-ready"));

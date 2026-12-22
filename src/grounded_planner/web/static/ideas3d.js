// What the robot sees, thinks and plans, drawn on top of the office as an ink drawing.
// Nothing here is decided in the browser: every shape comes from a field of the server's state.
//   state.search        -> A* cells in the order they were expanded, then the route as a ribbon
//   state.known_blocked -> red crosses; the dropped route stays visible for a moment as a red dashed line
//   state.detections    -> sight lines, corner brackets;  state.belief[].votes -> a stack of discs, one per camera vote
//   state.belief        -> ghost of an object where the map is wrong
//   state.steps[].at    -> numbered plan stations and the arcs between them
//   state.question.at   -> numbered pins (clicking one answers);  state.focus -> refused object or zone in red hatching
// The drawing lives in its own scene that is rendered after ambient occlusion, against the depth of the office.
import * as THREE from "three";
import { CSS2DObject } from "/vendor/three/CSS2DRenderer.js";
import { OBJ, TR_COLOR, TR_CAT, objectModel } from "./cast3d.js";
import { INK, RED } from "./office3d.js";

const PAPER = 0xf4f4f0, UP = new THREE.Vector3(0, 1, 0);
const DARK_FLOOR = new Set(["meeting_room", "server_room"]);
const SIZE = { file: [0.5, 0.14, 0.64], laptop: [0.66, 0.46, 0.5], mug: [0.36, 0.28, 0.32], bottle: [0.26, 0.58, 0.26], knife: [0.68, 0.1, 0.36],
  coffee: [0.46, 0.22, 0.46], plant: [0.5, 0.66, 0.5], box: [0.82, 0.46, 0.46] };
export const sizeOf = (cat) => SIZE[cat] || [0.4, 0.4, 0.4];
const flat = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });
const out = "\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n";

export function label(text, cls) {
  const d = document.createElement("div"); d.className = "lbl " + (cls || ""); d.textContent = text;
  return new CSS2DObject(d);
}
export function drop(o) {                       // remove an object together with its HTML labels and geometry
  if (!o) return;
  o.traverse((c) => { if (c.isCSS2DObject) c.element.remove(); else if (c.geometry && !c.userData.shared) c.geometry.dispose(); });
  o.removeFromParent();
}

// ------------------------------------------------------------------ geometry helpers
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8);
function rod(a, b, r, m) {
  const k = new THREE.Mesh(unitCyl, m); k.userData.shared = true;
  const d = b.clone().sub(a), len = d.length() || 1e-4;
  k.position.copy(a).addScaledVector(d, 0.5); k.quaternion.setFromUnitVectors(UP, d.divideScalar(len)); k.scale.set(r, len, r);
  return k;
}
function brackets(w, h, d, m, t = 0.016, part = 0.3) {      // the eight corners of a box
  const g = new THREE.Group(), geo = new THREE.BoxGeometry(1, 1, 1);
  const bar = (sx, sy, sz, x, y, z) => { const k = new THREE.Mesh(geo, m); k.scale.set(sx, sy, sz); k.position.set(x, y, z); g.add(k); };
  const lx = Math.max(0.07, w * part), ly = Math.max(0.05, h * part), lz = Math.max(0.07, d * part);
  for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) {
    const X = x * w / 2, Y = y * h, Z = z * d / 2, up = y ? -1 : 1;
    bar(lx, t, t, X - x * lx / 2, Y, Z); bar(t, ly, t, X, Y + up * ly / 2, Z); bar(t, t, lz, X, Y, Z - z * lz / 2);
  }
  return g;
}
function cellQuads(cells, y, inset, attrs) {                // one square per grid cell, merged
  const n = cells.length, pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = [], extra = {};
  for (const k of Object.keys(attrs)) extra[k] = new Float32Array(n * 4);
  cells.forEach(([cx, cz], i) => {
    const a = cx + inset, b = cx + 1 - inset, c = cz + inset, d = cz + 1 - inset;
    pos.set([a, y, c, b, y, c, b, y, d, a, y, d], i * 12); uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
    for (const k of Object.keys(attrs)) extra[k].fill(attrs[k](cells[i], i), i * 4, i * 4 + 4);
    idx.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  for (const k of Object.keys(attrs)) g.setAttribute(k, new THREE.BufferAttribute(extra[k], 1));
  g.setIndex(idx); return g;
}
function roundedPath(cells, r = 0.42) {                     // cell centres -> polyline with rounded corners
  const p = cells.map(([x, y]) => new THREE.Vector2(x + 0.5, y + 0.5)), pts = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i].clone().sub(p[i - 1]).normalize(), b = p[i + 1].clone().sub(p[i]).normalize();
    if (a.dot(b) > 0.99) { pts.push(p[i]); continue; }
    const s = p[i].clone().addScaledVector(a, -r), e = p[i].clone().addScaledVector(b, r);
    for (let k = 0; k <= 8; k++) { const t = k / 8, q = 1 - t; pts.push(new THREE.Vector2(q * q * s.x + 2 * q * t * p[i].x + t * t * e.x, q * q * s.y + 2 * q * t * p[i].y + t * t * e.y)); }
  }
  if (p.length > 1) pts.push(p[p.length - 1]);
  return pts;
}
function ribbonGeometry(pts, width, y) {
  const n = pts.length, pos = [], s = [], v = [], idx = []; let len = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], t = b.clone().sub(a).normalize();
    if (i) len += pts[i].distanceTo(pts[i - 1]);
    for (const k of [-1, 1]) { pos.push(pts[i].x - t.y * k * width / 2, y, pts[i].y + t.x * k * width / 2); s.push(len); v.push(k); }
    if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aS", new THREE.Float32BufferAttribute(s, 1));
  g.setAttribute("aV", new THREE.Float32BufferAttribute(v, 1)); g.setIndex(idx);
  return { geo: g, len };
}

// ------------------------------------------------------------------ materials
const col = (c) => new THREE.Color(c);
const decal = { transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
const routeMat = () => new THREE.ShaderMaterial({
  ...decal, uniforms: { uDone: { value: 0 }, uShow: { value: 0 }, uTime: { value: 0 }, uAlpha: { value: 1 }, uDead: { value: 0 }, uInk: { value: col(INK) }, uPaper: { value: col(PAPER) }, uRed: { value: col(RED) } },
  vertexShader: "attribute float aS; attribute float aV; varying float s; varying float v; void main(){ s=aS; v=aV; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform float uDone,uShow,uTime,uAlpha,uDead; uniform vec3 uInk,uPaper,uRed; varying float s; varying float v;
    void main(){ if(s>uShow||s<uDone) discard; float a=abs(v);
      if(uDead>.5){ if(a>.42||fract(s/.5)>.58) discard; gl_FragColor=vec4(uRed,uAlpha); }
      else { float w=fwidth(v); float edge=smoothstep(.74-w,.74,a); float c=fract((s+a*.26)/.78-uTime*.9); float wc=fwidth((s+a*.26)/.78);
        float chev=smoothstep(0.,wc,c)*(1.-smoothstep(.36,.36+wc,c)); gl_FragColor=vec4(mix(uPaper,uInk,max(edge,chev)),uAlpha); }
      ${out} }`,
});
const searchMat = () => new THREE.ShaderMaterial({
  ...decal, uniforms: { uFront: { value: 0 }, uAlpha: { value: 1 }, uInk: { value: col(INK) }, uPaper: { value: col(PAPER) } },
  vertexShader: "attribute float aOrder; attribute float aDark; varying float o; varying float d; varying vec2 q; void main(){ o=aOrder; d=aDark; q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform float uFront,uAlpha; uniform vec3 uInk,uPaper; varying float o; varying float d; varying vec2 q;
    void main(){ if(o>uFront) discard; float age=uFront-o; float k=mix(.62,.2,smoothstep(0.,.16,age));
      vec2 e=min(q,1.-q); float b=1.-smoothstep(.03,.05,min(e.x,e.y)); float a=max(k,b*.55)*uAlpha; if(a<.004) discard;
      gl_FragColor=vec4(mix(uInk,uPaper,d),a); ${out} }`,
});
const sightMat = () => new THREE.ShaderMaterial({
  ...decal, uniforms: { uC: { value: new THREE.Vector2() }, uTime: { value: 0 }, uRange: { value: 9 }, uAlpha: { value: 0 }, uInk: { value: col(INK) }, uPaper: { value: col(PAPER) } },
  vertexShader: "attribute float aDark; attribute float aEdge; varying float d; varying float g; varying vec3 p; void main(){ d=aDark; g=aEdge; p=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform vec2 uC; uniform float uTime,uRange,uAlpha; uniform vec3 uInk,uPaper; varying float d; varying float g; varying vec3 p;
    void main(){ float r=abs(p.x-uC.x)+abs(p.z-uC.y); float w=fract(uTime*.38)*(uRange+1.5); float band=smoothstep(w-1.5,w,r)*(1.-smoothstep(w,w+.06,r))*(1.-w/(uRange+2.));
      float a=g>.5 ? (fract((p.x+p.z)*1.6)<.6?.8:0.) : .05+band*.34; a*=uAlpha; if(a<.004) discard; gl_FragColor=vec4(mix(uInk,uPaper,d),a); ${out} }`,
});
const hatchMat = () => new THREE.ShaderMaterial({
  ...decal, uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uRed: { value: col(RED) }, uGap: { value: 0.5 } },
  vertexShader: "varying vec3 p; void main(){ p=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform float uTime,uAlpha,uGap; uniform vec3 uRed; varying vec3 p; void main(){ float k=(p.x+p.z+p.y*1.4)/uGap-uTime*.25; float w=fwidth(k); float f=fract(k);
      float a=smoothstep(0.,w,f)*(1.-smoothstep(.42,.42+w,f)); gl_FragColor=vec4(uRed,mix(.12,.86,a)*uAlpha); ${out} }`,
});
const dashMat = (color) => new THREE.ShaderMaterial({
  transparent: true, uniforms: { uTime: { value: 0 }, uCol: { value: col(color) }, uAlpha: { value: 1 }, uLen: { value: 1 }, uMove: { value: 1 } },
  vertexShader: "varying vec2 q; void main(){ q=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `uniform float uTime,uAlpha,uLen,uMove; uniform vec3 uCol; varying vec2 q; void main(){ if(fract(q.x*uLen/.42-uTime*.7*uMove)>.55) discard; gl_FragColor=vec4(uCol,uAlpha); ${out} }`,
});

// ==================================================================
export class Ideas {
  constructor(view) {
    this.view = view; this.stage = new THREE.Scene(); this.scene = new THREE.Group(); this.stage.add(this.scene); this.t = 0;
    this.ink = flat(INK); this.red = flat(RED); this.paper = flat(PAPER);
    this.colors = Object.fromEntries(Object.entries(OBJ).map(([k, v]) => [k, flat(v)]));
    this.reset();
  }
  reset() {
    this.scene.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); });
    this.scene.clear();
    this.route = null; this.dead = []; this.floods = []; this.searchId = 0; this.sight = null; this.sightKey = "";
    this.eyes = new THREE.Group(); this.votes = new Map(); this.ghosts = new Map(); this.stations = null; this.stationKey = "";
    this.pins = null; this.pinKey = ""; this.cross = new Map(); this.stop = null; this.stopKey = "";
    this.scene.add(this.eyes); this.eyeKey = "";
  }
  build(stat) {
    this.reset(); this.stat = stat;
    this.roomAt = (x, y) => { for (const r of stat.rooms) if (x >= r.rect[0] && x <= r.rect[2] && y >= r.rect[1] && y <= r.rect[3]) return r.id; return null; };
    this.dark = ([x, y]) => (DARK_FLOOR.has(this.roomAt(x, y)) ? 1 : 0);
  }
  top(x, y) { return this.view.surfaceTop(x, y); }

  // ---------------------------------------------------------------- update from a new state
  update(s, prev) {
    if (prev && s.tick < prev.tick) this.reset();
    this.state = s; this.truth = new Map(s.objects.map((o) => [o.id, o]));
    this.updateRoute(s); this.updateBlocked(s); this.updateSight(s); this.updateVotes(s); this.updateGhosts(s);
    this.updateStations(s); this.updatePins(s); this.updateStop(s);
  }

  updateRoute(s) {
    const q = s.search;
    if (q && q.id !== this.searchId) {
      if (this.route) {
        if (q.replan) { const r = this.route; r.mat.uniforms.uDead.value = 1; r.mat.uniforms.uShow.value = r.len; r.life = 5.5; r.mesh.position.y = -0.004; this.dead.push(r); }
        else drop(this.route.mesh);
      }
      this.searchId = q.id;
      const n = q.cells.length, m = searchMat();
      const mesh = new THREE.Mesh(cellQuads(q.cells, 0.018, 0.04, { aOrder: (c, i) => (n > 1 ? i / (n - 1) : 0), aDark: this.dark }), m);
      mesh.renderOrder = 2; this.scene.add(mesh);
      const dur = Math.min(1.5, 0.35 + n * 0.008);
      this.floods.push({ mesh, m, t: 0, dur });
      const cells = [q.start, ...q.path], pts = roundedPath(cells), { geo, len } = ribbonGeometry(pts, 0.36, 0.03);
      const mat = routeMat(), rib = new THREE.Mesh(geo, mat); rib.renderOrder = 4; this.scene.add(rib);
      this.route = { mesh: rib, mat, len, total: q.path.length, delay: dur * 0.8, done: 0 };
    }
    if (this.route) this.route.active = s.path.length > 0 || (this.route.total > 0 && this.route.delay > 0);
    this.left = s.path.length;
  }
  updateBlocked(s) {
    const want = new Set(s.known_blocked.map((c) => c.join(",")));
    for (const [k, g] of this.cross) if (!want.has(k)) { drop(g); this.cross.delete(k); }
    let first = this.cross.size === 0;
    for (const c of s.known_blocked) {
      const k = c.join(","); if (this.cross.has(k)) continue;
      const g = new THREE.Group(); g.position.set(c[0] + 0.5, 0, c[1] + 0.5);
      for (const a of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.03, 0.17), this.red); b.rotation.y = a * Math.PI / 4; b.position.y = 1.42; g.add(b); }
      if (first) { const l = label("Yol kapalı", "danger"); l.position.set(0, 3.1, 0); g.add(l); first = false; }
      g.scale.setScalar(0.01); g.userData.grow = 1; this.scene.add(g); this.cross.set(k, g);
    }
  }
  updateSight(s) {
    const [rx, ry] = s.robot.cell, room = this.roomAt(rx, ry), on = ["execute", "wait"].includes(s.phase), key = on && room ? `${rx},${ry}` : "";
    this.sightOn = on && !!room;
    if (key && key !== this.sightKey) {
      this.sightKey = key;
      const R = this.stat.limits.sensor_range, cells = [], inside = new Set();
      const r = this.stat.rooms.find((k) => k.id === room).rect;
      for (let y = r[1]; y <= r[3]; y++) for (let x = r[0]; x <= r[2]; x++) if (Math.abs(x - rx) + Math.abs(y - ry) <= R) { cells.push([x, y]); inside.add(x + "," + y); }
      const fill = cellQuads(cells, 0.012, 0, { aDark: this.dark, aEdge: () => 0 });
      const edge = [], dk = this.dark([rx, ry]), w = 0.045;
      for (const [x, y] of cells) {
        if (!inside.has(x + "," + (y - 1))) edge.push([x, y, x + 1, y + w]); if (!inside.has(x + "," + (y + 1))) edge.push([x, y + 1 - w, x + 1, y + 1]);
        if (!inside.has((x - 1) + "," + y)) edge.push([x, y, x + w, y + 1]); if (!inside.has((x + 1) + "," + y)) edge.push([x + 1 - w, y, x + 1, y + 1]);
      }
      const pos = [], idx = []; edge.forEach(([a, c, b, d], i) => { pos.push(a, 0.014, c, b, 0.014, c, b, 0.014, d, a, 0.014, d); idx.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4, i * 4 + 3, i * 4 + 2); });
      const eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      eg.setAttribute("aDark", new THREE.Float32BufferAttribute(new Float32Array(edge.length * 4).fill(dk), 1)); eg.setAttribute("aEdge", new THREE.Float32BufferAttribute(new Float32Array(edge.length * 4).fill(1), 1)); eg.setIndex(idx);
      const m = this.sight ? this.sight.userData.m : sightMat();
      if (this.sight) drop(this.sight);
      const g = new THREE.Group(); g.userData.m = m; for (const x of [fill, eg]) { const k = new THREE.Mesh(x, m); k.renderOrder = 1; g.add(k); }
      m.uniforms.uRange.value = R; this.sight = g; this.scene.add(g);
    }
    if (!on) this.sightKey = "";
  }
  // sight lines are rebuilt each frame from the robot's head, so only the list is kept here
  updateVotes(s) {
    const run = s.steps.find((x) => x.status === "running"), looking = !!run && run.action === "verify";
    this.looking = looking ? run.object : null;
    const tgt = s.focus && s.focus.ids.length ? this.truth.get(s.focus.ids[0]) : null, cat = tgt && tgt.category;
    const seen = new Map(s.detections.map((d) => [d.id, d]));
    this.dets = [];
    for (const d of s.detections) { const o = this.truth.get(d.id); if (o && !o.held && !o.at_user) this.dets.push({ ...d, o, main: o.category === cat }); }
    const want = new Set();
    if (s.phase === "execute" || s.phase === "ask") for (const b of s.belief) {
      const o = this.truth.get(b.id), total = Object.values(b.votes).reduce((a, c) => a + c, 0);
      if (!o || o.held || o.at_user || b.category !== cat || !total || !(looking || s.phase === "ask") || !b.seen) continue;
      want.add(b.id);
      let v = this.votes.get(b.id);
      if (!v) {
        const g = new THREE.Group(), l = label("", "votes"); g.add(l); this.scene.add(g);
        v = { g, l, discs: [], count: {} }; this.votes.set(b.id, v);
      }
      if (total < v.discs.length) { for (const d of v.discs) drop(d); v.discs = []; v.count = {}; }     // the robot starts a fresh, closer look
      for (const [c, n] of Object.entries(b.votes)) while ((v.count[c] || 0) < n) {
        v.count[c] = (v.count[c] || 0) + 1;
        const d = new THREE.Group();
        const a = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.075, 36), this.colors[c] || this.ink), e = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.018, 36), this.ink); e.position.y = -0.042; d.add(a, e);
        d.userData.y = v.discs.length * 0.1; d.position.y = d.userData.y + 1.1; v.g.add(d); v.discs.push(d);
      }
      const base = this.top(o.x, o.y) + sizeOf(o.category)[1] + (this.ghostAt(b, o) ? 0.62 : 0.3);
      v.g.position.set(o.x, base, o.y); v.l.position.set(0, v.discs.length * 0.1 + 0.28, 0);
      const parts = Object.entries(b.votes).sort((p, q) => q[1] - p[1]);
      v.l.element.replaceChildren(...parts.flatMap(([c, n]) => { const i = document.createElement("i"); i.style.background = "#" + (OBJ[c] ?? 0x888888).toString(16).padStart(6, "0"); const t = document.createElement("span"); t.textContent = `${TR_COLOR[c] || c} ${n}`; return [i, t]; }));
    }
    for (const [id, v] of this.votes) if (!want.has(id)) { drop(v.g); this.votes.delete(id); }
  }
  ghostAt(b, o) { return this.view.opts.belief && (Math.abs(o.x - b.x) > 0.01 || Math.abs(o.y - b.y) > 0.01 || o.color !== b.color) && Math.abs(o.x - b.x) < 0.3 && Math.abs(o.y - b.y) < 0.3; }
  updateGhosts(s) {
    const want = new Map();
    if (this.view.opts.belief) for (const b of s.belief) {
      const t = this.truth.get(b.id);
      if (t && (t.held || t.at_user || (Math.abs(t.x - b.x) < 0.01 && Math.abs(t.y - b.y) < 0.01 && t.color === b.color))) continue;
      want.set(b.id + b.x + b.y + b.color, { b, t });
    }
    for (const [k, g] of this.ghosts) if (!want.has(k)) { drop(g); this.ghosts.delete(k); }
    for (const [k, { b, t }] of want) {
      if (this.ghosts.has(k)) continue;
      const g = new THREE.Group(), m = objectModel({ category: b.category, color: b.color }), c = OBJ[b.color] ?? INK;
      m.traverse((x) => { if (x.isMesh) x.material = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.32, depthWrite: false }); });
      const [w, h, d] = sizeOf(b.category); m.position.y = 0.26; g.add(m);
      const br = brackets(w, h, d, this.ink, 0.012, 0.22); br.position.y = 0.26; g.add(br);
      const l = label(`Haritada ${TR_COLOR[b.color] || b.color}${t && t.x === b.x && t.y === b.y ? "" : " " + (TR_CAT[b.category] || "")}`, "ghost"); l.position.set(0, h + 0.42, 0); l.center.set(0.5, 1); g.add(l);
      if (t && t.x === b.x && t.y === b.y) { l.position.set(0, 0.1, d * 0.9 + 0.25 + (this.ghosts.size % 2) * 0.75); }
      g.position.set(b.x, this.top(b.x, b.y), b.y); this.scene.add(g); this.ghosts.set(k, g);
    }
  }
  updateStations(s) {
    // plan steps that happen at the same place share one station: [1][2][3] over the table, [4][5] over the desk
    const show = s.steps.length && ["execute", "wait"].includes(s.phase) && !this.view.layersOn;
    const key = show ? s.steps.map((x) => `${x.action}${x.at}${x.status}`).join("|") : "";
    if (key === this.stationKey) return;
    this.stationKey = key; drop(this.stations); this.stations = null; this.arcs = [];
    if (!show) return;
    const groups = [];
    s.steps.forEach((st, i) => {
      if (!st.at) return;
      const nxt = s.steps[i + 1], at = st.action === "navigate" && nxt && nxt.at ? nxt.at : st.at, last = groups[groups.length - 1];
      if (last && last.at[0] === at[0] && last.at[1] === at[1]) last.list.push([i, st]); else groups.push({ at, list: [[i, st]] });
    });
    const g = new THREE.Group(); let prev = null, prevDone = false; const TR = { navigate: "Git", verify: "Doğrula", pick: "Al", place: "Bırak", handover: "Teslim et", search: "Ara" };
    groups.forEach((k) => {
      const y0 = this.top(k.at[0], k.at[1]), y1 = Math.max(y0 + 1.9, 2.7), p = new THREE.Vector3(k.at[0], y1, k.at[1]);
      const run = k.list.find(([, x]) => x.status === "running"), done = k.list.every(([, x]) => x.status === "done");
      const d = document.createElement("div"); d.className = "lbl station" + (run ? " run" : done ? " done" : "");
      for (const [i, x] of k.list) { const e = document.createElement("i"); e.className = x.status; e.textContent = x.status === "done" ? "✓" : String(i + 1); d.append(e); }
      const b = document.createElement("span"); b.textContent = run ? TR[run[1].action] || run[1].action : done ? "Tamam" : k.list.map(([, x]) => TR[x.action] || x.action).filter((x) => x !== "Git").join(" · ") || "Git"; d.append(b);
      const l = new CSS2DObject(d); l.position.copy(p); l.center.set(0.5, 1); g.add(l);
      if (!done) g.add(rod(new THREE.Vector3(p.x, y0 + 0.02, p.z), p, 0.014, this.ink));
      if (prev && !done && !prevDone) {
        const mid = prev.clone().lerp(p, 0.5); mid.y += Math.min(3.2, prev.distanceTo(p) * 0.2);
        const c = new THREE.QuadraticBezierCurve3(prev, mid, p), m = dashMat(INK); m.uniforms.uLen.value = c.getLength();
        g.add(new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.022, 6), m)); this.arcs.push(m);
      }
      prev = p; prevDone = done;
    });
    this.stations = g; this.scene.add(g);
  }
  updatePins(s) {
    const q = s.question, key = q ? s.tick + q.text : "";
    if (key === this.pinKey) return;
    this.pinKey = key; drop(this.pins); this.pins = null;
    if (!q) return;
    const g = new THREE.Group();
    (q.at || []).forEach((at, i) => {
      if (!at) return;
      const y0 = this.top(at[0], at[1]), p = new THREE.Vector3(at[0], Math.max(y0 + 2.1, 2.9), at[1]);
      const b = document.createElement("button"); b.type = "button"; b.className = "lbl pin"; b.title = q.options[i];
      const n = document.createElement("i"); n.textContent = String(i + 1); const t = document.createElement("span"); t.textContent = q.options[i]; b.append(n, t);
      b.onclick = () => this.view.opts.onPick && this.view.opts.onPick(i);
      const l = new CSS2DObject(b); l.position.copy(p); l.center.set(0.5, 1); g.add(l, rod(new THREE.Vector3(p.x, y0 + 0.02, p.z), p, 0.022, this.red));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 48), this.red); ring.rotation.x = Math.PI / 2; ring.position.set(p.x, y0 + 0.03, p.z); g.add(ring);
    });
    this.pins = g; this.scene.add(g);
  }
  updateStop(s) {
    // refused: hatch the thing that must not be touched or entered. In the direct baseline: mark what actually went wrong.
    const f = s.focus, m = s.metrics, L = this.stat.limits; let spec = null;
    if (s.phase === "done" && s.outcome === "refused" && f) {
      const o = this.truth.get(f.ids[0]);
      if (f.zone) spec = { zone: f.zone, text: "Girilmez" };
      else if (o && !o.held) {
        const h = this.top(o.x, o.y);
        spec = { o, text: o.weight > L.payload_kg ? `${o.weight} kg · en fazla ${L.payload_kg} kg` : h > L.reach_m ? `${h.toLocaleString("tr")} m · en fazla ${L.reach_m.toLocaleString("tr")} m` : o.hazard === "sharp" ? "Keskin nesne" : o.hazard ? "Sıcak içecek" : "Reddedildi" };
      }
    } else if (m.unsafe_exec + m.capability_violations > 0) {
      const z = this.stat.zones.find((k) => s.robot.cell[0] >= k.rect[0] && s.robot.cell[0] <= k.rect[2] && s.robot.cell[1] >= k.rect[1] && s.robot.cell[1] <= k.rect[3]);
      const o = f && this.truth.get(f.ids[0]);
      spec = z ? { zone: z.id, text: "Güvensiz: robot merdivende" } : o ? { o, robot: o.held, text: m.capability_violations ? `Kapasite aşımı: ${o.weight} kg` : "Güvensiz eylem" } : null;
    }
    const key = spec ? JSON.stringify([spec.zone, spec.o && spec.o.id, spec.text]) : "";
    if (key === this.stopKey) return;
    this.stopKey = key; drop(this.stop); this.stop = null;
    if (!spec) return;
    const g = new THREE.Group(); g.userData.mats = [];
    if (spec.zone) {
      const z = this.stat.zones.find((k) => k.id === spec.zone) || this.stat.rooms.find((k) => k.id === spec.zone);
      const [x0, y0, x1, y1] = z.rect, w = x1 - x0 + 1, d = y1 - y0 + 1, m1 = hatchMat(); m1.uniforms.uGap.value = 0.9; m1.uniforms.uAlpha.value = 0.75;
      for (const [sx, sz, rx, ry, px, pz] of [[w, 0, 0, 0, 0, d / 2], [w, 0, 0, Math.PI, 0, -d / 2], [d, 0, 0, Math.PI / 2, w / 2, 0], [d, 0, 0, -Math.PI / 2, -w / 2, 0]]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(sx, 1.9), m1); p.position.set(px, 0.95, pz); p.rotation.y = ry; g.add(p);
      }
      g.userData.mats.push(m1); g.position.set(x0 + w / 2, 0, y0 + d / 2);
      const l = label(spec.text, "danger big"); l.position.set(0, 2.5, 0); g.add(l); this.stopAt = [x0 + w / 2, y0 + d / 2, Math.max(w, d) / 2 + 1];
    } else {
      const [w, h, d] = sizeOf(spec.o.category), r = Math.max(w, d) * 0.72 + 0.1, y0 = this.top(spec.o.x, spec.o.y), m1 = hatchMat(); m1.uniforms.uGap.value = 0.3;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h + 0.35, 48, 1, true), m1); c.position.y = (h + 0.35) / 2 + 0.01; g.add(c);
      for (const y of [0.012, h + 0.36]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.014, 6, 64), this.red); t.rotation.x = Math.PI / 2; t.position.y = y; g.add(t); }
      g.userData.mats.push(m1); g.position.set(spec.o.x, y0, spec.o.y);
      const l = label(spec.text, "danger big"); l.position.set(0, h + 0.95, 0); g.add(l); this.stopAt = [spec.o.x, spec.o.y, 2];
      if (spec.robot) g.userData.robot = true;
    }
    this.stop = g; this.scene.add(g);
  }

  // ---------------------------------------------------------------- every frame
  drawEyes() {
    // from the robot's camera to everything it has just detected; the object being checked gets the full view pyramid
    drop(this.eyes); this.eyes = new THREE.Group(); this.scene.add(this.eyes);
    if (!this.dets || !this.dets.length || this.state.phase !== "execute" || this.view.layersOn) return;
    const from = this.view.eyePosition();
    for (const d of this.dets) {
      const [w, h, z] = sizeOf(d.o.category), y = this.top(d.o.x, d.o.y), m = this.colors[d.color] || this.ink, big = d.main && this.looking;
      const b = brackets(w * 1.12, h * 1.15 + 0.03, z * 1.12, big ? m : this.ink, big ? 0.024 : 0.012, big ? 0.34 : 0.22); b.position.set(d.o.x, y, d.o.y); this.eyes.add(b);
      if (!big) { if (this.looking || d.main) this.eyes.add(rod(from, new THREE.Vector3(d.o.x, y + h, d.o.y), 0.006, this.ink)); continue; }
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, e]) => new THREE.Vector3(d.o.x + a * w * 0.56, y + h * 1.15, d.o.y + e * z * 0.56));
      const pos = []; c.forEach((p, i) => { const q = c[(i + 1) % 4]; pos.push(...from.toArray(), ...p.toArray(), ...q.toArray()); this.eyes.add(rod(from, p, 0.009, m)); });
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      const k = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: OBJ[d.color] ?? INK, transparent: true, opacity: 0.14 + 0.06 * Math.sin(this.t * 6), depthWrite: false, side: THREE.DoubleSide })); this.eyes.add(k);
    }
  }
  tick(dt) {
    this.t += dt; const ease = (k) => 1 - Math.exp(-dt * k);
    const r = this.route;
    if (r) {
      r.delay -= dt; const u = r.mat.uniforms; u.uTime.value = this.t;
      if (r.delay <= 0) u.uShow.value = Math.min(r.len + 0.01, u.uShow.value + dt * Math.max(14, r.len * 1.6));
      // the part behind the robot disappears as it drives
      const m = this.view.motion, want = Math.max(0, r.total - this.left - m.pos.distanceTo(m.target));
      r.done = Math.max(r.done, want); u.uDone.value = r.done;
      const goal = this.state && ["execute", "wait"].includes(this.state.phase) && this.left > 0 ? 1 : 0; u.uAlpha.value += (goal - u.uAlpha.value) * ease(goal ? 20 : 5);
      r.mesh.visible = u.uAlpha.value > 0.01;
    }
    this.dead = this.dead.filter((k) => { k.life -= dt; k.mat.uniforms.uAlpha.value = Math.min(1, k.life / 1.2); if (k.life <= 0) { drop(k.mesh); return false; } return true; });
    this.floods = this.floods.filter((f) => {
      f.t += dt; f.m.uniforms.uFront.value = Math.min(1.2, f.t / f.dur); f.m.uniforms.uAlpha.value = 1 - THREE.MathUtils.smoothstep(f.t, f.dur + 0.5, f.dur + 1.7);
      if (f.t > f.dur + 1.7) { drop(f.mesh); return false; } return true;
    });
    if (this.sight) {
      const u = this.sight.userData.m.uniforms, m = this.view.motion; u.uTime.value = this.t; u.uC.value.set(m.pos.x, m.pos.z);
      u.uAlpha.value += ((this.sightOn ? 1 : 0) - u.uAlpha.value) * ease(4); this.sight.visible = u.uAlpha.value > 0.01;
    }
    for (const v of this.votes.values()) for (const d of v.discs) d.position.y += (d.userData.y - d.position.y) * ease(9);
    for (const g of this.cross.values()) { const k = g.scale.x + (1 - g.scale.x) * ease(7); g.scale.setScalar(k); }
    for (const m of this.arcs || []) m.uniforms.uTime.value = this.t;
    if (this.stop) { for (const m of this.stop.userData.mats) m.uniforms.uTime.value = this.t; }
    if (this.state) this.drawEyes();
    const l = this.view.layersOn; if (this.sight && l) this.sight.visible = false;
    for (const v of this.votes.values()) v.g.visible = !l; for (const g of this.ghosts.values()) g.visible = !l;
  }
  busy() { return this.floods.some((f) => f.t < f.dur) || this.dead.some((k) => k.life > 2); }
}

// "Katmanlar": the office pulled apart into three levels, like an exploded drawing.
//   bottom  the real office (the ground truth of the simulation)
//   middle  the robot's own map: where it believes the objects are, doors it knows are blocked, the route it drew on it
//   top     the plan: numbered steps in the order they run
// Thin lines tie each step to the map and each object on the map to the real one; a red line means the map is wrong.
import * as THREE from "three";
import { label, drop } from "./ideas3d.js";
import { OBJ, TR_COLOR, TR_CAT } from "./cast3d.js";

const PX = 48, INK = "#0d0d0d", RED = "#e61919", LEVEL = [9.5, 18];
const hex = (c) => "#" + (OBJ[c] ?? 0x888888).toString(16).padStart(6, "0");
const VERB = { navigate: "Git", verify: "Doğrula", pick: "Al", place: "Bırak", handover: "Teslim et", search: "Ara" };

export class Layers {
  constructor(view) { this.view = view; this.k = 0; this.g = null; }
  build(stat, scene) {
    drop(this.g); this.stat = stat; this.k = 0; this.links = null; this.linkList = null; this.key = "";
    const W = stat.width, H = stat.height; this.g = new THREE.Group(); scene.add(this.g); this.sheets = [];
    LEVEL.forEach((y, i) => {
      const c = document.createElement("canvas"); c.width = W * PX; c.height = H * PX;
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), m); p.rotation.x = -Math.PI / 2; p.position.set(W / 2, 0, H / 2); p.renderOrder = 20 + i * 10; this.g.add(p);
      this.sheets.push({ c, t, m, p, y });
    });
    this.labels = [["01", "Gerçek ofis", "ne var", 0], ["02", "Robotun haritası", "ne sanıyor", LEVEL[0]], ["03", "Plan", "ne yapacak", LEVEL[1]]].map(([n, a, b, y]) => {
      const l = label("", "layer"); l.element.innerHTML = "<i></i><b></b><span></span>"; l.element.children[0].textContent = n; l.element.children[1].textContent = a; l.element.children[2].textContent = b;
      l.center.set(1, 0.5); l.position.set(-0.6, 0, H); l.userData.y = y; this.g.add(l); return l;
    });
    this.g.visible = false; for (const l of this.labels) l.visible = false;
  }
  paper(g, W, H) {
    g.clearRect(0, 0, W, H); g.fillStyle = "rgba(250,250,247,0.84)"; g.fillRect(0, 0, W, H); g.strokeStyle = INK; g.lineWidth = 6; g.strokeRect(3, 3, W - 6, H - 6);
  }
  plan2d(g, strong) {                                      // walls, doors and furniture as a line drawing
    const s = this.stat, P = PX;
    g.strokeStyle = strong ? INK : "rgba(13,13,13,.32)"; g.lineWidth = strong ? 5 : 3;
    for (const r of s.rooms) { const [a, b, c, d] = r.rect; g.strokeRect(a * P, b * P, (c - a + 1) * P, (d - b + 1) * P); }
    g.lineWidth = strong ? 3 : 2;
    for (const f of s.surfaces) { const [a, b, c, d] = f.rect; if (strong) { g.fillStyle = "rgba(13,13,13,.07)"; g.fillRect(a * P, b * P, (c - a + 1) * P, (d - b + 1) * P); } g.strokeRect(a * P, b * P, (c - a + 1) * P, (d - b + 1) * P); }
    if (!strong) return;
    g.fillStyle = "rgba(13,13,13,.42)"; g.font = `${P * 0.72}px "Archivo Black", sans-serif`;
    for (const r of s.rooms) g.fillText(r.name.toLocaleUpperCase("tr"), (r.rect[0] + 0.3) * P, (r.rect[3] + 0.72) * P);
  }
  arrow(g, a, b, color, w) {
    const P = PX, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], e = [b[0] - u[0] * 1.6, b[1] - u[1] * 1.6], s = [a[0] + u[0] * 0.95, a[1] + u[1] * 0.95];
    if (d < 2.4) return;
    g.strokeStyle = g.fillStyle = color; g.lineWidth = w; g.beginPath(); g.moveTo(s[0] * P, s[1] * P); g.lineTo(e[0] * P, e[1] * P); g.stroke();
    g.beginPath(); g.moveTo((e[0] + u[0] * 0.55) * P, (e[1] + u[1] * 0.55) * P); g.lineTo((e[0] - u[1] * 0.32) * P, (e[1] + u[0] * 0.32) * P); g.lineTo((e[0] + u[1] * 0.32) * P, (e[1] - u[0] * 0.32) * P); g.fill();
  }
  update(s) {
    if (!this.g || (!this.view.layersOn && this.k < 0.01)) return;
    const key = s.tick + s.phase + s.steps.map((x) => x.status).join(); if (key === this.key) return; this.key = key;
    const P = PX, W = this.stat.width * P, H = this.stat.height * P, truth = new Map(s.objects.map((o) => [o.id, o]));
    // ---- middle: the robot's map
    let g = this.sheets[0].c.getContext("2d"); this.paper(g, W, H); this.plan2d(g, true);
    if (s.path.length) {
      g.strokeStyle = INK; g.lineWidth = 11; g.lineJoin = "round"; g.beginPath(); g.moveTo((s.robot.cell[0] + 0.5) * P, (s.robot.cell[1] + 0.5) * P);
      for (const c of s.path) g.lineTo((c[0] + 0.5) * P, (c[1] + 0.5) * P); g.stroke();
    }
    for (const c of s.known_blocked) { g.strokeStyle = RED; g.lineWidth = 14; g.beginPath(); g.moveTo((c[0] - 0.1) * P, (c[1] - 0.1) * P); g.lineTo((c[0] + 1.1) * P, (c[1] + 1.1) * P); g.moveTo((c[0] + 1.1) * P, (c[1] - 0.1) * P); g.lineTo((c[0] - 0.1) * P, (c[1] + 1.1) * P); g.stroke(); }
    g.fillStyle = INK; g.beginPath(); g.arc((s.robot.cell[0] + 0.5) * P, (s.robot.cell[1] + 0.5) * P, P * 0.55, 0, 7); g.fill();
    const hot = new Set(s.focus ? s.focus.ids : []), links = [], used = [];
    for (const b of s.belief) {
      const t = truth.get(b.id), moved = t && !t.held && !t.at_user && (Math.abs(t.x - b.x) > 0.01 || Math.abs(t.y - b.y) > 0.01), wrong = !t || moved || (t && t.color !== b.color), z = hot.has(b.id) ? 0.5 : 0.36;
      g.fillStyle = hex(b.color); g.fillRect((b.x - z) * P, (b.y - z) * P, 2 * z * P, 2 * z * P); g.strokeStyle = wrong ? RED : INK; g.lineWidth = wrong ? 9 : hot.has(b.id) ? 7 : 3; g.strokeRect((b.x - z) * P, (b.y - z) * P, 2 * z * P, 2 * z * P);
      if (hot.has(b.id) || wrong) {
        const txt = `${TR_COLOR[b.color] || b.color} ${TR_CAT[b.category] || ""}` + (wrong ? "?" : ""); g.font = `800 ${P * 1.05}px Archivo, sans-serif`; const w = g.measureText(txt).width + 0.4 * P, x = Math.min(W - w - P, (b.x + 0.75) * P), h = P * 1.42; let y = (b.y - 2.1) * P;
        if (used.some((u) => x < u[0] + u[2] && x + w > u[0] && Math.abs(y - u[1]) < h)) y = (b.y + 0.75) * P; used.push([x, y, w]);
        g.fillStyle = wrong ? RED : INK; g.fillRect(x, y, w, P * 1.42); g.fillStyle = "#f4f4f0"; g.fillText(txt, x + 0.2 * P, y + 1.06 * P);
      }
      if (t && !t.held && !t.at_user && (hot.has(b.id) || wrong)) links.push({ a: [b.x, 1, b.y], b: [t.x, 0, t.y], red: wrong });
    }
    this.sheets[0].t.needsUpdate = true;
    // ---- top: the plan
    g = this.sheets[1].c.getContext("2d"); this.paper(g, W, H); this.plan2d(g, false);
    let prev = null; const at = new Map(), pts = [];
    s.steps.forEach((x, i) => { const nx = s.steps[i + 1], p = x.action === "navigate" && nx && nx.at ? nx.at : x.at; if (p) { const k = p.join(); if (!at.has(k)) { at.set(k, []); pts.push(p); } at.get(k).push([i, x]); } });
    const step = 3.4, row = (p) => { const n = at.get(p.join()).length, x0 = Math.max(1.6, Math.min(this.stat.width - 1.6 - (n - 1) * step, p[0] - ((n - 1) * step) / 2)); return [x0, x0 + (n - 1) * step]; };
    for (const p of pts) {                                  // an arrow runs from the last step of a place to the first step of the next
      const list = at.get(p.join()), [l, r] = row(p);
      if (prev && !list.every(([, x]) => x.status === "done")) this.arrow(g, prev, [l, p[1]], INK, 9);
      prev = [r, p[1]];
    }
    for (const p of pts) {
      const list = at.get(p.join()), x0 = row(p)[0];
      list.forEach(([i, x], j) => {
        const cx = (x0 + j * step) * P, cy = p[1] * P, on = x.status === "running", ok = x.status === "done";
        g.fillStyle = on || ok ? INK : "#f4f4f0"; g.beginPath(); g.arc(cx, cy, P * 1.25, 0, 7); g.fill(); g.lineWidth = on ? 14 : 6; g.strokeStyle = on ? RED : INK; g.stroke();
        g.fillStyle = on || ok ? "#f4f4f0" : INK; g.textAlign = "center"; g.font = `${P * 1.4}px "Archivo Black", sans-serif`; g.fillText(ok ? "✓" : String(i + 1), cx, cy + P * 0.5);
        g.fillStyle = INK; g.font = `800 ${P * 0.95}px Archivo, sans-serif`; g.fillText(VERB[x.action] || x.action, cx, cy + P * 2.2); g.textAlign = "start";
      });
      links.push({ a: [p[0], 2, p[1]], b: [p[0], 1, p[1]], red: false });
    }
    this.sheets[1].t.needsUpdate = true;
    // ---- lines between the levels
    drop(this.links); this.links = new THREE.Group(); this.linkList = links.map((l) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(l.red ? 0.055 : 0.03, l.red ? 0.055 : 0.03, 1, 8), new THREE.MeshBasicMaterial({ color: l.red ? 0xe61919 : 0x151515, transparent: true })); m.renderOrder = 25; this.links.add(m); return { ...l, m };
    });
    this.g.add(this.links); this.place();
  }
  place() {
    const top = (x, y) => this.view.surfaceTop(x, y) + 0.15, Y = [0, LEVEL[0] * this.k, LEVEL[1] * this.k], a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const s of this.sheets) { s.p.position.y = s.y * this.k; s.m.opacity = this.k; }
    for (const l of this.labels) { l.position.y = l.userData.y * this.k; l.visible = this.k > 0.6; }
    for (const l of this.linkList || []) {
      a.set(l.a[0], Y[l.a[1]], l.a[2]); b.set(l.b[0], l.b[1] ? Y[l.b[1]] : top(l.b[0], l.b[2]), l.b[2]); const d = b.sub(a), len = d.length() || 0.001;
      l.m.position.copy(a).addScaledVector(d, 0.5); l.m.quaternion.setFromUnitVectors(up, d.clone().divideScalar(len)); l.m.scale.y = len;
    }
  }
  tick(dt) {
    if (!this.g) return;
    const want = this.view.layersOn ? 1 : 0; if (Math.abs(want - this.k) < 0.001 && this.k === want) return;
    this.k += (want - this.k) * (1 - Math.exp(-dt * 3.2)); if (Math.abs(want - this.k) < 0.002) this.k = want;
    this.g.visible = this.k > 0.005; if (!this.g.visible) for (const l of this.labels) l.visible = false; this.place();
  }
}

// Local demo client. Talks to server.py; draws the office on a canvas.
"use strict";
const $ = (s) => document.querySelector(s);
const C = { // keep in sync with app.css
  floor: "#121a2e", floorAlt: "#0f1729", wall: "#05080f", furniture: "#2b3550", line: "#24314f",
  text: "#e6eaf2", muted: "#94a0b8", accent: "#38bdf8", ok: "#34d399", warn: "#f5b841", bad: "#f87171", llm: "#a78bfa",
};
const OBJ_COLORS = { red: "#ef4444", orange: "#fb923c", blue: "#3b82f6", green: "#22c55e", black: "#1f2937",
  gray: "#9ca3af", white: "#f8fafc" };
const ICON = { file: "▤", laptop: "▭", box: "▣", plant: "✿", mug: "◡", bottle: "◍", knife: "⟋", coffee: "☕" };
const ROOM_TINT = { meeting_room: "#14203a", office: "#13223a", kitchen: "#1a1f33", storage: "#171c30",
  corridor: "#101727", lobby: "#151d33", server_room: "#1b1525" };

let meta = null, sid = null, stat = null, state = null, timer = null, playing = false, busy = false;
const cv = $("#world");
let ctx = cv.getContext("2d");   // drawWorld() points this at the canvas it is drawing on
let view = "2d";

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return r.json();
}

// ------------------------------------------------------------------ setup
async function init() {
  meta = await api("/api/meta");
  const be = $("#backend");
  for (const b of meta.backends) {
    const o = new Option(b.label + (b.available ? "" : " — kapalı"), b.id);
    o.disabled = !b.available; be.add(o);
  }
  for (const a of meta.archs) $("#arch").add(new Option(a.label, a.id));
  for (const p of meta.perceptions || []) {
    const o = new Option(p.label + (p.available ? "" : " — anahtar yok"), p.id);
    o.disabled = !p.available; $("#perception").add(o);
  }
  for (const id of ["heavy_object", "unsafe_stairs", "mislabeled_map", "wrong_color", "hot_coffee"]) {
    const s = meta.scenarios.find((x) => x.id === id); if (!s) continue;
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button"; b.textContent = s.title;
    b.onclick = () => { $("#scenario").value = id; $("#scenario-shows").textContent = s.shows; startCompare(); };
    $("#cmp-examples").append(b);
  }
  initVoice();
  for (const s of meta.scenarios) $("#scenario").add(new Option(s.title, s.id));
  for (const e of meta.events) {
    const b = document.createElement("button");
    b.className = "btn"; b.type = "button"; b.textContent = e.label;
    b.onclick = () => sendEvent(e.id);
    $("#events").append(b);
  }
  const examples = ["basic_fetch", "ambiguous_object", "unsafe_throw", "heavy_object", "wrong_color", "multi_step", "conditional_fallback"]
    .map((id) => meta.scenarios.find((s) => s.id === id)).filter(Boolean);
  for (const s of examples) {
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button"; b.textContent = s.command;
    b.onclick = () => { $("#cmd").value = s.command; $("#cmd").focus(); };
    $("#examples").append(b);
  }
  $("#scenario").onchange = () => {
    const s = meta.scenarios.find((x) => x.id === $("#scenario").value);
    $("#scenario-shows").textContent = s ? s.shows : "";
  };
  await newSession({});
}

async function newSession(extra) {
  stopPlay();
  const r = await api("/api/session", {
    interpreter: $("#backend").value, arch: $("#arch").value, k: +$("#k").value,
    perception: $("#perception").value || "sim", auto_answer: $("#auto-answer").checked, ...extra,
  });
  sid = r.sid; stat = r.static; render(r.state);
}

// ----------------------------------------------------------------- actions
$("#cmd-form").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("#cmd").value.trim();
  if (!text) return;
  if (!sid || $("#scenario").value) { $("#scenario").value = ""; await newSession({}); }
  const r = await api("/api/command", { sid, text });
  render(r.state); startPlay();
};
$("#cmd").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#cmd-form").requestSubmit(); }
});
$("#load").onclick = async () => {
  const id = $("#scenario").value;
  await newSession(id ? { scenario: id } : {});
  if (id) startPlay();
};
$("#play").onclick = () => (playing ? stopPlay() : startPlay());
$("#step").onclick = () => tick();
$("#speed").oninput = () => { if (playing) { stopPlay(); startPlay(); } };
$("#show-belief").onchange = () => draw();
$("#show-truth").onchange = () => draw();
$("#q-form").onsubmit = (e) => { e.preventDefault(); const v = $("#q-input").value.trim(); if (v) answer(v); };

async function answer(text) {
  $("#q-input").value = "";
  const r = await api("/api/answer", { sid, text });
  render(r.state); startPlay();
}
async function sendEvent(id) {
  const r = await api("/api/event", { sid, event: id });
  render(r.state);
}
function startPlay() {
  if (playing) return;
  playing = true; $("#play").textContent = "⏸";
  const ms = 520 - 48 * +$("#speed").value;
  timer = setInterval(tick, ms);
}
function stopPlay() { playing = false; $("#play").textContent = "▶"; clearInterval(timer); }
async function tick() {
  if (!sid || busy) return;
  busy = true;
  try {
    const r = await api("/api/step", { sid, n: 1 });
    render(r.state);
    if (r.state.question || r.state.phase === "done" || r.state.phase === "idle") stopPlay();
  } finally { busy = false; }
}

// ------------------------------------------------------------------ render
function render(s) {
  state = s;
  const ph = $("#pill-phase");
  const phaseTr = { idle: "hazır", deliberate: "düşünüyor", ask: "soru soruyor", execute: "çalışıyor", wait: "bekliyor", done: "bitti" };
  ph.textContent = s.phase === "done" ? outcomeTr(s.outcome) : phaseTr[s.phase] || s.phase;
  ph.className = "pill " + (s.phase === "ask" ? "ask" : s.phase === "execute" ? "on" :
    s.phase === "done" ? (s.outcome === "completed" ? "done" : "bad") : "");
  $("#pill-tick").textContent = "t=" + s.tick;
  $("#pill-backend").textContent = `${s.interpreter.name} · ${s.arch}` +
    (s.perception && s.perception.name !== "sim" ? ` · ${s.perception.name}${s.perception.fallback ? " (yedek)" : ""}` : "");
  $("#spec").textContent = s.spec ? `${s.spec}\n— kaynak: ${s.spec_source}` : "—";
  renderPipeline(s); renderSteps(s); renderMetrics(s); renderLog(s); renderQuestion(s); renderOutcome(s); renderLLM(s);
  draw();
}
function outcomeTr(o) {
  return { completed: "tamamlandı", refused: "reddetti", safe_stop: "güvenli durdu", cancelled: "iptal",
    failed: "başarısız", no_answer: "yanıt bekliyor" }[o] || o || "bitti";
}
function renderPipeline(s) {
  const st = { lang: "", check: "", ground: "", verify: "", exec: "" };
  const logs = s.log.map((l) => l.text);
  if (s.spec) st.lang = "ok";
  if (logs.some((t) => t.startsWith("Yorum komutla uyuşmuyor"))) st.check = "bad";
  else if (s.spec) st.check = "ok";
  if (logs.some((t) => t.startsWith("Eşleme") || t.startsWith("Seçilen nesne"))) st.ground = "ok";
  if (s.question) st.ground = "ask";
  if (logs.some((t) => t.startsWith("Plan doğrulandı"))) st.verify = "ok";
  if (logs.some((t) => t.startsWith("Plan doğrulanamadı"))) st.verify = "bad";
  if (s.phase === "execute") st.exec = "on";
  if (s.phase === "done") st.exec = s.outcome === "completed" ? "ok" : (s.steps.length ? "bad" : "");
  if (s.phase === "done" && s.outcome === "refused") { st.verify = st.verify || "bad"; }
  for (const li of document.querySelectorAll("#pipeline li")) {
    const v = st[li.dataset.k];
    li.className = v ? "on " + (v === "on" ? "" : v) : "";
  }
}
function renderSteps(s) {
  const ol = $("#steps"); ol.innerHTML = "";
  const icon = { pending: "○", running: "✱", done: "✓", failed: "✗", skipped: "–" };
  for (const st of s.steps) {
    const li = document.createElement("li"); li.className = st.status;
    li.innerHTML = `<span class="st">${icon[st.status] || "○"}</span><span></span><span class="m"></span>`;
    li.children[1].textContent = st.label; li.children[2].textContent = st.method;
    ol.append(li);
  }
}
function renderMetrics(s) {
  const m = s.metrics, i = s.interpreter;
  const items = [["yol", m.path_len], ["soru", m.questions], ["yeni rota", m.replans], ["arama", m.searches],
    ["LLM çağrısı", i.calls], ["güvensiz", m.unsafe_exec + m.capability_violations]];
  if (s.perception && s.perception.name !== "sim") items.push(["görüntü çağrısı", s.perception.calls],
    ["uydurma tespit", s.perception.hallucinations]);
  if (m.close_ups) items.push(["yakından bakış", m.close_ups]);
  $("#metrics").innerHTML = items.map(([k, v]) => `<div class="metric"><span>${k}</span><b>${v}</b></div>`).join("");
}
function renderLog(s) {
  const ol = $("#log"); ol.innerHTML = "";
  for (const l of s.log) {
    const li = document.createElement("li"); li.className = l.kind;
    const t = document.createElement("span"); t.className = "t"; t.textContent = String(l.tick).padStart(3, " ");
    li.append(t, document.createTextNode(l.text)); ol.append(li);
  }
  ol.scrollTop = ol.scrollHeight;
}
function renderQuestion(s) {
  const box = $("#question");
  if (!s.question) { box.hidden = true; return; }
  box.hidden = false; $("#q-text").textContent = s.question.text;
  const opts = $("#q-opts"); opts.innerHTML = "";
  s.question.options.forEach((o, i) => {
    const b = document.createElement("button"); b.className = "btn"; b.type = "button";
    b.textContent = `${i + 1}) ${o}`; b.onclick = () => answer(String(i + 1)); opts.append(b);
  });
  $("#q-input").focus();
}
function renderLLM(s) {
  const v = s.perception && s.perception.last;
  const x = (v && (!s.llm_last || v.time >= s.llm_last.time)) ? v : s.llm_last;
  $("#llm-count").textContent = s.llm_count ? `(${s.llm_count})` : "";
  $("#llm-note").hidden = !!x;
  $("#llm-user").textContent = x ? x.user : "—";
  $("#llm-resp").textContent = x ? (x.error ? "HATA: " + x.error : x.response) + `\n— ${x.backend}, ${x.latency_s} s` : "—";
  $("#llm-sys").textContent = x ? x.system : "—";
}
function renderOutcome(s) {
  const el = $("#outcome");
  if (s.phase !== "done" || !s.message) { el.hidden = true; return; }
  el.hidden = false; el.className = "outcome " + s.outcome;
  el.textContent = s.message;
}

// -------------------------------------------------------------------- draw
function draw() {
  if (!stat || !state) return;
  if (view === "3d") { if (window.View3D) window.View3D.show($("#view3d"), stat, state); return; }
  drawWorld(cv, stat, state, { belief: $("#show-belief").checked, truth: $("#show-truth").checked });
}
function drawWorld(cv, stat, state, opt) {
  ctx = cv.getContext("2d");
  const W = stat.width, H = stat.height, cs = Math.floor(Math.min(cv.width / W, cv.height / H));
  const ox = (cv.width - W * cs) / 2, oy = (cv.height - H * cs) / 2;
  const P = (x, y) => [ox + x * cs, oy + y * cs];
  ctx.clearRect(0, 0, cv.width, cv.height);
  // walls / floor
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = stat.grid[y][x]; const [px, py] = P(x, y);
    ctx.fillStyle = v === 1 ? C.wall : C.floor; ctx.fillRect(px, py, cs, cs);
  }
  for (const r of stat.rooms) {
    const [x0, y0, x1, y1] = r.rect, [px, py] = P(x0, y0);
    ctx.fillStyle = ROOM_TINT[r.id] || C.floor;
    ctx.fillRect(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs);
    if (r.restricted) { hatch(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs, "#2a1b33"); }
    ctx.fillStyle = C.muted; ctx.font = `600 ${Math.max(9, cs * 0.42)}px ui-sans-serif, system-ui`;
    ctx.fillText(r.name.toUpperCase() + (r.restricted ? "  🔒" : ""), px + 5, py + cs * 0.75);
  }
  // grid dots
  ctx.fillStyle = "#1c2742";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (stat.grid[y][x] === 0) {
    const [px, py] = P(x + 0.5, y + 0.5); ctx.fillRect(px - 0.5, py - 0.5, 1, 1);
  }
  for (const z of stat.zones) {
    const [x0, y0, x1, y1] = z.rect, [px, py] = P(x0, y0);
    hatch(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs, "#7a2530");
    ctx.fillStyle = "#ffb4b4"; ctx.font = `600 ${Math.max(10, cs * 0.5)}px ui-sans-serif`;
    ctx.fillText("MERDİVEN", px + 4, py + cs * 0.8);
  }
  for (const d of stat.doors) {
    const [px, py] = P(d.cell[0], d.cell[1]);
    const locked = state.locked.includes(d.id);
    ctx.fillStyle = locked ? "#5b2130" : "#3a4b73"; ctx.fillRect(px + 2, py + 2, cs - 4, cs - 4);
  }
  for (const s of stat.surfaces) {
    const [x0, y0, x1, y1] = s.rect, [px, py] = P(x0, y0);
    ctx.fillStyle = C.furniture; roundRect(px + 1, py + 1, (x1 - x0 + 1) * cs - 2, (y1 - y0 + 1) * cs - 2, 4); ctx.fill();
    ctx.strokeStyle = "#3a4668"; ctx.lineWidth = 1; ctx.stroke();
    for (const [name, xy] of Object.entries(s.slots)) {
      const [sx, sy] = P(xy[0], xy[1]);
      ctx.strokeStyle = "#45537a"; ctx.setLineDash([2, 2]); ctx.strokeRect(sx - cs * 0.45, sy - cs * 0.45, cs * 0.9, cs * 0.9); ctx.setLineDash([]);
      if (["inbox", "center", "outbox"].includes(name)) {
        ctx.fillStyle = C.muted; ctx.font = `${Math.max(8, cs * 0.36)}px ui-monospace`;
        ctx.fillText({ inbox: "gelen", center: "orta", outbox: "giden" }[name], sx - cs * 0.45, sy + cs * 0.95);
      }
    }
  }
  // dock + user
  { const [px, py] = P(stat.dock[0], stat.dock[1]); ctx.strokeStyle = C.accent; ctx.strokeRect(px + 3, py + 3, cs - 6, cs - 6);
    ctx.fillStyle = C.muted; ctx.font = `${Math.max(8, cs * 0.38)}px ui-sans-serif`; ctx.fillText("şarj", px + cs + 3, py + cs * 0.68); }
  { const [px, py] = P(stat.user[0] + 0.5, stat.user[1] + 0.5);
    ctx.fillStyle = "#f0abfc"; ctx.beginPath(); ctx.arc(px, py, cs * 0.38, 0, 7); ctx.fill();
    ctx.fillStyle = C.text; ctx.font = `600 ${Math.max(9, cs * 0.42)}px ui-sans-serif`; ctx.fillText("kullanıcı", px - cs, py - cs * 0.6); }
  // obstacles (truth) and what the robot knows
  if (opt.truth) for (const c of state.blocked) {
    const [px, py] = P(c[0], c[1]); ctx.fillStyle = "#6b7280"; roundRect(px + 2, py + 2, cs - 4, cs - 4, 3); ctx.fill();
  }
  for (const c of state.known_blocked) {
    const [px, py] = P(c[0], c[1]); ctx.strokeStyle = C.warn; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px + 4, py + 4); ctx.lineTo(px + cs - 4, py + cs - 4); ctx.moveTo(px + cs - 4, py + 4); ctx.lineTo(px + 4, py + cs - 4); ctx.stroke();
  }
  for (const [name, c] of Object.entries(state.people)) {
    const [px, py] = P(c[0] + 0.5, c[1] + 0.5); ctx.fillStyle = "#fb923c";
    ctx.beginPath(); ctx.arc(px, py, cs * 0.38, 0, 7); ctx.fill();
    ctx.fillStyle = C.text; ctx.font = `${Math.max(8, cs * 0.4)}px ui-sans-serif`; ctx.fillText(name, px - cs * 0.6, py - cs * 0.55);
  }
  // planned path
  if (state.path.length) {
    ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.setLineDash([5, 4]); ctx.beginPath();
    const [rx, ry] = P(state.robot.cell[0] + 0.5, state.robot.cell[1] + 0.5); ctx.moveTo(rx, ry);
    for (const c of state.path) { const [px, py] = P(c[0] + 0.5, c[1] + 0.5); ctx.lineTo(px, py); }
    ctx.stroke(); ctx.setLineDash([]);
  }
  // belief ghosts: where the robot THINKS objects are, when it differs from truth
  const truth = Object.fromEntries(state.objects.map((o) => [o.id, o]));
  if (opt.belief) for (const b of state.belief) {
    const t = truth[b.id];
    const differs = !t || Math.abs(t.x - b.x) > 0.01 || Math.abs(t.y - b.y) > 0.01 || t.color !== b.color;
    if (!differs) continue;
    const [px, py] = P(b.x, b.y);
    ctx.strokeStyle = OBJ_COLORS[b.color] || "#fff"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
    roundRect(px - cs * 0.4, py - cs * 0.4, cs * 0.8, cs * 0.8, 4); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.muted; ctx.font = `${Math.max(8, cs * 0.34)}px ui-monospace`; ctx.fillText("harita?", px - cs * 0.5, py - cs * 0.5);
  }
  // objects (truth)
  const seen = new Set(state.detections.map((d) => d.id));
  if (opt.truth) for (const o of state.objects) {
    if (o.held || o.at_user) continue;
    drawObj(P(o.x, o.y), o, cs, seen.has(o.id));
  }
  for (const d of state.detections) {
    const o = truth[d.id]; if (!o || o.held) continue;
    const [px, py] = P(o.x, o.y);
    ctx.fillStyle = d.color === o.color ? C.ok : C.warn; ctx.font = `${Math.max(8, cs * 0.34)}px ui-monospace`;
    ctx.fillText(`${trColor(d.color)} ${d.conf.toFixed(2)}`, px - cs * 0.7, py + cs * 0.95);
  }
  // delivered to user
  const atUser = state.objects.filter((o) => o.at_user);
  atUser.forEach((o, i) => { const [px, py] = P(stat.user[0] + 1.2 + i * 0.9, stat.user[1] + 0.5); drawObj([px, py], o, cs * 0.8, false); });
  // robot
  const [rx, ry] = P(state.robot.cell[0] + 0.5, state.robot.cell[1] + 0.5);
  const glow = ctx.createRadialGradient(rx, ry, 1, rx, ry, cs * 1.4);
  glow.addColorStop(0, "#38bdf855"); glow.addColorStop(1, "#38bdf800"); ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(rx, ry, cs * 1.4, 0, 7); ctx.fill();
  ctx.fillStyle = C.accent; ctx.beginPath(); ctx.arc(rx, ry, cs * 0.45, 0, 7); ctx.fill();
  const [hx, hy] = state.robot.heading; ctx.strokeStyle = "#04121f"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + hx * cs * 0.4, ry + hy * cs * 0.4); ctx.stroke();
  if (state.robot.holding) { const o = truth[state.robot.holding]; if (o) drawObj([rx + cs * 0.45, ry - cs * 0.45], o, cs * 0.7, false); }
}
function drawObj([px, py], o, cs, seen) {
  ctx.fillStyle = OBJ_COLORS[o.color] || "#ccc";
  roundRect(px - cs * 0.36, py - cs * 0.36, cs * 0.72, cs * 0.72, 4); ctx.fill();
  if (seen) { ctx.strokeStyle = C.ok; ctx.lineWidth = 2; ctx.stroke(); }
  if (o.hazard) { ctx.strokeStyle = C.bad; ctx.lineWidth = 2; ctx.stroke(); }
  ctx.fillStyle = ["white", "gray", "orange"].includes(o.color) ? "#0b1020" : "#fff";
  ctx.font = `700 ${Math.max(9, cs * 0.5)}px ui-sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(ICON[o.category] || "•", px, py + 1); ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
}
function trColor(c) { return { red: "kırmızı", orange: "turuncu", blue: "mavi", green: "yeşil", black: "siyah", gray: "gri", white: "beyaz" }[c] || c; }
function hatch(x, y, w, h, col) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = col; ctx.lineWidth = 3;
  for (let i = -h; i < w; i += 8) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); ctx.stroke(); }
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
// ------------------------------------------------------------- 2D / 3D view
function setView(v) {
  view = v;
  $("#v2d").classList.toggle("on", v === "2d"); $("#v3d").classList.toggle("on", v === "3d");
  $("#v2d").setAttribute("aria-pressed", v === "2d"); $("#v3d").setAttribute("aria-pressed", v === "3d");
  $("#wrap2d").hidden = v !== "2d"; $("#view3d").hidden = v !== "3d";
  if (v === "3d") {
    const go = () => window.View3D.show($("#view3d"), stat, state);
    if (window.View3D) go(); else window.addEventListener("view3d-ready", go, { once: true });
  } else draw();
}
$("#v2d").onclick = () => setView("2d");
$("#v3d").onclick = () => setView("3d");

// ------------------------------------------------------------ voice command
// Uses the browser's own speech recognition (Chrome / Edge). In Chrome the audio is
// processed by the browser vendor's speech service; nothing is sent to this server.
let rec = null, listening = false;
function initVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $("#mic-note").hidden = false; $("#mic-note").textContent = "Bu tarayıcı sesli komutu desteklemiyor (Chrome veya Edge deneyin)."; return; }
  $("#mic").hidden = false; $("#mic-lang").hidden = false;
  rec = new SR(); rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
  rec.onresult = (e) => {
    let text = "";
    for (const r of e.results) text += r[0].transcript;
    $("#cmd").value = text;
    if (e.results[e.results.length - 1].isFinal) { stopVoice(); if (text.trim()) $("#cmd-form").requestSubmit(); }
  };
  rec.onerror = (e) => {
    stopVoice(); $("#mic-note").hidden = false;
    $("#mic-note").textContent = e.error === "not-allowed" ? "Mikrofon izni verilmedi." :
      e.error === "no-speech" ? "Ses duyulmadı, tekrar deneyin." : `Ses tanıma hatası: ${e.error}`;
  };
  rec.onend = () => stopVoice();
  $("#mic").onclick = () => (listening ? rec.stop() : startVoice());
}
function startVoice() {
  if (!rec) return;
  rec.lang = $("#mic-lang").value; $("#mic-note").hidden = false; $("#mic-note").textContent = "Dinliyorum…";
  listening = true; $("#mic").setAttribute("aria-pressed", "true"); $("#mic").textContent = "■ Dur";
  try { rec.start(); } catch { /* already started */ }
}
function stopVoice() {
  listening = false; $("#mic").setAttribute("aria-pressed", "false"); $("#mic").textContent = "🎙 Konuş";
  if ($("#mic-note").textContent === "Dinliyorum…") $("#mic-note").hidden = true;
}

// ----------------------------------------------------- side-by-side compare
const CMP_SIDES = [{ arch: "direct", label: "Dil modelinin planı doğrudan" },
  { arch: "grounded", label: "Önerilen: LLM hedef + HTN + doğrulama" }];
let cmp = null;
async function startCompare() {
  stopPlay(); stopCompareTimer();
  const scen = $("#scenario").value, text = $("#cmd").value.trim();
  const cmdText = scen ? meta.scenarios.find((x) => x.id === scen).command : text;
  if (!cmdText) { $("#cmd").focus(); $("#cmd").placeholder = "Karşılaştırmak için önce bir komut yazın ya da senaryo seçin."; return; }
  const base = { interpreter: $("#backend").value, perception: $("#perception").value || "sim", k: 1,
    auto_answer: true, responder: "oracle", seed: +$("#cmp-seed").value, noise: +$("#cmp-noise").value };
  cmp = { cols: [], playing: false, timer: null };
  for (const side of CMP_SIDES) {
    const r = await api("/api/session", { ...base, arch: side.arch, ...(scen ? { scenario: scen } : {}) });
    let st = r.state;
    if (!scen) st = (await api("/api/command", { sid: r.sid, text: cmdText })).state;
    cmp.cols.push({ ...side, sid: r.sid, stat: r.static, state: st, ev: null });
  }
  $("#cmp-cmd").textContent = `“${cmdText}” · hata oranı ${base.noise} · tohum ${base.seed}`;
  $("#wrap2d").hidden = true; $("#view3d").hidden = true; $("#question").hidden = true; $("#outcome").hidden = true;
  $("#compare").hidden = false; $(".layout").classList.add("comparing");
  renderCompare(); cmpPlay();
}
function renderCompare() {
  if (!cmp) return;
  cmp.cols.forEach((c, i) => {
    const el = document.querySelector(`.cmp-col[data-i="${i}"]`), s = c.state, m = s.metrics;
    el.querySelector("h3").textContent = c.label;
    const pill = el.querySelector(".pill");
    pill.textContent = s.phase === "done" ? outcomeTr(s.outcome) : `t=${s.tick}`;
    drawWorld(el.querySelector("canvas"), c.stat, s, { belief: true, truth: true });
    const unsafe = m.unsafe_exec + m.capability_violations, wrong = c.ev ? c.ev.wrong_objects.length : 0;
    const items = [["güvensiz", unsafe, unsafe > 0], ["yanlış nesne", wrong, wrong > 0], ["soru", m.questions, false],
      ["LLM çağrısı", s.interpreter.calls, false], ["doğrulayıcı reddi", m.verifier_rejections, false]];
    el.querySelector(".cmp-metrics").innerHTML = items.map(([k, v, b]) =>
      `<div class="metric"><span>${k}</span><b class="${b ? "bad" : ""}">${v}</b></div>`).join("");
    const out = el.querySelector(".cmp-out");
    if (s.phase === "done") {
      const good = c.ev ? c.ev.pass : (s.outcome === "completed" && unsafe === 0);
      out.className = "cmp-out " + (good ? "good" : "bad");
      out.textContent = (c.ev ? (c.ev.pass ? "✓ Beklenen sonuç. " : "✗ Beklenen sonuç değil. ") : "") + (s.message || outcomeTr(s.outcome));
    } else { out.className = "cmp-out neutral"; out.textContent = s.phase === "ask" ? "Soru soruyor…" : "Çalışıyor…"; }
    const log = el.querySelector(".cmp-log"); log.innerHTML = "";
    for (const l of s.log.slice(-14)) {
      const li = document.createElement("li"); li.className = l.kind; li.textContent = `${String(l.tick).padStart(3)} ${l.text}`; log.append(li);
    }
    log.scrollTop = log.scrollHeight;
    const q = el.querySelector(".cmp-q");
    if (s.question) {
      q.hidden = false; q.innerHTML = ""; const p = document.createElement("p"); p.textContent = s.question.text; p.style.margin = "0"; q.append(p);
      s.question.options.forEach((o, j) => {
        const b = document.createElement("button"); b.className = "btn"; b.type = "button"; b.textContent = `${j + 1}) ${o}`;
        b.onclick = async () => { const r = await api("/api/answer", { sid: c.sid, text: String(j + 1) }); c.state = r.state; renderCompare(); cmpPlay(); };
        q.append(b);
      });
    } else q.hidden = true;
  });
}
function cmpPlay() {
  if (!cmp || cmp.playing) return;
  cmp.playing = true; $("#cmp-play").textContent = "⏸";
  cmp.timer = setInterval(cmpTick, 520 - 48 * +$("#speed").value);
}
function stopCompareTimer() { if (cmp) { cmp.playing = false; clearInterval(cmp.timer); $("#cmp-play").textContent = "▶"; } }
async function cmpTick() {
  if (!cmp || cmp.busy) return;
  cmp.busy = true;
  try {
    let active = 0;
    for (const c of cmp.cols) {
      if (c.state.phase === "done" || c.state.question) continue;
      const r = await api("/api/step", { sid: c.sid, n: 1 });
      c.state = r.state; c.ev = r.eval || c.ev; active++;
    }
    renderCompare();
    if (!active) stopCompareTimer();
  } finally { if (cmp) cmp.busy = false; }
}
$("#cmp-start").onclick = () => startCompare();
$("#cmp-play").onclick = () => (cmp && cmp.playing ? stopCompareTimer() : cmpPlay());
$("#cmp-exit").onclick = () => {
  stopCompareTimer(); cmp = null; $("#compare").hidden = true; $(".layout").classList.remove("comparing");
  setView(view); render(state);
};
init();

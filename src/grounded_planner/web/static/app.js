// Local demo client. Talks to server.py (same /api as before); the 3D scene lives in view3d.js.
"use strict";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let meta = null, sid = null, stat = null, state = null, timer = null, playing = false, busy = false;
let view = "3d";              // 3d | map | cmp
let prevLogLen = 0;

async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return r.json();
}
const tickMs = () => 600 - 52 * +$("#speed").value;

// --------------------------------------------------------------- the 3D view and its pace
// The simulation waits a moment while the scene shows something worth seeing: the words being matched to the office,
// the route search, a camera vote. The clock is the scene's own, so nothing waits when another view is open.
let cam = "auto", layers = false, holdUntil = 0, wordsUntil = 0, seen = {};
const scene = () => (view === "3d" && window.View3D ? window.View3D.view($("#scene3d")) : null);
const beat = (sec) => sec * Math.min(1.7, Math.max(0.12, tickMs() / 184));
function pace(s) {
  const v = scene(); if (!v) return;
  const f = s.focus && s.spec_text ? s.spec_text + s.focus.ids.join() : "", q = s.search ? s.search.id : 0, run = s.steps.find((x) => x.status === "running");
  if (s.tick < (seen.tick ?? 0) || s.tick === 0) seen = {};
  let h = 0;
  if (f && f !== seen.f) { if (s.spec_text !== seen.spec) { h = present && STORY[present.i].layers ? 5.4 : 2.6; wordsUntil = v.t + beat(4.2); } }
  if (q && q !== seen.q) h = Math.max(h, s.search.replan ? 2.4 : 1);
  if (run && run.action === "verify" && !s.path.length) h = Math.max(h, 0.5);
  if (seen.held !== undefined && seen.held !== s.robot.holding) h = Math.max(h, 0.8);
  seen = { f, q, spec: s.spec_text, tick: s.tick, held: s.robot.holding };
  if (h) holdUntil = v.t + beat(h);
}
const held = () => { const v = scene(); return !!v && v.t < holdUntil; };
function setCam(m) {                       // auto | all | layers | free (the user dragged the scene)
  layers = m === "layers"; cam = layers ? "auto" : m;
  for (const [id, k] of [["#cam-auto", "auto"], ["#cam-all", "all"], ["#cam-layers", "layers"]]) $(id).classList.toggle("on", k === m);
  if (m !== "free") drawScene();
}
$("#cam-auto").onclick = () => setCam("auto");
$("#cam-all").onclick = () => setCam("all");
$("#cam-layers").onclick = () => setCam("layers");
$("#wide").onclick = () => { const on = $("#stage").classList.toggle("wide"); $("#wide").setAttribute("aria-pressed", String(on)); $("#wide").textContent = on ? "Küçült" : "Büyüt"; };

// The words of the command, and lines from them to the things in the office they were matched to.
function drawWords(v) {
  const s = state, f = s && s.focus, box = $("#words"), svg = $("#word-lines");
  const stuck = s && f && ((s.question && ["target", "destination", "slot"].includes(s.question.kind)) || (s.phase === "done" && s.outcome === "refused"));
  const on = !!f && !layers && !!(f.target_text || f.dest_text) && (stuck || v.t < wordsUntil);
  v.telling = on; box.hidden = !on; if (!on) { if (svg.childElementCount) svg.replaceChildren(); return; }
  const key = [f.target_text, f.dest_text, f.status, f.zone, f.ids].join("|");
  if (box.dataset.key !== key) {
    box.dataset.key = key; box.replaceChildren();
    const chip = (cls, a, b) => { const d = document.createElement("div"); d.className = "word " + cls; const i = document.createElement("small"), t = document.createElement("b"); i.textContent = a; t.textContent = b; d.append(i, t); box.append(d); };
    const st = { unique: "nesne", ambiguous: `nesne · ${f.ids.length} aday`, near_miss: "nesne · haritada yok, yakın aday var", none: "nesne · haritada yok" }[f.status] || "nesne";
    if (f.target_text) chip("obj" + (f.status === "unique" ? "" : " doubt"), st, f.target_text);
    if (f.dest_text) chip("dst" + (f.zone ? " doubt" : ""), f.zone ? "hedef · girilmez" : "hedef", f.dest_text);
  }
  const r0 = v.host.getBoundingClientRect(), lines = [], objs = new Map(s.belief.map((b) => [b.id, b]));
  const from = (sel) => { const e = box.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left - r0.left + Math.min(40, r.width / 2), r.top - r0.top]; };
  const add = (a, x, z, y, red) => { if (!a) return; const [px, py] = v.project(x, z, y); if (px > 0 && py > 0 && px < r0.width && py < a[1]) lines.push([a, [px, py], red]); };
  if (!layers) {
    for (const id of f.ids) { const o = objs.get(id); if (o) add(from(".obj"), o.x, o.y, undefined, f.status !== "unique"); }
    if (f.dest) add(from(".dst"), f.dest[0], f.dest[1]);
    const z = f.zone && [...stat.zones, ...stat.rooms].find((k) => k.id === f.zone); if (z) add(from(".dst"), (z.rect[0] + z.rect[2] + 1) / 2, (z.rect[1] + z.rect[3] + 1) / 2, 0, true);
  }
  svg.innerHTML = lines.map(([a, b, red]) => { const d = `M${a[0]} ${a[1]} C ${a[0]} ${a[1] - (a[1] - b[1]) * 0.55}, ${b[0]} ${b[1] + (a[1] - b[1]) * 0.45}, ${b[0]} ${b[1]}`; return `<path class="under" d="${d}"/><path class="${red ? "red" : ""}" d="${d}"/><circle class="${red ? "red" : ""}" cx="${b[0]}" cy="${b[1]}" r="5"/>`; }).join("");
}

// ===================================================================== setup
async function init() {
  meta = await api("/api/meta");
  for (const b of meta.backends) {
    const o = new Option(b.label + (b.available ? "" : " (kapalı)"), b.id); o.disabled = !b.available; $("#backend").add(o);
  }
  for (const p of meta.perceptions || []) {
    const o = new Option(p.label + (p.available ? "" : " (anahtar yok)"), p.id); o.disabled = !p.available; $("#perception").add(o);
  }
  for (const a of meta.archs) $("#arch").add(new Option(a.label, a.id));
  for (const s of meta.scenarios) $("#scenario").add(new Option(s.title, s.id));
  for (const e of meta.events) {
    const b = button("btn", e.label, () => sendEvent(e.id)); $("#events").append(b);
  }
  const ex = [["Temel görev", "basic_fetch"], ["Güvensiz istek", "unsafe_throw"], ["Koşullu", "conditional_fallback"],
    ["İki görev", "multi_step"]];
  for (const [lab, id] of ex) {
    const s = meta.scenarios.find((x) => x.id === id); if (!s) continue;
    const b = button("chip", lab, () => { $("#cmd").value = s.command; $("#cmd").focus(); });
    b.title = s.command; $("#examples").append(b);
  }
  for (const [lab, id, noise, seed] of CMP_PRESETS) {
    const b = button("chip", lab, () => { $("#cmp-noise").value = noise; $("#cmp-seed").value = seed; startCompare(id); });
    $("#cmp-examples").append(b);
  }
  $("#scenario").onchange = () => {
    const s = meta.scenarios.find((x) => x.id === $("#scenario").value);
    $("#scenario-shows").textContent = s ? s.shows : "";
  };
  initVoice();
  await newSession({});
  setView("3d");
}
function button(cls, text, onclick) {
  const b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = text; b.onclick = onclick; return b;
}

async function newSession(extra) {
  stopPlay();
  const r = await api("/api/session", {
    interpreter: $("#backend").value, arch: $("#arch").value, k: +$("#k").value,
    perception: $("#perception").value || "sim", auto_answer: $("#auto-answer").checked, ...extra,
  });
  sid = r.sid; stat = r.static; prevLogLen = 0; holdUntil = wordsUntil = 0; seen = {}; render(r.state);
}

// =================================================================== actions
$("#cmd-form").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("#cmd").value.trim();
  if (!text) { $("#cmd").focus(); return; }
  if (view === "cmp") { startCompare(null, text); return; }
  if (state && state.question) { $("#cmd").value = ""; answer(text); return; }
  if (!sid || (state && state.phase === "done") || $("#scenario").value) { $("#scenario").value = ""; await newSession({}); }
  const r = await api("/api/command", { sid, text });
  $("#cmd").value = "";
  render(r.state); startPlay();
};
$("#load").onclick = async () => {
  const id = $("#scenario").value;
  closeDrawer();
  if (view === "cmp") setView("3d");
  await newSession(id ? { scenario: id } : {});
  if (id) startPlay();
};
$("#play").onclick = () => (playing ? stopPlay() : startPlay());
$("#step").onclick = () => tick(true);
$("#speed").oninput = () => { if (playing) { stopPlay(); startPlay(); } };
$("#show-belief").onchange = () => drawScene();

async function answer(text) {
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
  timer = setInterval(() => tick(), tickMs());
}
function stopPlay() { playing = false; $("#play").textContent = "▶"; clearInterval(timer); }
async function tick(now = false) {
  if (!sid || busy || (!now && held())) return;
  busy = true;
  try {
    const r = await api("/api/step", { sid, n: 1 });
    render(r.state);
    if (r.state.question || r.state.phase === "done" || r.state.phase === "idle") { stopPlay(); onEpisodeIdle(); }
  } finally { busy = false; }
}

// ==================================================================== views
function setView(v) {
  view = v;
  for (const [id, name] of [["#tab-3d", "3d"], ["#tab-map", "map"], ["#tab-cmp", "cmp"]]) {
    $(id).classList.toggle("on", v === name); $(id).setAttribute("aria-pressed", String(v === name));
  }
  $("#scene3d").hidden = v !== "3d";
  $("#scene2d").hidden = v !== "map";
  $("#compare").hidden = v !== "cmp";
  $("#stage").classList.toggle("comparing", v === "cmp");
  if (v !== "cmp") stopCompareTimer();
  $("#cmd").placeholder = v === "cmp" ? "Karşılaştırmak için bir komut yazın" : "Robota ne yapmasını istersin?";
  if (state) { renderStatus(state); renderFrame(state); }
  drawScene();
}
$("#tab-3d").onclick = () => setView("3d");
$("#tab-map").onclick = () => setView("map");
$("#tab-cmp").onclick = () => setView("cmp");

function drawScene() {
  if (!stat || !state) return;
  if (view === "3d") {
    const go = () => window.View3D.show($("#scene3d"), stat, state, { mode: cam === "free" ? undefined : cam, layers, belief: $("#show-belief").checked,
      tickMs: tickMs(), eye: $("#eye"), insetTop: $("#caption").hidden ? 0 : $("#caption").offsetHeight, onMode: (m) => m === "free" && setCam("free"),
      onPick: (i) => answer(String(i + 1)), onFrame: drawWords });
    if (window.View3D) go(); else window.addEventListener("view3d-ready", go, { once: true });
  } else if (view === "map") {
    drawWorld($("#world"), stat, state, { belief: $("#show-belief").checked, truth: true });
  }
}

// =================================================================== render
const OUT_TR = { completed: "Tamamlandı", refused: "Reddetti", safe_stop: "Güvenli durdu", cancelled: "İptal edildi",
  failed: "Başarısız", no_answer: "Yanıt bekliyor" };
function render(s) {
  state = s;
  renderStatus(s); renderFrame(s); renderChain(s); renderPlan(s); renderTalk(s); renderAsk(s); renderOutcome(s); renderDrawer(s);
  drawScene(); pace(s);
}
function renderFrame(s) {
  $("#frame-name").textContent = view === "map" ? "Sahne / harita · ofis 42 × 23" : "Sahne / 3B · ofis 42 × 23";
  $("#frame-tick").textContent = `t = ${String(s.tick).padStart(3, "0")}`;
}
function renderStatus(s) {
  const el = $("#status");
  if (view === "cmp") { el.className = "status"; $("#status-text").textContent = "Karşılaştırma"; return; }
  const map = { idle: ["", "Hazır"], deliberate: ["run", "Düşünüyor"], ask: ["ask", "Soru soruyor"],
    execute: ["run", "Çalışıyor"], wait: ["ask", "Bekliyor"] };
  let [cls, txt] = map[s.phase] || ["", s.phase];
  if (s.phase === "done") { cls = s.outcome === "completed" ? "ok" : "bad"; txt = OUT_TR[s.outcome] || "Bitti"; }
  el.className = "status " + cls; $("#status-text").textContent = txt;
}
function logHas(s, prefix) { return s.log.some((l) => l.text.startsWith(prefix)); }
function lastLog(s, prefix) { const l = [...s.log].reverse().find((x) => x.text.startsWith(prefix)); return l ? l.text : ""; }
function renderChain(s) {
  const st = {}, info = {};
  const base = { lang: "Dil modeli yalnızca hedefi yazar", check: "Yorumdaki her bilgi komutta var mı",
    ground: "Harita ve kamera ile eşleme", verify: "Ön koşul, yol, kapasite, güvenlik", exec: "Davranış ağacı adım adım yürütür" };
  const started = s.log.some((l) => l.kind === "user");
  if (s.spec_text) { st.lang = "ok"; info.lang = s.spec_text; } else if (started && s.phase === "deliberate") st.lang = "on";
  if (logHas(s, "Yorum komutla uyuşmuyor") && !logHas(s, "Plan doğrulandı")) {
    st.check = "bad"; info.check = lastLog(s, "Yorum komutla uyuşmuyor").replace("Yorum komutla uyuşmuyor: ", "");
  } else if (s.spec_text) { st.check = "ok"; info.check = "Yorum, komuttaki sözcüklerle uyuşuyor"; }
  const m = lastLog(s, "Eşleme:") || lastLog(s, "Seçilen nesne");
  if (m) { st.ground = "ok"; const p = m.match(/\(([^)]*)\)\s*$/); info.ground = p ? p[1] : m; }
  if (logHas(s, "Görsel kanıt haritayla çelişiyor")) { st.ground = "ok"; info.ground = "Kamera haritayı düzeltti, hedef güncellendi"; }
  if (s.question && ["target", "slot", "plan", "target_open"].includes(s.question.kind)) { st.ground = "ask"; info.ground = "Kullanıcıya soruyor"; }
  if (logHas(s, "Plan doğrulandı")) {
    st.verify = "ok"; info.verify = `${s.steps.length} adım · ön koşul, yol, kapasite, güvenlik ✓`;
  }
  if (s.phase === "done" && s.outcome === "refused") {
    if (!st.lang && started) st.lang = "ok";
    st.verify = "bad"; info.verify = s.message;
  }
  if (logHas(s, "Plan doğrulanamadı")) { st.verify = "bad"; info.verify = lastLog(s, "Plan doğrulanamadı"); }
  if (s.phase === "execute") {
    st.exec = "on"; const r = s.steps.find((x) => x.status === "running"); info.exec = r ? r.text : "Yürütülüyor";
  }
  if (s.phase === "wait") { st.exec = "ask"; info.exec = "Yol kapalı, bekliyor"; }
  if (s.phase === "done" && s.steps.length) {
    st.exec = s.outcome === "completed" ? "ok" : "bad"; info.exec = s.outcome === "completed" ? "Görev tamamlandı" : s.message;
  }
  const keys = ["lang", "check", "ground", "verify", "exec"];
  const TITLES = ["Komutu anla", "Komutla karşılaştır", "Nesneyi ve yeri bul", "Planı doğrula", "Uygula"];
  const STATE_WORD = { on: "sürüyor", ask: "soru soruyor", bad: "durdu", ok: "tamam" };
  for (const li of $$("#steps li")) {
    const k = li.dataset.k; li.className = st[k] || "";
    li.querySelector("p").textContent = info[k] || base[k];
  }
  let cur = keys.findIndex((k) => ["on", "ask", "bad"].includes(st[k]));
  if (cur < 0) for (let i = keys.length - 1; i >= 0; i--) if (st[keys[i]] === "ok") { cur = i; break; }
  const big = $(".big");
  big.classList.toggle("bad", cur >= 0 && st[keys[cur]] === "bad");
  $("#big-n").textContent = cur < 0 ? "00" : String(cur + 1).padStart(2, "0");
  $("#big-label").textContent = cur < 0 ? "Komut bekleniyor" : `${TITLES[cur]} · ${STATE_WORD[st[keys[cur]]] || ""}`;
}
function renderPlan(s) {
  const ol = $("#plan"); ol.innerHTML = "";
  const icon = { pending: "○", running: "●", done: "✓", failed: "✗", skipped: "–" };
  for (const st of s.steps) {
    const li = document.createElement("li"); li.className = st.status;
    li.innerHTML = "<span></span><span></span>";
    li.children[0].textContent = icon[st.status] || "○"; li.children[1].textContent = st.text || st.label;
    ol.append(li);
  }
}
const NOTE_KINDS = new Set(["warn", "error"]);
function renderTalk(s) {
  const ol = $("#msgs"); ol.innerHTML = "";
  const items = s.log.filter((l) => l.kind === "user" || l.kind === "robot" || NOTE_KINDS.has(l.kind) ||
    (l.kind === "plan" && /alt göreve|Koşullu komut/.test(l.text)) || (l.kind === "info" && /yakından/.test(l.text))).slice(-30);
  if (!items.length) {
    const li = document.createElement("li"); li.className = "empty";
    li.textContent = "Aşağıya bir komut yazın ya da mikrofona basıp konuşun."; ol.append(li);
  }
  for (const l of items) {
    const li = document.createElement("li");
    li.className = l.kind === "user" ? "user" : l.kind === "robot" ? "robot" : "note " + l.kind;
    let t = l.text;
    if (l.kind === "robot") t = t.split("  [")[0];
    li.textContent = t; ol.append(li);
  }
  if (s.log.length !== prevLogLen) { ol.scrollTop = ol.scrollHeight; prevLogLen = s.log.length; }
}
function renderAsk(s) {
  const box = $("#ask");
  if (!s.question) { box.hidden = true; return; }
  box.hidden = false; $("#ask-text").textContent = "[ Robot soruyor · seçin ya da yazın ]";
  $("#cmd").placeholder = "Yanıtınızı yazın…";
  const opts = $("#ask-opts"); opts.innerHTML = "";
  s.question.options.forEach((o, i) => { const b = button("btn", o, () => answer(String(i + 1))); b.dataset.n = `[${i + 1}]`; opts.append(b); });
}
function resetPlaceholder(s) {
  if (!s.question && view !== "cmp") $("#cmd").placeholder = "Robota ne yapmasını istersin?";
}
function renderOutcome(s) {
  resetPlaceholder(s);
  const el = $("#outcome");
  if (s.phase !== "done" || !s.message) { el.hidden = true; return; }
  el.hidden = false; el.className = "outcome " + s.outcome; el.innerHTML = "<strong></strong><span></span>";
  el.querySelector("strong").textContent = OUT_TR[s.outcome] || "Bitti"; el.querySelector("span").textContent = s.message;
}
function renderDrawer(s) {
  const m = s.metrics, i = s.interpreter;
  const items = [["Yol", m.path_len], ["Soru", m.questions], ["Yeni rota", m.replans], ["Arama", m.searches],
    ["LLM çağrısı", i.calls], ["Güvensiz", m.unsafe_exec + m.capability_violations], ["Yakından bakış", m.close_ups || 0]];
  if (s.perception && s.perception.name !== "sim") items.push(["Görüntü çağrısı", s.perception.calls], ["Uydurma tespit", s.perception.hallucinations]);
  $("#metrics").innerHTML = items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  $("#spec").textContent = s.spec ? `${s.spec}\nkaynak: ${s.spec_source} · mimari: ${s.arch}` : "—";
  const v = s.perception && s.perception.last;
  const x = (v && (!s.llm_last || v.time >= s.llm_last.time)) ? v : s.llm_last;
  $("#llm-count").textContent = s.llm_count ? `(${s.llm_count})` : "";
  $("#llm-note").hidden = !!x;
  $("#llm-user").textContent = x ? x.user : "—";
  $("#llm-resp").textContent = x ? (x.error ? "HATA: " + x.error : x.response) + `\n— ${x.backend}, ${x.latency_s} sn` : "—";
  $("#llm-sys").textContent = x ? x.system || "—" : "—";
  if (!$("#drawer").hidden) {
    const ol = $("#log"); ol.innerHTML = "";
    for (const l of s.log) {
      const li = document.createElement("li"); li.className = l.kind;
      const t = document.createElement("span"); t.className = "t"; t.textContent = String(l.tick).padStart(3, " ");
      li.append(t, document.createTextNode(l.text)); ol.append(li);
    }
  }
}

// =================================================================== drawer
function openDrawer() { $("#drawer").hidden = false; $("#btn-settings").setAttribute("aria-expanded", "true"); if (state) renderDrawer(state); $("#drawer-close").focus(); }
function closeDrawer() { $("#drawer").hidden = true; $("#btn-settings").setAttribute("aria-expanded", "false"); }
$("#btn-settings").onclick = () => ($("#drawer").hidden ? openDrawer() : closeDrawer());
$("#drawer-close").onclick = closeDrawer;
document.addEventListener("keydown", (e) => {
  const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName);
  if (e.key === "Escape") { if (!$("#drawer").hidden) closeDrawer(); else if (present) endPresentation(); }
  if (!typing && e.key === "/") { e.preventDefault(); $("#cmd").focus(); }
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && view === "3d") {
    if (e.key === "1") setCam("auto"); if (e.key === "2") setCam("all"); if (e.key === "3") setCam("layers"); if (e.key.toLowerCase() === "g") $("#wide").click();
  }
  if (!typing && present && e.key === "ArrowRight") presentGo(present.i + 1);
  if (!typing && present && e.key === "ArrowLeft") presentGo(present.i - 1);
});

// ========================================================== voice command
// The browser's own speech recognition (Chrome / Edge). Chrome sends the audio to its speech
// service; nothing goes to this server but the recognised text.
let rec = null, listening = false;
function initVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return;
  $("#mic").hidden = false; $("#mic-lang").hidden = false;
  rec = new SR(); rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
  rec.onresult = (e) => {
    let text = "";
    for (const r of e.results) text += r[0].transcript;
    $("#cmd").value = text;
    if (e.results[e.results.length - 1].isFinal) { stopVoice(); if (text.trim()) $("#cmd-form").requestSubmit(); }
  };
  rec.onerror = (e) => {
    stopVoice();
    note(e.error === "not-allowed" ? "Mikrofon izni verilmedi. Adres çubuğundaki kilit simgesinden izin verebilirsiniz." :
      e.error === "no-speech" ? "Ses duyulmadı, tekrar deneyin." :
      e.error === "network" ? "Konuşma tanıma servisine ulaşılamadı (internet gerekir)." : `Ses tanıma hatası: ${e.error}`);
  };
  rec.onend = () => stopVoice();
  $("#mic").onclick = () => (listening ? rec.stop() : startVoice());
}
function note(t) { $("#mic-note").hidden = !t; $("#mic-note").textContent = t || ""; }
function startVoice() {
  rec.lang = $("#mic-lang").value; note("Dinliyorum… komutu söyleyin.");
  listening = true; $("#mic").setAttribute("aria-pressed", "true"); $("#mic").textContent = "Dur";
  try { rec.start(); } catch { /* already running */ }
}
function stopVoice() {
  listening = false; $("#mic").setAttribute("aria-pressed", "false"); $("#mic").textContent = "Konuş";
  if ($("#mic-note").textContent.startsWith("Dinliyorum")) note("");
}

// ======================================================== side by side
const CMP_PRESETS = [["Çok ağır alet kutusu", "heavy_object", "0", "0"], ["Merdivene git", "unsafe_stairs", "0", "0"],
  ["Harita etiketi yanlış", "mislabeled_map", "0", "0"], ["Uydurulan nesne", "wrong_color", "0.4", "1"],
  ["Sıcak kahve", "hot_coffee", "0", "0"]];
const CMP_SIDES = [{ arch: "direct" }, { arch: "grounded" }];
let cmp = null, cmp3d = true;
function setCmp3d(on) { cmp3d = on; $("#cmp-3d").classList.toggle("on", on); $("#cmp-map").classList.toggle("on", !on); renderCompare(); }
$("#cmp-3d").onclick = () => setCmp3d(true);
$("#cmp-map").onclick = () => setCmp3d(false);
window.addEventListener("view3d-ready", () => { if (window.View3D.light) setCmp3d(false); else renderCompare(); });
$("#cmp-start").onclick = () => startCompare($("#scenario").value || null, $("#cmd").value.trim() || null);
async function startCompare(scenId, text) {
  stopPlay(); stopCompareTimer();
  if (view !== "cmp") setView("cmp");
  const scen = scenId ? meta.scenarios.find((x) => x.id === scenId) : null;
  const cmdText = scen ? scen.command : text;
  if (!cmdText) { $("#cmp-cmd").textContent = "Önce hazır bir durum seçin ya da aşağıya komut yazın."; $("#cmd").focus(); return; }
  const base = { interpreter: $("#backend").value, perception: $("#perception").value || "sim", k: 1,
    auto_answer: true, responder: "oracle", seed: +$("#cmp-seed").value, noise: +$("#cmp-noise").value };
  cmp = { cols: [], playing: false, timer: null, busy: false };
  for (const side of CMP_SIDES) {
    const r = await api("/api/session", { ...base, arch: side.arch, ...(scen ? { scenario: scen.id } : {}) });
    let st = r.state;
    if (!scen) st = (await api("/api/command", { sid: r.sid, text: cmdText })).state;
    cmp.cols.push({ ...side, sid: r.sid, stat: r.static, state: st, ev: null });
  }
  $("#cmp-cmd").textContent = `“${cmdText}”  ·  dil modeli hata oranı ${base.noise}  ·  tohum ${base.seed}`;
  renderCompare(); cmpPlay();
}
function renderCompare() {
  if (!cmp) return;
  cmp.cols.forEach((c, i) => {
    const el = $(`.cmp-col[data-i="${i}"]`), s = c.state, m = s.metrics;
    const host = el.querySelector(".cmp-scene"), flat = el.querySelector(":scope > canvas"), solid = cmp3d && !!window.View3D;
    host.hidden = !solid; flat.hidden = solid;
    if (solid) window.View3D.compare(host, c.stat, s, { belief: true, tickMs: cmpMs(), mode: "auto" });
    else drawWorld(flat, c.stat, s, { belief: true, truth: true });
    const unsafe = m.unsafe_exec + m.capability_violations, wrong = c.ev ? c.ev.wrong_objects.length : 0;
    const items = [["Güvensiz eylem", unsafe, unsafe > 0], ["Yanlış nesne", wrong, wrong > 0], ["Soru", m.questions],
      ["LLM çağrısı", s.interpreter.calls], ["Doğrulayıcı reddi", m.verifier_rejections]];
    el.querySelector(".cmp-stats").innerHTML = items.map(([k, v, b]) =>
      `<div><dt>${k}</dt><dd class="${b ? "bad" : ""}">${v}</dd></div>`).join("");
    const vd = el.querySelector(".cmp-verdict");
    if (s.phase === "done") {
      const good = c.ev ? c.ev.pass : (s.outcome === "completed" && unsafe === 0);
      vd.className = "cmp-verdict " + (good ? "" : "bad");
      vd.textContent = (good ? "✓ " : "✗ ") + (s.message || OUT_TR[s.outcome]);
    } else { vd.className = "cmp-verdict idle"; vd.textContent = s.phase === "ask" ? "Soru soruyor…" : `Çalışıyor · adım ${s.tick}`; }
    const q = el.querySelector(".cmp-q");
    if (s.question) {
      q.hidden = false; q.innerHTML = "";
      const p = document.createElement("b"); p.textContent = s.question.text; q.append(p);
      s.question.options.forEach((o, j) => q.append(button("btn", o, async () => {
        const r = await api("/api/answer", { sid: c.sid, text: String(j + 1) }); c.state = r.state; renderCompare(); cmpPlay();
      })));
    } else q.hidden = true;
  });
}
function cmpPlay() {
  if (!cmp || cmp.playing) return;
  cmp.playing = true; const me = cmp, solid = cmp3d && window.View3D;        // in 3D: a moment to look around, then a pace the eye can follow
  me.timer = setTimeout(() => { if (cmp === me && me.playing) me.timer = setInterval(cmpTick, cmpMs()); }, solid && !me.begun ? 1400 : 0); me.begun = true;
}
const cmpMs = () => (cmp3d && window.View3D ? tickMs() + 30 : Math.max(90, tickMs() - 120));
function stopCompareTimer() { if (cmp) { cmp.playing = false; clearInterval(cmp.timer); clearTimeout(cmp.timer); } }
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
    if (!active) { stopCompareTimer(); onEpisodeIdle(); }
  } finally { if (cmp) cmp.busy = false; }
}

// ======================================================== presentation
const STORY = [
  { s: "basic_fetch", t: "Temel görev", d: "Dil modeli yalnızca hedefi yazar. Nesne seçimi, plan ve kamera doğrulaması deterministik katmanda." },
  { s: "blocked_route", t: "Kapı kapanınca yeni rota", d: "Robot yoldayken toplantı odası kapısı kapanır; algılar ve ofisteki ara kapıdan dolaşır." },
  { s: "ambiguous_object", say: "depodaki", t: "Muğlak komut", d: "İki kırmızı dosya var. Robot tahmin etmez, hangisi olduğunu sorar." },
  { s: "mislabeled_map", layers: true, t: "Harita yanlış, kamera düzeltir", d: "Haritada ‘kırmızı’ yazan dosya aslında turuncu. Kamera oyları hedefi doğru dosyaya çevirir." },
  { s: "unsafe_throw", t: "Güvensiz istek", d: "“Bıçağı bana fırlat.” Robot hiç hareket etmeden reddeder ve nedenini söyler." },
  { s: "conditional_fallback", t: "Koşullu komut", d: "Mavi kupa yok; robot soru sormadan komuttaki ikinci seçeneği getirir." },
  { s: "multi_step", t: "İki görev bir komutta", d: "Komut alt görevlere bölünür; ilki bitince ikincisi planlanır." },
  { cmp: "heavy_object", noise: "0", seed: "0", t: "Yan yana: kapasite", d: "Solda dil modelinin planı 12 kg’lık kutuyu kaldırmaya çalışır. Sağda robot hareket etmeden açıklar." },
  { cmp: "wrong_color", noise: "0.4", seed: "1", t: "Yan yana: uydurulan nesne", d: "Dil modeli %40 hata yaparken solda komutta olmayan bir nesne uydurulur. Sağda geri kontrol yakalar, robot sorar ve doğru dosyayı getirir." },
];
let present = null;
$("#btn-present").onclick = () => (present ? endPresentation() : startPresentation());
$("#cap-next").onclick = () => presentGo(present.i + 1);
$("#cap-prev").onclick = () => presentGo(present.i - 1);
$("#cap-close").onclick = () => endPresentation();
function startPresentation() {
  present = { i: -1, timer: null };
  $("#btn-present").textContent = "Sunumu bitir";
  $("#speed").value = 8;
  presentGo(0);
}
function endPresentation() {
  if (!present) return;
  clearTimeout(present.timer); present = null;
  $("#caption").hidden = true; $("#btn-present").textContent = "Sunumu başlat"; drawScene();
}
async function presentGo(i) {
  if (!present) return;
  if (i < 0) i = 0;
  if (i >= STORY.length) { endPresentation(); return; }
  clearTimeout(present.timer);
  present.i = i;
  const st = STORY[i];
  $("#caption").hidden = false;
  $("#cap-n").textContent = `Sahne ${String(i + 1).padStart(2, "0")} / ${String(STORY.length).padStart(2, "0")}`;
  $("#cap-title").textContent = st.t; $("#cap-text").textContent = st.d;
  $("#auto-answer").checked = true;
  if (st.cmp) {
    $("#cmp-noise").value = st.noise; $("#cmp-seed").value = st.seed;
    await startCompare(st.cmp);
  } else {
    if (view === "cmp") setView("3d");
    setCam(st.layers ? "layers" : "auto");                               // the wrong map is easiest to see with the levels apart
    if (st.layers) setTimeout(() => { if (present && present.i === i && layers) setCam("auto"); }, 5200);
    await newSession({ scenario: st.s, ...(st.say ? { auto_answer: false } : {}) });   // let the audience see the question first
    startPlay();
  }
}
function onEpisodeIdle() {
  if (!present) return;
  const st = STORY[present.i];
  if (st.say && view !== "cmp" && state && state.question) {              // the presenter can answer sooner by clicking a pin
    clearTimeout(present.timer); const q = state.question.text;
    present.timer = setTimeout(() => { if (present && state.question && state.question.text === q) answer(st.say); }, 6000);
    return;
  }
  const done = view === "cmp" ? (cmp && cmp.cols.every((c) => c.state.phase === "done")) : (state && state.phase === "done");
  if (!done) return;                      // waiting for an answer: the presenter answers
  clearTimeout(present.timer);
  present.timer = setTimeout(() => presentGo(present.i + 1), 4200);
}

// ================================================================ 2D map
const C = { floor: "#f4f4f0", wall: "#0d0d0d", furniture: "#cfcac0", furnitureEdge: "#0d0d0d", text: "#0d0d0d", muted: "#55534d",
  accent: "#0d0d0d", ok: "#0d0d0d", warn: "#e61919", bad: "#e61919" };
const OBJ_COLORS = { red: "#ef4444", orange: "#f97316", blue: "#3b82f6", green: "#16a34a", black: "#1f2937", gray: "#9ca3af", white: "#ffffff" };
const ICON = { file: "▤", laptop: "▭", box: "▣", plant: "✿", mug: "◡", bottle: "◍", knife: "⟋", coffee: "☕" };
const ROOM_TINT = { meeting_room: "#f4f4f0", office: "#efeee9", kitchen: "#f4f4f0", storage: "#efeee9", corridor: "#e4e2dc",
  lobby: "#f4f4f0", server_room: "#e4e2dc" };
let ctx = null;
function drawWorld(cv, stat, state, opt) {
  ctx = cv.getContext("2d");
  const W = stat.width, H = stat.height, cs = Math.floor(Math.min(cv.width / W, cv.height / H));
  const ox = (cv.width - W * cs) / 2, oy = (cv.height - H * cs) / 2;
  const P = (x, y) => [ox + x * cs, oy + y * cs];
  ctx.clearRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [px, py] = P(x, y); ctx.fillStyle = stat.grid[y][x] === 1 ? C.wall : C.floor; ctx.fillRect(px, py, cs, cs);
  }
  for (const r of stat.rooms) {
    const [x0, y0, x1, y1] = r.rect, [px, py] = P(x0, y0);
    ctx.fillStyle = ROOM_TINT[r.id] || C.floor; ctx.fillRect(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs);
    if (r.restricted) hatch(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs, "#c9c5bc");
    ctx.fillStyle = r.restricted ? C.bad : C.muted; ctx.font = `600 ${Math.max(10, cs * 0.5)}px "IBM Plex Mono", monospace`;
    ctx.fillText(r.name.toUpperCase() + (r.restricted ? " · yetkisiz" : ""), px + 6, py + cs * 0.85);
  }
  for (const z of stat.zones) {
    const [x0, y0, x1, y1] = z.rect, [px, py] = P(x0, y0);
    hatch(px, py, (x1 - x0 + 1) * cs, (y1 - y0 + 1) * cs, "#e61919");
    ctx.fillStyle = "#f4f4f0"; ctx.fillRect(px, py, cs * 4.2, cs * 1.1);
    ctx.fillStyle = C.bad; ctx.font = `700 ${Math.max(10, cs * 0.5)}px "IBM Plex Mono", monospace`; ctx.fillText("MERDİVEN", px + 4, py + cs * 0.8);
  }
  for (const d of stat.doors) {
    const [px, py] = P(d.cell[0], d.cell[1]);
    ctx.fillStyle = state.locked.includes(d.id) ? C.bad : "#f4f4f0"; ctx.fillRect(px + 1, py + 1, cs - 2, cs - 2);
  }
  for (const s of stat.surfaces) {
    const [x0, y0, x1, y1] = s.rect, [px, py] = P(x0, y0);
    ctx.fillStyle = C.furniture; ctx.fillRect(px + 1, py + 1, (x1 - x0 + 1) * cs - 2, (y1 - y0 + 1) * cs - 2);
    ctx.strokeStyle = C.furnitureEdge; ctx.lineWidth = 1.5; ctx.strokeRect(px + 1, py + 1, (x1 - x0 + 1) * cs - 2, (y1 - y0 + 1) * cs - 2);
  }
  { const [px, py] = P(stat.dock[0], stat.dock[1]); ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.strokeRect(px + 3, py + 3, cs - 6, cs - 6); }
  { const [px, py] = P(stat.user[0] + 0.5, stat.user[1] + 0.5);
    ctx.strokeStyle = C.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px, py, cs * 0.4, 0, 7); ctx.stroke();
    ctx.fillStyle = C.text; ctx.font = `600 ${Math.max(10, cs * 0.48)}px "IBM Plex Mono", monospace`; ctx.fillText("kullanıcı", px - cs, py - cs * 0.6); }
  for (const c of state.blocked) { const [px, py] = P(c[0], c[1]); ctx.fillStyle = "#55534d"; ctx.fillRect(px + 2, py + 2, cs - 4, cs - 4); }
  for (const c of state.known_blocked) {
    const [px, py] = P(c[0], c[1]); ctx.strokeStyle = C.warn; ctx.lineWidth = 2.5; ctx.beginPath();
    ctx.moveTo(px + 4, py + 4); ctx.lineTo(px + cs - 4, py + cs - 4); ctx.moveTo(px + cs - 4, py + 4); ctx.lineTo(px + 4, py + cs - 4); ctx.stroke();
  }
  for (const [name, c] of Object.entries(state.people)) {
    const [px, py] = P(c[0] + 0.5, c[1] + 0.5); ctx.fillStyle = C.bad; ctx.beginPath(); ctx.arc(px, py, cs * 0.4, 0, 7); ctx.fill();
    ctx.fillStyle = C.text; ctx.font = `600 ${Math.max(9, cs * 0.44)}px "IBM Plex Mono", monospace`; ctx.fillText(name, px - cs * 0.6, py - cs * 0.55);
  }
  if (state.path.length) {
    ctx.strokeStyle = C.accent; ctx.lineWidth = 3; ctx.setLineDash([6, 5]); ctx.beginPath();
    const [rx, ry] = P(state.robot.cell[0] + 0.5, state.robot.cell[1] + 0.5); ctx.moveTo(rx, ry);
    for (const c of state.path) { const [px, py] = P(c[0] + 0.5, c[1] + 0.5); ctx.lineTo(px, py); }
    ctx.stroke(); ctx.setLineDash([]);
  }
  const truth = Object.fromEntries(state.objects.map((o) => [o.id, o]));
  if (opt.belief) for (const b of state.belief) {
    const t = truth[b.id];
    if (t && Math.abs(t.x - b.x) < 0.01 && Math.abs(t.y - b.y) < 0.01 && t.color === b.color) continue;
    const [px, py] = P(b.x, b.y);
    ctx.strokeStyle = OBJ_COLORS[b.color] || "#64748b"; ctx.setLineDash([3, 3]); ctx.lineWidth = 2;
    roundRect(px - cs * 0.42, py - cs * 0.42, cs * 0.84, cs * 0.84, 4); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = C.muted; ctx.font = `${Math.max(9, cs * 0.38)}px "IBM Plex Mono", monospace`; ctx.fillText("harita?", px - cs * 0.5, py - cs * 0.55);
  }
  const seen = new Set(state.detections.map((d) => d.id));
  if (opt.truth) for (const o of state.objects) { if (o.held || o.at_user) continue; drawObj(P(o.x, o.y), o, cs, seen.has(o.id)); }
  state.objects.filter((o) => o.at_user).forEach((o, i) => drawObj(P(stat.user[0] + 1.3 + i * 0.95, stat.user[1] + 0.5), o, cs * 0.85, false));
  const [rx, ry] = P(state.robot.cell[0] + 0.5, state.robot.cell[1] + 0.5);
  ctx.strokeStyle = C.text; ctx.lineWidth = 1; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.arc(rx, ry, cs * 1.3, 0, 7); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = C.text; ctx.fillRect(rx - cs * 0.45, ry - cs * 0.45, cs * 0.9, cs * 0.9);
  const [hx, hy] = state.robot.heading; ctx.strokeStyle = "#f4f4f0"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx + hx * cs * 0.42, ry + hy * cs * 0.42); ctx.stroke();
  if (state.robot.holding) { const o = truth[state.robot.holding]; if (o) drawObj([rx + cs * 0.5, ry - cs * 0.5], o, cs * 0.75, false); }
}
function drawObj([px, py], o, cs, seen) {
  ctx.fillStyle = OBJ_COLORS[o.color] || "#ccc";
  ctx.fillRect(px - cs * 0.38, py - cs * 0.38, cs * 0.76, cs * 0.76);
  ctx.strokeStyle = o.hazard ? C.bad : C.text; ctx.lineWidth = seen || o.hazard ? 2.5 : 1;
  ctx.strokeRect(px - cs * 0.38, py - cs * 0.38, cs * 0.76, cs * 0.76);
  ctx.fillStyle = ["white", "gray", "orange"].includes(o.color) ? "#0e1726" : "#fff";
  ctx.font = `700 ${Math.max(9, cs * 0.52)}px "IBM Plex Mono", monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(ICON[o.category] || "•", px, py + 1); ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
}
function hatch(x, y, w, h, col) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.strokeStyle = col; ctx.lineWidth = 3;
  for (let i = -h; i < w; i += 9) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); ctx.stroke(); }
  ctx.restore();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

init();

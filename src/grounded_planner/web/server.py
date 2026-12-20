"""Local web demo (http://localhost:8765). Standard library only, works offline.

The browser asks the server to advance the simulation one tick at a time, so
the person presenting can type commands, answer the robot's questions and
change the world (close a door, move an object) while the robot works.
"""
from __future__ import annotations

import argparse
import json
import os
import threading
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from ..agent import ARCHS, AgentConfig
from ..dialogue import InteractiveResponder, Responder
from ..episode import Episode, load_scenarios
from ..interpreter.http_llm import OllamaInterpreter, load_dotenv, make_interpreter

STATIC = Path(__file__).parent / "static"

PRESET_EVENTS = {
    "close_meeting_door": {"label": "Toplantı odası kapısını kapat", "event": {"type": "block_door", "door": "meeting_door"}},
    "close_inner_door": {"label": "Ofis–toplantı ara kapısını kapat", "event": {"type": "block_door", "door": "meeting_office_door"}},
    "cart_corridor": {"label": "Koridora yük arabası koy", "event": {"type": "block_cells", "cells": [[26, 9], [26, 10], [26, 11]]}},
    "person_corridor": {"label": "Koridorda biri dursun", "event": {"type": "person", "id": "Ayşe", "cell": [12, 10]}},
    "move_red_file": {"label": "Kırmızı dosyayı lobiye taşı", "event": {"type": "move_object", "object": "red_file", "to": ["reception", "r1"]}},
    "clear": {"label": "Tüm engelleri kaldır", "event": {"type": "clear"}},
}


class HybridResponder(Responder):
    """Scripted answers first (if auto mode), then wait for the person in the browser."""

    def __init__(self, answers: list[str], auto: bool):
        self.answers = list(answers) if auto else []
        self.interactive = True

    def answer(self, q, agent):
        return self.answers.pop(0) if self.answers else None


class State:
    def __init__(self):
        self.sessions: dict[str, Episode] = {}
        self.lock = threading.Lock()
        self.scenarios = {s.id: s for s in load_scenarios()}


STATE = State()


def backends() -> list[dict]:
    import os
    load_dotenv()
    out = [{"id": "rule_based", "label": "Kural tabanlı (çevrimdışı)", "available": True}]
    out.append({"id": "ollama", "label": f"Ollama yerel model ({os.environ.get('OLLAMA_MODEL', 'qwen2.5:3b')})",
                "available": OllamaInterpreter().available()})
    out.append({"id": "gemini", "label": f"Gemini ({os.environ.get('GEMINI_MODEL', 'gemini-flash-latest')})",
                "available": bool(os.environ.get("GEMINI_API_KEY"))})
    try:
        import anthropic  # noqa: F401
        has_anthropic = True
    except ImportError:
        has_anthropic = False
    out.append({"id": "claude", "label": "Claude (Anthropic API)",
                "available": has_anthropic and bool(os.environ.get("ANTHROPIC_API_KEY"))})
    out.append({"id": "replay", "label": "Kayıtlı LLM yanıtları (çevrimdışı test)", "available": True})
    return out


def new_session(body: dict) -> tuple[str, Episode]:
    sc = STATE.scenarios.get(body.get("scenario") or "")
    try:
        interp = make_interpreter(body.get("interpreter", "rule_based"))
    except Exception as e:  # missing key etc. -> offline parser, but say so
        interp = make_interpreter("rule_based")
        interp_note = f"Seçilen dil modeli açılamadı ({e}); kural tabanlı yorumlayıcı kullanılıyor."
    else:
        interp_note = ""
    noise = float(body.get("noise", 0) or 0)
    if noise > 0:  # fault injection for the side-by-side comparison (same seed on both sides)
        import random
        from ..interpreter.noisy import NoisyInterpreter
        interp = NoisyInterpreter(interp, min(noise, 0.9), random.Random(int(body.get("seed", 0)) + 77))
    arch = body.get("arch", "grounded")
    cfg = AgentConfig(arch=arch if arch in ARCHS else "grounded",
                      self_consistency_k=int(body.get("k", 1)))
    if sc and body.get("responder") == "oracle":
        from ..dialogue import OracleUser
        responder = OracleUser(sc.truth())     # a simulated user who knows what the scenario wants
    else:
        responder = HybridResponder(sc.answers if sc else [], bool(body.get("auto_answer", True))) if sc \
            else InteractiveResponder()
    perception = body.get("perception", "sim")
    ep = Episode(sc, interpreter=interp, config=cfg, seed=int(body.get("seed", 0)), responder=responder,
                 perception=perception if perception in ("sim", "gemini") else "sim")
    if interp_note:
        ep.agent.say("warn", interp_note)
    if not sc and body.get("command"):
        ep.command(body["command"])
    sid = uuid.uuid4().hex[:10]
    STATE.sessions[sid] = ep
    return sid, ep


def apply_event(ep: Episode, ev: dict) -> None:
    if ev.get("type") == "clear":
        ep.world.dynamic_blocked.clear()
        ep.world.people.clear()
        ep.agent.say("warn", "Ortam değişti: tüm engeller kaldırıldı")
        return
    ep.inject(ev)


class Handler(BaseHTTPRequestHandler):
    server_version = "GroundedPlanner/0.1"

    def log_message(self, fmt, *args):  # quiet console
        pass

    def _json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False, default=list).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _body(self) -> dict:
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode("utf-8")) if n else {}

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/meta":
            return self._json({
                "backends": backends(),
                "archs": [{"id": "grounded", "label": "Önerilen: LLM hedef + HTN + doğrulama"},
                          {"id": "direct_verified", "label": "LLM plan + doğrulayıcı + onarım"},
                          {"id": "direct", "label": "Taban çizgisi: LLM planı doğrudan"}],
                "perceptions": [{"id": "sim", "label": "Benzetim algılayıcı (çevrimdışı)", "available": True},
                                {"id": "gemini", "label": "Gemini görüntü modeli (kamera karesi)",
                                 "available": bool(os.environ.get("GEMINI_API_KEY"))}],
                "scenarios": [{"id": s.id, "title": s.title, "command": s.command, "shows": s.shows}
                              for s in STATE.scenarios.values()],
                "events": [{"id": k, "label": v["label"]} for k, v in PRESET_EVENTS.items()],
            })
        if path in ("/", "/index.html"):
            path = "/index.html"
        f = (STATIC / path.lstrip("/")).resolve()
        if STATIC.resolve() not in f.parents or not f.is_file():
            self.send_error(404)
            return
        ctype = {".html": "text/html", ".js": "application/javascript", ".css": "text/css",
                 ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2",
                 ".txt": "text/plain"}.get(f.suffix, "application/octet-stream")
        data = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text") or "javascript" in ctype else ""))
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = self.path.split("?")[0]
        try:
            body = self._body()
        except ValueError:
            return self._json({"error": "bad json"}, 400)
        with STATE.lock:
            if path == "/api/session":
                sid, ep = new_session(body)
                return self._json({"sid": sid, "static": ep.static_view(), "state": ep.snapshot()})
            ep = STATE.sessions.get(body.get("sid", ""))
            if ep is None:
                return self._json({"error": "oturum bulunamadı"}, 404)
            if path == "/api/step":
                for _ in range(max(1, min(int(body.get("n", 1)), 50))):
                    ep.step()
                    if ep.done or ep.waiting_for_user:
                        break
            elif path == "/api/command":
                text = (body.get("text") or "").strip()
                if text:
                    ep.max_ticks = ep.tick + 600
                    ep.command(text)
            elif path == "/api/answer":
                ep.answer((body.get("text") or "").strip())
            elif path == "/api/event":
                key = body.get("event")
                if key in PRESET_EVENTS:
                    apply_event(ep, dict(PRESET_EVENTS[key]["event"]))
            else:
                return self._json({"error": "unknown endpoint"}, 404)
            ev = None
            if ep.done and ep.scenario is not None:
                r = ep.evaluate()
                ev = {"pass": r["pass"], "reasons": r["fail_reasons"], "wrong_objects": r["wrong_objects_moved"]}
            return self._json({"state": ep.snapshot(), "done": ep.done, "eval": ev})


def main(argv=None):
    ap = argparse.ArgumentParser(description="Yerel web demosu")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args(argv)
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}"
    print(f"Demo hazır: {url}  (durdurmak için Ctrl+C)")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nKapatıldı.")


if __name__ == "__main__":
    main()

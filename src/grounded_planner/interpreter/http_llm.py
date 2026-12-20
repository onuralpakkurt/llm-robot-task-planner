"""Gemini (Google AI Studio) and Ollama (local) backends over plain HTTP.

No extra Python package is needed: both are called with ``urllib`` from the
standard library. Both ask the model for JSON that follows the same schema as
the Claude backend; the answer is parsed into a :class:`TaskSpec`. If a call
fails (no key, no network, model not pulled, bad JSON), :class:`Agent` falls
back to the rule-based interpreter so a live demo never stops.

Gemini   key: ``GEMINI_API_KEY`` (put it in ``.env``, never commit it)
         model: ``GEMINI_MODEL`` (default ``gemini-flash-latest``, available on the free tier)
Ollama   host: ``OLLAMA_HOST`` (default ``http://localhost:11434``)
         model: ``OLLAMA_MODEL`` (default ``qwen2.5:3b``)
"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from pathlib import Path

from .base import Interpreter
from .claude import SYSTEM_DIRECT, SYSTEM_GOAL, ClaudeInterpreter, spec_schema
from .spec import TaskSpec


def load_dotenv(path: str | Path | None = None) -> None:
    """Minimal .env reader (KEY=VALUE lines); existing environment wins."""
    p = Path(path) if path else Path(__file__).resolve().parents[3] / ".env"
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _extract_json(text: str) -> dict:
    text = text.strip()
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("model did not return JSON")
    return json.loads(m.group(0))


def _normalise(d: dict, with_plan: bool) -> dict:
    d.setdefault("intent", "unsupported")
    for k in ("unsafe_terms", "missing"):
        d[k] = list(d.get(k) or [])
    d.setdefault("confidence", 0.5)
    d.setdefault("replaces_current", False)
    if with_plan:
        d["plan"] = [{k: v for k, v in s.items() if v is not None} for s in (d.get("plan") or [])]
    return d


SCHEMA_HINT = "Answer with ONE JSON object and nothing else. JSON schema:\n"


class _HTTPInterpreter(Interpreter):
    def _post(self, url: str, body: dict, headers: dict, timeout: float) -> dict:
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"),
                                     headers={"Content-Type": "application/json", **headers}, method="POST")
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))

    def _complete(self, system: str, user: str) -> str:  # pragma: no cover - interface
        raise NotImplementedError

    def _run(self, system: str, text: str, context, scene, with_plan: bool) -> TaskSpec:
        sys_prompt = system + "\n" + SCHEMA_HINT + json.dumps(spec_schema(with_plan))
        user = ClaudeInterpreter._user_message(text, context, scene)
        t0 = time.time()
        try:
            out = self._complete(sys_prompt, user)
        except Exception as e:
            self.record(sys_prompt, user, "", time.time() - t0, error=f"{type(e).__name__}: {e}")
            raise
        self.calls += 1
        self.latency_s += time.time() - t0
        self.record(sys_prompt, user, out, time.time() - t0)
        d = _normalise(_extract_json(out), with_plan)
        d["raw"], d["source"] = text, self.name
        return TaskSpec.from_dict(d)

    def interpret(self, text: str, context: dict | None = None) -> TaskSpec:
        return self._run(SYSTEM_GOAL, text, context, None, with_plan=False)

    def plan_direct(self, text: str, scene: list[dict], context: dict | None = None) -> TaskSpec:
        return self._run(SYSTEM_DIRECT, text, context, scene, with_plan=True)


class GeminiInterpreter(_HTTPInterpreter):
    name = "gemini"
    URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    def __init__(self, model: str | None = None, api_key: str | None = None, timeout: float = 30.0):
        super().__init__()
        load_dotenv()
        self.model = model or os.environ.get("GEMINI_MODEL", "gemini-flash-latest")
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "")
        self.timeout = timeout
        if not self.api_key:
            raise RuntimeError("GEMINI_API_KEY bulunamadı (.env dosyasına ekleyin)")

    def _complete(self, system: str, user: str) -> str:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": user}]}],
            "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
        }
        resp = self._post(self.URL.format(model=self.model), body, {"x-goog-api-key": self.api_key}, self.timeout)
        usage = resp.get("usageMetadata", {})
        self.tokens_in += usage.get("promptTokenCount", 0) or 0
        self.tokens_out += usage.get("candidatesTokenCount", 0) or 0
        cands = resp.get("candidates") or []
        if not cands:
            raise RuntimeError(f"Gemini boş yanıt döndü: {resp.get('promptFeedback')}")
        return "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []))


class OllamaInterpreter(_HTTPInterpreter):
    name = "ollama"

    def __init__(self, model: str | None = None, host: str | None = None, timeout: float = 120.0):
        super().__init__()
        load_dotenv()
        self.model = model or os.environ.get("OLLAMA_MODEL", "qwen2.5:3b")
        self.host = (host or os.environ.get("OLLAMA_HOST", "http://localhost:11434")).rstrip("/")
        self.timeout = timeout

    def _complete(self, system: str, user: str) -> str:
        body = {"model": self.model, "stream": False, "format": "json", "options": {"temperature": 0},
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
        resp = self._post(self.host + "/api/chat", body, {}, self.timeout)
        self.tokens_in += resp.get("prompt_eval_count", 0) or 0
        self.tokens_out += resp.get("eval_count", 0) or 0
        return resp.get("message", {}).get("content", "")

    def available(self) -> bool:
        try:
            with urllib.request.urlopen(self.host + "/api/tags", timeout=2) as r:
                tags = json.loads(r.read().decode("utf-8"))
            return any(m.get("name", "").startswith(self.model.split(":")[0]) for m in tags.get("models", []))
        except (urllib.error.URLError, OSError, ValueError):
            return False


class ReplayInterpreter(_HTTPInterpreter):
    """Plays back recorded raw model answers (offline tests of parsing and repair).

    ``responses`` maps a command to a list of raw texts; each call for that
    command returns the next text (so a broken first answer followed by a
    repaired one can be replayed). The bundled file
    ``simulation/llm_replays.yaml`` holds hand-written, realistic answers,
    including deliberately broken ones; they are not outputs of a real model.
    """
    name = "replay"

    def __init__(self, responses: dict[str, list[str]] | None = None, path: str | Path | None = None):
        super().__init__()
        if responses is None:
            import yaml
            p = Path(path) if path else Path(__file__).resolve().parents[3] / "simulation" / "llm_replays.yaml"
            responses = {r["command"]: r["responses"] for r in yaml.safe_load(p.read_text(encoding="utf-8"))["replays"]}
        self.responses = {k: list(v) for k, v in responses.items()}
        self._current = ""

    def _run(self, system, text, context, scene, with_plan):
        self._current = text
        return super()._run(system, text, context, scene, with_plan)

    def _complete(self, system: str, user: str) -> str:
        q = self.responses.get(self._current)
        if not q:
            raise KeyError(f"kayıtlı yanıt yok: {self._current!r}")
        return q.pop(0) if len(q) > 1 else q[0]


def make_interpreter(name: str) -> Interpreter:
    """Factory used by the CLI and the web UI."""
    from .rule_based import RuleBasedInterpreter
    name = (name or "rule_based").lower()
    if name in ("rule", "rule_based", "rules"):
        return RuleBasedInterpreter()
    if name == "gemini":
        return GeminiInterpreter()
    if name == "ollama":
        return OllamaInterpreter()
    if name == "claude":
        return ClaudeInterpreter()
    if name == "replay":
        return ReplayInterpreter()
    raise ValueError(f"unknown interpreter '{name}' (rule_based | gemini | ollama | claude)")

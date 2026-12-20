"""Gemini (Google AI Studio) and Ollama (local) backends over plain HTTP.

No extra Python package is needed: both are called with ``urllib`` from the
standard library. Both ask the model for JSON that follows the same schema as
the Claude backend; the answer is parsed into a :class:`TaskSpec`. If a call
fails (no key, no network, model not pulled, bad JSON), :class:`Agent` falls
back to the rule-based interpreter so a live demo never stops.

Gemini   key: ``GEMINI_API_KEY`` (put it in ``.env``, never commit it)
         model: ``GEMINI_MODEL`` (default ``gemini-flash-latest``, available on the free tier)
         free-tier limits: calls are spaced by ``GEMINI_MIN_INTERVAL_S`` (default 4 s) and a
         "too many requests" (429) or "overloaded" (503) answer is retried after the delay the
         server asks for (at most ``GEMINI_MAX_WAIT_S``, default 30 s, in total)
Ollama   host: ``OLLAMA_HOST`` (default ``http://localhost:11434``)
         model: ``OLLAMA_MODEL`` (default ``qwen2.5:3b``)
"""
from __future__ import annotations

import json
import os
import re
import threading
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

_GEMINI_LOCK = threading.Lock()
_GEMINI_LAST = [0.0]          # time of the last Gemini request, shared by the language and vision calls


def _retry_delay(err: urllib.error.HTTPError, attempt: int) -> float:
    """Seconds to wait before retrying: Retry-After header, Gemini's retryDelay, else 2, 4, 8 ..."""
    ra = err.headers.get("Retry-After") if err.headers else None
    if ra:
        try:
            return float(ra)
        except ValueError:
            pass
    try:
        body = json.loads(err.read().decode("utf-8") or "{}")
        for d in body.get("error", {}).get("details", []):
            if "retryDelay" in d:
                return float(str(d["retryDelay"]).rstrip("s"))
    except Exception:
        pass
    return 2.0 * (2 ** attempt)


def gemini_post(url: str, body: dict, api_key: str, timeout: float, sleep=time.sleep, clock=time.monotonic) -> dict:
    """POST to the Gemini API with free-tier manners: spacing between calls and retry on 429 / 503."""
    min_gap = float(os.environ.get("GEMINI_MIN_INTERVAL_S", "4"))
    max_wait = float(os.environ.get("GEMINI_MAX_WAIT_S", "30"))
    waited = 0.0
    attempt = 0
    while True:
        with _GEMINI_LOCK:
            gap = _GEMINI_LAST[0] + min_gap - clock()
            if gap > 0:
                sleep(gap)
            _GEMINI_LAST[0] = clock()
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json", "x-goog-api-key": api_key})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 503) or attempt >= 4:
                raise
            delay = _retry_delay(e, attempt)
            if waited + delay > max_wait:
                raise RuntimeError(f"Gemini kota/yoğunluk sınırı ({e.code}); {waited + delay:.0f} sn beklemek "
                                   f"gerekirdi, sınır {max_wait:.0f} sn") from e
            sleep(delay)
            waited += delay
            attempt += 1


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

    def _post(self, url: str, body: dict, headers: dict, timeout: float) -> dict:
        return gemini_post(url, body, headers["x-goog-api-key"], timeout)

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

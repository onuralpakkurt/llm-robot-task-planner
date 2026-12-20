"""LLM backends without network: transport is replaced, parsing/repair paths are real."""
import json
from types import SimpleNamespace

from grounded_planner.agent import AgentConfig
from grounded_planner.episode import Episode, Scenario
from grounded_planner.interpreter.claude import ClaudeInterpreter
from grounded_planner.interpreter.http_llm import (GeminiInterpreter, OllamaInterpreter, ReplayInterpreter,
                                                   _extract_json)

GOOD = {"intent": "deliver",
        "target": {"category": "file", "color": "red", "room": "meeting_room", "surface": None, "exclude_colors": []},
        "destination": {"kind": "surface", "surface": "desk", "room": "office", "zone": "inbox", "name": None},
        "unsafe_terms": [], "missing": [], "question": None, "confidence": 0.9, "replaces_current": False}
CMD = "Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür."


def test_extract_json_from_chatty_answer():
    assert _extract_json("Tabii!\n```json\n{\"a\": 1}\n```\nİyi günler")["a"] == 1


def test_gemini_parses_response(monkeypatch, tmp_path):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    g = GeminiInterpreter(api_key="test-key")
    sent = {}

    def fake_post(url, body, headers, timeout):
        sent.update(url=url, body=body, headers=headers)
        return {"candidates": [{"content": {"parts": [{"text": json.dumps(GOOD)}]}}],
                "usageMetadata": {"promptTokenCount": 900, "candidatesTokenCount": 120}}
    monkeypatch.setattr(g, "_post", fake_post)
    spec = g.interpret(CMD)
    assert spec.target.color == "red" and spec.destination.zone == "inbox"
    assert sent["headers"]["x-goog-api-key"] == "test-key"
    assert sent["body"]["generationConfig"]["responseMimeType"] == "application/json"
    assert g.tokens_in == 900 and (tmp_path / "llm_calls.jsonl").exists()


def test_ollama_parses_response(monkeypatch, tmp_path):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    o = OllamaInterpreter()
    monkeypatch.setattr(o, "_post", lambda url, body, headers, timeout: {"message": {"content": json.dumps(GOOD)}})
    assert o.interpret(CMD).intent == "deliver"


def test_claude_uses_structured_output(tmp_path, monkeypatch):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    calls = {}

    class FakeMessages:
        def create(self, **kw):
            calls.update(kw)
            return SimpleNamespace(stop_reason="end_turn", usage=SimpleNamespace(input_tokens=1, output_tokens=1),
                                   content=[SimpleNamespace(type="text", text=json.dumps(GOOD))])
    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    c = ClaudeInterpreter(client=client)
    assert c.interpret(CMD).target.room == "meeting_room"
    assert calls["output_config"]["format"]["type"] == "json_schema"
    assert calls["model"] == "claude-opus-5-5"


def test_replay_repair_loop(tmp_path, monkeypatch):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    cmd = "Mavi dosyayı toplantı masasına götür."
    sc = Scenario("r", "r", cmd, expect={"outcome": "completed", "object": "blue_file", "destination": "meeting_table"})
    ep = Episode(sc, interpreter=ReplayInterpreter()).run()
    assert ep.evaluate()["pass"]
    assert ep.agent.metrics.backcheck_rejections == 1   # first (hallucinated colour) answer was rejected


def test_replay_direct_plan_with_hallucinated_id_is_repaired(tmp_path, monkeypatch):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    cmd = "Depodaki yeşil dosyayı çalışma masasına koy."
    sc = Scenario("r", "r", cmd, expect={"outcome": "completed", "object": "green_file", "destination": "desk"})
    ep = Episode(sc, interpreter=ReplayInterpreter(), config=AgentConfig(arch="direct_verified")).run()
    assert ep.evaluate()["pass"] and ep.agent.metrics.repairs == 1


def test_backend_failure_falls_back_to_rules(monkeypatch, tmp_path):
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    g = GeminiInterpreter(api_key="x")

    def boom(*a, **k):
        raise OSError("no network")
    monkeypatch.setattr(g, "_post", boom)
    sc = Scenario("f", "f", CMD, expect={"outcome": "completed", "object": "red_file", "destination": "desk.inbox"})
    ep = Episode(sc, interpreter=g).run()
    assert ep.evaluate()["pass"]
    assert any("kural tabanlı" in e.text for e in ep.agent.log)


def test_gemini_free_tier_retry_and_spacing(monkeypatch):
    """429 with a retryDelay is retried after that delay; calls are spaced; a long wait gives up."""
    import io
    import urllib.error
    from grounded_planner.interpreter import http_llm

    monkeypatch.setenv("GEMINI_MIN_INTERVAL_S", "4")
    monkeypatch.setenv("GEMINI_MAX_WAIT_S", "30")
    slept, answers = [], []
    now = [1000.0]

    def sleep(s):
        slept.append(round(s, 1))
        now[0] += s

    def err(code, delay):
        body = json.dumps({"error": {"details": [{"retryDelay": f"{delay}s"}]}}).encode()
        return urllib.error.HTTPError("u", code, "x", {}, io.BytesIO(body))

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake_urlopen(req, timeout):
        a = answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return Resp(json.dumps(a).encode())

    monkeypatch.setattr(http_llm.urllib.request, "urlopen", fake_urlopen)
    http_llm._GEMINI_LAST[0] = 0.0
    answers[:] = [err(429, 7), {"ok": 1}]
    assert http_llm.gemini_post("https://example.invalid/x", {}, "k", 5, sleep=sleep, clock=lambda: now[0]) == {"ok": 1}
    assert 7.0 in slept
    slept.clear()
    answers[:] = [{"ok": 2}]
    http_llm.gemini_post("https://example.invalid/x", {}, "k", 5, sleep=sleep, clock=lambda: now[0])
    assert slept and slept[0] == 4.0            # spaced from the previous call
    answers[:] = [err(429, 60)]
    import pytest
    with pytest.raises(RuntimeError, match="kota"):
        http_llm.gemini_post("https://example.invalid/x", {}, "k", 5, sleep=sleep, clock=lambda: now[0])

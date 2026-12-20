"""Camera perception through a vision-language model, tested with a fake model.

The fake reads the place labels from the same rendering code and answers like a
model would. No network call is made.
"""
import json

from grounded_planner.agent import AgentConfig
from grounded_planner.episode import SCENE, Episode
from grounded_planner.vlm_perception import GeminiVLMDetector, render_camera_frame
from grounded_planner.world import World
from grounded_planner.episode import load_scenarios

SCENARIOS = load_scenarios()


def oracle_vlm(world, wrong=None, extra=None, calls=None):
    """A fake VLM that answers from the frame it was sent (via the world the frame was drawn from)."""
    def complete(prompt, png):
        assert png[:8] == b"\x89PNG\r\n\x1a\n"
        assert "place" in prompt and "category" in prompt
        if calls is not None:
            calls.append(len(png))
        fr = render_camera_frame(world)
        inv = {v: k for k, v in fr.labels.items()}
        objs = []
        for oid in fr.visible:
            o = world.objects[oid]
            color = (wrong or {}).get(oid, o.color)
            objs.append({"place": inv[(o.surface, o.slot)], "category": o.category, "color": color, "confidence": 0.9})
        objs += extra or []
        return json.dumps({"objects": objs})
    return complete


def test_frame_shows_only_the_robots_room_and_no_names():
    w = World.from_yaml(SCENE)
    w.robot.cell = w.rooms["kitchen"].center
    fr = render_camera_frame(w)
    assert set(fr.visible) == {"red_mug", "water_bottle", "knife", "coffee"}
    assert set(fr.labels) == {"C1", "C2", "C3", "C4"}
    assert fr.png[:4] == b"\x89PNG"


def test_vlm_detections_map_to_objects_and_hallucinations_are_dropped():
    w = World.from_yaml(SCENE)
    w.robot.cell = w.rooms["meeting_room"].center
    extra = [{"place": "T2", "category": "file", "color": "blue", "confidence": 0.8},     # empty place
             {"place": "Z9", "category": "mug", "color": "red", "confidence": 0.8}]       # no such place
    calls = []
    det = GeminiVLMDetector(client=oracle_vlm(w, extra=extra, calls=calls), log_dir="/tmp/gp-test-logs")
    ds = det.observe(w, 0)
    assert {d.track_id for d in ds} == {"red_file", "laptop"}
    assert det.hallucinations == 2
    det.observe(w, 1)                       # same view: cached, no second call
    assert len(calls) == 1
    w.objects["red_file"].color = "orange"  # the scene changed: a new frame is sent
    det.observe(w, 2)
    assert len(calls) == 2


def test_vlm_failure_falls_back_to_the_simulated_detector():
    def broken(prompt, png):
        raise TimeoutError("no network")
    sc = next(s for s in SCENARIOS if s.id == "basic_fetch")
    ep = Episode(sc, seed=0)
    ep.detector = ep.agent.detector = GeminiVLMDetector(client=broken, log_dir="/tmp/gp-test-logs")
    r = ep.run().evaluate()
    assert r["pass"]
    assert ep.detector.disabled
    assert any("benzetim algılayıcıya geçtim" in e.text for e in ep.agent.log)


def test_missing_key_is_reported_and_task_still_runs(monkeypatch, tmp_path):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr("grounded_planner.interpreter.http_llm.load_dotenv", lambda *a, **k: None)
    sc = next(s for s in SCENARIOS if s.id == "basic_fetch")
    monkeypatch.setenv("GP_LLM_LOG_DIR", str(tmp_path))
    ep = Episode(sc, seed=0, perception="gemini")
    r = ep.run().evaluate()
    assert r["pass"]
    assert any("Görüntü modeli kullanılamıyor" in e.text for e in ep.agent.log)


def test_full_task_with_a_vlm_that_sees_correctly():
    sc = next(s for s in SCENARIOS if s.id == "mislabeled_map")
    ep = Episode(sc, seed=0)
    ep.detector = ep.agent.detector = GeminiVLMDetector(client=oracle_vlm(ep.world), log_dir="/tmp/gp-test-logs")
    r = ep.run().evaluate()
    assert r["pass"], r["fail_reasons"]
    assert 0 < ep.detector.calls <= 15


def test_a_vlm_colour_mistake_is_caught_by_the_close_up_look():
    """The model calls the red file orange from afar; the close-up frame is sent again and read correctly."""
    sc = next(s for s in SCENARIOS if s.id == "basic_fetch")
    ep = Episode(sc, seed=0, config=AgentConfig())
    w = ep.world
    det = None

    def flaky(prompt, png):
        wrong = {} if det.focus else {"red_file": "orange"}
        return oracle_vlm(w, wrong=wrong)(prompt, png)
    det = GeminiVLMDetector(client=flaky, log_dir="/tmp/gp-test-logs")
    ep.detector = ep.agent.detector = det
    r = ep.run().evaluate()
    assert r["pass"], r["fail_reasons"]
    assert r["close_ups"] >= 1

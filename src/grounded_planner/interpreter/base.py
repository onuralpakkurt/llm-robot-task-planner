"""Interpreter interface and the end-to-end (direct) plan template.

Two ways of using a language model are compared in this project:

* **goal mode** (proposed): the model returns only a :class:`TaskSpec`
  (what the user wants). Object ids, order of actions and feasibility are
  decided by deterministic code.
* **direct mode** (baseline, close to SayCan/ProgPrompt-style end-to-end
  planning): the model sees the object list and returns the primitive plan
  itself. :meth:`Interpreter.plan_direct` gives this behaviour for the
  rule-based parser; the Claude backend asks the model for the plan.
"""
from __future__ import annotations

from abc import ABC, abstractmethod

from .spec import TaskSpec

SURFACE_BY_CATEGORY = {"table": "meeting_table", "desk": "desk", "counter": "counter", "shelf": "shelf"}


class Interpreter(ABC):
    name = "base"

    def __init__(self) -> None:
        self.calls = 0
        self.tokens_in = 0
        self.tokens_out = 0
        self.latency_s = 0.0
        self.transcript: list[dict] = []     # every prompt/response pair, for inspection

    def record(self, system: str, user: str, response: str, latency: float, error: str = "") -> None:
        import json
        import os
        import time
        entry = {"time": time.strftime("%Y-%m-%d %H:%M:%S"), "backend": self.name, "system": system,
                 "user": user, "response": response, "latency_s": round(latency, 3), "error": error}
        self.transcript.append(entry)
        log_dir = os.environ.get("GP_LLM_LOG_DIR", "logs")
        try:
            os.makedirs(log_dir, exist_ok=True)
            with open(os.path.join(log_dir, "llm_calls.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps(entry, ensure_ascii=False) + "\n")
        except OSError:
            pass

    @abstractmethod
    def interpret(self, text: str, context: dict | None = None) -> TaskSpec:
        """Turn a command (optionally with dialogue context) into a TaskSpec."""

    def plan_direct(self, text: str, scene: list[dict], context: dict | None = None) -> TaskSpec:
        """End-to-end baseline: spec + a primitive plan written against the object list.

        Mimics how an LLM planner that is shown the scene typically behaves:
        it picks the first object that fits the words and writes a fixed
        template. It does not check weights, ambiguity or reachability.
        """
        spec = self.interpret(text, context)
        spec.plan = template_plan(spec, scene)
        return spec


def match_scene(spec: TaskSpec, scene: list[dict]) -> list[dict]:
    t = spec.target
    if t is None:
        return []
    out = []
    for o in scene:
        if t.category and o["category"] != t.category:
            continue
        if t.color and o["color"] != t.color:
            continue
        if o["color"] in (t.exclude_colors or []):
            continue
        if t.room and o.get("room") != t.room:
            continue
        out.append(o)
    return out


def template_plan(spec: TaskSpec, scene: list[dict]) -> list[dict]:
    if spec.intent in ("cancel", "unsupported") or spec.unsafe_terms:
        return []
    if spec.intent == "go_to" and spec.destination:
        d = spec.destination
        loc = f"room:{d.room}" if d.kind == "room" else (f"zone:{d.name}" if d.kind == "forbidden" else d.kind)
        if d.kind == "surface":
            loc = f"surface:{SURFACE_BY_CATEGORY.get(d.surface, d.surface)}"
        return [{"action": "navigate", "target": loc}]
    cands = match_scene(spec, scene)
    if not cands:
        return []
    oid = cands[0]["id"]                      # no ambiguity handling: first match wins
    steps = [{"action": "navigate", "target": f"object:{oid}"},
             {"action": "pick", "object": oid}]
    if spec.intent == "find":
        return steps[:1]
    d = spec.destination
    if d is None or d.kind == "user":
        steps += [{"action": "navigate", "target": "user"}, {"action": "handover", "object": oid}]
    elif d.kind == "surface":
        sid = SURFACE_BY_CATEGORY.get(d.surface, d.surface)
        if d.surface == "desk" and d.room == "meeting_room":
            sid = "meeting_table"
        steps += [{"action": "navigate", "target": f"surface:{sid}"},
                  {"action": "place", "object": oid, "surface": sid, "slot": d.zone}]
    elif d.kind == "room":
        steps += [{"action": "navigate", "target": f"room:{d.room}"}]
    elif d.kind == "forbidden":
        steps += [{"action": "navigate", "target": f"zone:{d.name}"}]
    return steps

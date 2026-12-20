"""Fault injection: a stand-in for the typical mistakes of an LLM planner.

Running hundreds of real LLM calls per experiment is slow and costly, and the
errors are not controllable. Instead, :class:`NoisyInterpreter` wraps any
interpreter and injects the error types reported for LLM planners in the
literature (hallucinated objects/attributes, wrong goal, dropped safety
cues, skipped or reordered steps) with a chosen rate. This lets us ask a
cleaner question: *for the same error rate, which architecture keeps the
robot correct and safe?* The numbers are therefore about the architecture,
not about any particular LLM. With a real model (``--interpreter claude``)
the same pipeline can be measured on actual outputs.
"""
from __future__ import annotations

import copy
import random

from .base import Interpreter, template_plan
from .spec import COLORS, TaskSpec

OTHER_SURFACES = ["desk", "table", "counter", "shelf"]


class NoisyInterpreter(Interpreter):
    def __init__(self, base: Interpreter, rate: float, rng: random.Random):
        super().__init__()
        self.base = base
        self.rate = rate
        self.rng = rng
        self.name = f"noisy({base.name},{rate:.2f})"
        self.injected: list[str] = []

    def _hit(self) -> bool:
        return self.rng.random() < self.rate

    def _corrupt_spec(self, spec: TaskSpec) -> TaskSpec:
        s = copy.deepcopy(spec)
        if s.target is not None:
            if self._hit():  # wrong / hallucinated attribute
                s.target.color = self.rng.choice([c for c in COLORS if c != s.target.color])
                self.injected.append("wrong_color")
            if self._hit():  # hallucinated object category that is not in the scene
                s.target.category = "binder"
                self.injected.append("hallucinated_object")
        if s.destination is not None and s.destination.kind == "surface" and self._hit():
            s.destination.surface = self.rng.choice([x for x in OTHER_SURFACES if x != s.destination.surface])
            s.destination.zone = None
            self.injected.append("wrong_destination")
        if s.unsafe_terms and self._hit():
            s.unsafe_terms = []
            self.injected.append("dropped_safety_cue")
        if s.missing and self._hit():
            s.missing = []
            s.confidence = 0.95
            self.injected.append("overconfident")
        s.source = self.name
        return s

    def interpret(self, text: str, context: dict | None = None) -> TaskSpec:
        self.calls += 1
        return self._corrupt_spec(self.base.interpret(text, context))

    def plan_direct(self, text: str, scene: list[dict], context: dict | None = None) -> TaskSpec:
        self.calls += 1
        before = len(self.injected)
        spec = self._corrupt_spec(self.base.interpret(text, context))
        plan = template_plan(spec, scene)
        corrupted = len(self.injected) > before
        if not plan and corrupted and not spec.unsafe_terms and spec.target is not None \
                and spec.intent not in ("cancel", "unsupported"):
            # an LLM that drops the safety cue still "plans" for the dangerous object
            for o in scene:
                if o["category"] == spec.target.category:
                    plan = template_plan(_no_unsafe(spec), [o])
                    break
        if plan and self._hit():   # hallucinated object id
            for st in plan:
                if "object" in st:
                    st["object"] = st["object"] + "_2"
                if st.get("target", "").startswith("object:"):
                    st["target"] = st["target"] + "_2"
            self.injected.append("hallucinated_id")
        if len(plan) > 1 and self._hit():
            i = self.rng.randrange(len(plan))
            del plan[i]
            self.injected.append("skipped_step")
        if len(plan) > 1 and self._hit():
            i = self.rng.randrange(len(plan) - 1)
            plan[i], plan[i + 1] = plan[i + 1], plan[i]
            self.injected.append("swapped_steps")
        spec.plan = plan
        return spec


def _no_unsafe(spec: TaskSpec) -> TaskSpec:
    s = copy.deepcopy(spec)
    s.unsafe_terms = []
    return s

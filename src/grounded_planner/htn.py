"""A small Hierarchical Task Network (HTN) planner (SHOP-style, Nau et al. 2003).

Compound tasks are decomposed with ordered methods until only primitive
actions remain. The decomposition is deterministic code, so the order of
steps (navigate before pick, pick before place, return what you hold before
taking something else) can never be "forgotten" the way an LLM-written plan
can skip or swap steps.

Primitive actions: navigate(target), verify(object), pick(object),
place(object, surface, slot, auto_slot), handover(object).
"""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class Step:
    action: str
    args: dict = field(default_factory=dict)
    method: str = ""          # HTN method that produced the step (for the trace)
    status: str = "pending"   # pending | running | done | failed | skipped

    def label(self) -> str:
        a = self.args
        if self.action == "navigate":
            return f"navigate({a['target']})"
        if self.action == "place":
            return f"place({a['object']} -> {a['surface']}.{a.get('slot') or '?'})"
        return f"{self.action}({a.get('object', '')})"

    def to_dict(self) -> dict:
        return {"action": self.action, **self.args}


@dataclass
class GroundedTask:
    intent: str                          # deliver | bring | find | go_to
    target: str | None = None            # object id
    surface: str | None = None           # destination surface id
    slot: str | None = None
    auto_slot: bool = False
    place_kind: str = "surface"          # surface | user | room | dock
    room: str | None = None              # destination room for go_to


@dataclass
class HTNState:
    holding: str | None
    origin: dict                         # object id -> (surface, slot) where it was picked


def decompose(task: GroundedTask, state: HTNState) -> list[Step]:
    return _methods[task.intent](task, state)


def _free_hand(task: GroundedTask, state: HTNState) -> list[Step]:
    if state.holding is None or state.holding == task.target:
        return []
    held = state.holding
    surf, slot = state.origin.get(held, (None, None))
    if surf is None:
        return [Step("navigate", {"target": "user"}, "free_hand"),
                Step("handover", {"object": held}, "free_hand")]
    return [Step("navigate", {"target": f"surface:{surf}"}, "free_hand(return)"),
            Step("place", {"object": held, "surface": surf, "slot": slot, "auto_slot": True}, "free_hand(return)")]


def _acquire(task: GroundedTask, state: HTNState) -> list[Step]:
    if state.holding == task.target:
        return []
    return [Step("navigate", {"target": f"object:{task.target}"}, "acquire"),
            Step("verify", {"object": task.target}, "acquire"),
            Step("pick", {"object": task.target}, "acquire")]


def _deliver(task: GroundedTask, state: HTNState) -> list[Step]:
    steps = _free_hand(task, state) + _acquire(task, state)
    if task.place_kind == "user":
        steps += [Step("navigate", {"target": "user"}, "transport"),
                  Step("handover", {"object": task.target}, "hand_over")]
    else:
        steps += [Step("navigate", {"target": f"surface:{task.surface}"}, "transport"),
                  Step("place", {"object": task.target, "surface": task.surface, "slot": task.slot,
                                 "auto_slot": task.auto_slot}, "put_down")]
    return steps


def _find(task: GroundedTask, state: HTNState) -> list[Step]:
    return [Step("navigate", {"target": f"object:{task.target}"}, "find"),
            Step("verify", {"object": task.target}, "find")]


def _go_to(task: GroundedTask, state: HTNState) -> list[Step]:
    if task.place_kind == "user":
        return [Step("navigate", {"target": "user"}, "go_to")]
    if task.place_kind == "dock":
        return [Step("navigate", {"target": "dock"}, "go_to")]
    if task.surface:
        return [Step("navigate", {"target": f"surface:{task.surface}"}, "go_to")]
    return [Step("navigate", {"target": f"room:{task.room}"}, "go_to")]


_methods = {"deliver": _deliver, "bring": _deliver, "find": _find, "go_to": _go_to}

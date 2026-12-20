"""Clarification questions and the parties that answer them.

The robot never guesses when a wrong guess would move the wrong object or
move unsafely: it asks. Answers come from

* a person (web UI / terminal),
* a script (scenario files, so demos are repeatable), or
* :class:`OracleUser`, a simulated user that knows what was really meant
  (used by the batch experiments to measure how many questions each
  architecture needs and whether it reaches the right result).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .interpreter.lexicon import TR_NAMES
from .interpreter.rule_based import parse_answer
from .interpreter.spec import TaskSpec


@dataclass
class Option:
    label: str
    payload: dict


@dataclass
class Question:
    kind: str                 # choose | confirm | open | wait_or_abort
    text: str
    options: list[Option] = field(default_factory=list)
    topic: str = ""           # target | destination | slot | interpretation | blocked | search | plan


def resolve_answer(q: Question, answer: str) -> Option | None:
    """Map a free-text answer onto one of the question's options."""
    info = parse_answer(answer)
    if not q.options:
        return None
    if info["ordinal"] and 1 <= info["ordinal"] <= len(q.options):
        return q.options[info["ordinal"] - 1]
    norm = answer.strip().lower()
    for o in q.options:
        if norm == o.label.lower():
            return o
    if info["yes"] and not info["colors"] and not info["rooms"]:
        yes = [o for o in q.options if o.payload.get("yes")]
        if yes:
            return yes[0]
        real = [o for o in q.options if not o.payload.get("abort") and not o.payload.get("no")]
        if len(real) == 1:
            return real[0]
    if info["no"] or "vazgeç" in norm or "iptal" in norm:
        no = [o for o in q.options if o.payload.get("no") or o.payload.get("abort")]
        if no:
            return no[0]
    if info["wait"]:
        w = [o for o in q.options if o.payload.get("wait")]
        if w:
            return w[0]
    # attribute match: colours / rooms / zones / surfaces mentioned in the answer
    best, best_score = None, 0
    for o in q.options:
        p = o.payload
        score = 0
        score += sum(1 for c in info["colors"] if c == p.get("color"))
        score += sum(1 for r, _ in info["rooms"] if r == p.get("room"))
        score += sum(1 for z in info["zones"] if z == p.get("slot"))
        score += sum(1 for s, _ in info["surfaces"] if s == p.get("surface_cat"))
        score += 1 if info["user"] and p.get("user") else 0
        score += sum(1 for c in info["categories"] if c == p.get("category"))
        if score > best_score:
            best, best_score = o, score
    return best


def describe_spec_tr(spec: TaskSpec) -> str:
    t = spec.target.describe_tr() if spec.target else "?"
    d = spec.destination
    if d is None:
        dst = "?"
    elif d.kind == "user":
        dst = "sana"
    elif d.kind == "surface":
        names = {"desk": "çalışma masasına", "table": "toplantı masasına", "counter": "tezgaha", "shelf": "rafa"}
        dst = names.get(d.surface, d.surface or "?")
        if d.zone:
            dst = dst[:-1] + "ndaki " + TR_NAMES["zone"].get(d.zone, d.zone) + " alanına" if dst.endswith("a") else dst
    elif d.kind == "room":
        dst = TR_NAMES["room"].get(d.room, d.room or "?") + "ya"
    else:
        dst = d.kind
    verbs = {"deliver": "götürmemi", "bring": "getirmemi", "find": "bulmamı", "go_to": "gitmemi"}
    if spec.intent == "go_to":
        return f"{dst} gitmemi"
    if spec.intent == "find":
        return f"{t} bulmamı"
    return f"{t} nesnesini {dst} {verbs.get(spec.intent, spec.intent)}"


class Responder:
    interactive = False

    def answer(self, q: Question, agent) -> str | None:  # pragma: no cover - interface
        raise NotImplementedError


class ScriptedResponder(Responder):
    def __init__(self, answers: list[str] | None = None):
        self.answers = list(answers or [])

    def answer(self, q: Question, agent) -> str | None:
        return self.answers.pop(0) if self.answers else None


class InteractiveResponder(Responder):
    """Answers come later from the UI (web) via Episode.answer()."""
    interactive = True

    def answer(self, q: Question, agent) -> str | None:
        return None


class TerminalResponder(Responder):
    def answer(self, q: Question, agent) -> str | None:
        print(f"\n🤖 {q.text}")
        for i, o in enumerate(q.options, 1):
            print(f"   {i}) {o.label}")
        try:
            return input("👤 > ").strip() or None
        except EOFError:
            return None


class OracleUser(Responder):
    """Simulated user who knows the intended task (for batch experiments).

    truth = {"command": str, "target": id | None, "surface": id | None, "to_user": bool,
             "on_blocked": "wait" | "abort"}
    """

    def __init__(self, truth: dict):
        self.truth = truth

    def answer(self, q: Question, agent) -> str | None:
        t = self.truth
        for i, o in enumerate(q.options, 1):
            p = o.payload
            if q.topic in ("target", "search") and p.get("target_id") and p["target_id"] == t.get("target"):
                return str(i)
            if q.topic in ("destination",) and ((p.get("user") and t.get("to_user")) or
                                                (p.get("surface") and p["surface"] == t.get("surface"))):
                return str(i)
            if q.topic == "slot" and p.get("slot"):
                return str(i)          # any free slot on the right surface is fine for the user
        if q.topic == "interpretation":
            spec = agent.proposal
            ok = spec is not None and _spec_matches_truth(agent, spec, t)
            return "evet" if ok else "hayır"
        if q.topic == "blocked":
            return "bekle" if t.get("on_blocked", "abort") == "wait" else "vazgeç"
        if q.kind == "open" or q.topic == "plan":
            return t.get("command")   # the user repeats what they want
        return "vazgeç"


def _spec_matches_truth(agent, spec: TaskSpec, t: dict) -> bool:
    from .grounding import ground_object, ground_place
    g = ground_object(spec.target, agent.belief)
    if t.get("target") and (g.status != "unique" or g.ids[0] != t["target"]):
        return False
    if t.get("to_user"):
        return spec.destination is not None and spec.destination.kind == "user"
    if t.get("surface"):
        p = ground_place(spec.destination, agent.belief, agent.world, carrying=g.ids[0] if g.ids else None)
        return p.surface == t["surface"]
    return True

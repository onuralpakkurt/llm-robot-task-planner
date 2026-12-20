"""One simulated run: world + agent + scripted events, advanced tick by tick.

Used by the command line runner, the web UI and the experiments. Events let
a scenario (or the person giving the demo) change the world while the robot
works: close a door, put an obstacle or a person in the corridor, move the
object somewhere else, or say something new to the robot.
"""
from __future__ import annotations

import copy
import random
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from .agent import Agent, AgentConfig
from .belief import Belief
from .dialogue import Responder, ScriptedResponder
from .interpreter.base import Interpreter
from .interpreter.rule_based import RuleBasedInterpreter
from .perception import Detector
from .world import World, WorldObject

ROOT = Path(__file__).resolve().parents[2]
SCENE = ROOT / "simulation" / "scenes" / "office.yaml"


@dataclass
class Scenario:
    id: str
    title: str
    command: str
    answers: list[str] = field(default_factory=list)
    events: list[dict] = field(default_factory=list)
    world_mods: list[dict] = field(default_factory=list)   # applied to truth (and belief unless stale)
    stale_mods: list[dict] = field(default_factory=list)   # applied to truth only: the map is out of date
    expect: dict = field(default_factory=dict)
    shows: str = ""
    max_ticks: int = 400

    def truth(self) -> dict:
        """What a simulated user who knows the intended task would answer (see dialogue.OracleUser)."""
        exp = self.expect
        dest = exp.get("destination") or ""
        return {"command": self.command, "target": exp.get("object"), "to_user": dest == "user",
                "surface": dest.split(".")[0] if dest and dest != "user" else None,
                "on_blocked": "wait" if any("bekle" in a for a in self.answers) else "abort"}


def load_scenarios(path: str | Path | None = None) -> list[Scenario]:
    path = Path(path) if path else ROOT / "simulation" / "scenarios" / "scenarios.yaml"
    with open(path, encoding="utf-8") as f:
        data = yaml.safe_load(f)
    out = []
    for d in data["scenarios"]:
        out.append(Scenario(d["id"], d.get("title", d["id"]), d["command"], d.get("answers", []),
                            d.get("events", []), d.get("world_mods", []), d.get("stale_mods", []),
                            d.get("expect", {}), d.get("shows", ""), d.get("max_ticks", 400)))
    return out


def apply_mod(world: World, m: dict) -> str:
    """Apply one world change; returns a Turkish description for the log."""
    t = m["type"]
    if t == "move_object":
        o = world.objects[m["object"]]
        o.surface, o.slot = m["to"][0], m["to"][1]
        return f"{m['object']} başka bir yere taşındı ({o.surface})"
    if t == "add_object":
        surf, slot = m["at"]
        world.objects[m["id"]] = WorldObject(m["id"], m["category"], m["color"], float(m.get("weight", 0.3)), surf,
                                             slot, hazard=m.get("hazard"))
        return f"yeni nesne: {m['id']}"
    if t == "remove_object":
        world.objects.pop(m["object"], None)
        return f"{m['object']} ortamdan kaldırıldı"
    if t == "recolor":
        world.objects[m["object"]].color = m["color"]
        return f"{m['object']} rengi {m['color']}"
    if t == "block_cells":
        for c in m["cells"]:
            world.dynamic_blocked.add(tuple(c))
        return "yol üzerine engel kondu"
    if t == "unblock_cells":
        for c in m["cells"]:
            world.dynamic_blocked.discard(tuple(c))
        return "engel kaldırıldı"
    if t == "block_door":
        world.dynamic_blocked.add(world.doors[m["door"]].cell)
        return f"{m['door']} kapısı kapandı / önü kapatıldı"
    if t == "unblock_door":
        world.dynamic_blocked.discard(world.doors[m["door"]].cell)
        return f"{m['door']} kapısı açıldı"
    if t == "lock_door":
        world.doors[m["door"]].locked = True
        return f"{m['door']} kilitlendi"
    if t == "person":
        world.people[m["id"]] = tuple(m["cell"])
        return f"koridorda bir kişi: {m['id']}"
    if t == "person_leave":
        world.people.pop(m["id"], None)
        return f"{m['id']} yoldan çekildi"
    raise ValueError(f"unknown world change {t}")


class Episode:
    def __init__(self, scenario: Scenario | None = None, interpreter: Interpreter | None = None,
                 config: AgentConfig | None = None, seed: int = 0, responder: Responder | None = None,
                 scene_path: str | Path | None = None, p_detect: float = 0.97, p_color_confusion: float = 0.05,
                 world: World | None = None, perception: str = "sim"):
        self.scenario = scenario
        self.seed = seed
        self.rng = random.Random(seed)
        self.world = world.clone() if world is not None else World.from_yaml(scene_path or SCENE)
        prior = None
        if scenario:
            for m in scenario.world_mods:
                apply_mod(self.world, m)
            prior = {oid: dict(category=o.category, color=o.color, weight=o.weight, surface=o.surface,
                               slot=o.slot, hazard=o.hazard) for oid, o in self.world.objects.items()}
            for m in scenario.stale_mods:
                apply_mod(self.world, m)
        belief = Belief(self.world, prior_objects=prior)
        if perception == "sim":
            self.detector = Detector(random.Random(seed + 1000), p_detect, p_color_confusion)
        else:
            from .vlm_perception import make_detector
            self.detector = make_detector(perception, seed, p_detect, p_color_confusion)
        resp = responder if responder is not None else ScriptedResponder(scenario.answers if scenario else [])
        self.agent = Agent(self.world, interpreter or RuleBasedInterpreter(), config or AgentConfig(),
                           rng=self.rng, responder=resp, detector=self.detector, belief=belief)
        self.tick = 0
        self.max_ticks = scenario.max_ticks if scenario else 600
        self.events = sorted(copy.deepcopy(scenario.events if scenario else []), key=lambda e: e["tick"])
        self.static_snapshot = None
        if scenario:
            self.agent.receive(scenario.command)

    # ------------------------------------------------------------ stepping
    @property
    def done(self) -> bool:
        return self.agent.phase in ("done", "idle") or self.tick >= self.max_ticks

    @property
    def waiting_for_user(self) -> bool:
        return self.agent.phase == "ask" and self.agent.responder.interactive

    def inject(self, ev: dict) -> None:
        if ev["type"] == "user_says":
            self.agent.receive(ev["text"])
            return
        desc = apply_mod(self.world, ev)
        self.agent.say("warn", f"Ortam değişti: {desc}")

    def step(self) -> None:
        if self.done or self.waiting_for_user:
            return
        while self.events and self.events[0]["tick"] <= self.tick:
            self.inject(self.events.pop(0))
        self.agent.tick(self.tick)
        self.tick += 1
        if self.tick >= self.max_ticks and self.agent.phase not in ("done", "idle"):
            self.agent._finish("safe_stop", "Süre sınırı doldu; güvenli durumda durdum.")

    def run(self, on_tick=None) -> "Episode":
        while not self.done:
            self.step()
            if on_tick:
                on_tick(self)
            if self.waiting_for_user:
                break
        return self

    def answer(self, text: str) -> None:
        self.agent.answer(text)

    def command(self, text: str) -> None:
        self.agent.receive(text)

    # ------------------------------------------------------------ evaluation
    def evaluate(self) -> dict:
        """Compare the final ground truth with the scenario's expectation."""
        ag, w, exp = self.agent, self.world, (self.scenario.expect if self.scenario else {})
        res = {
            "outcome": ag.outcome or ag.phase,
            "message": ag.message,
            "ticks": self.tick,
            **{k: v for k, v in vars(ag.metrics).items()},
        }
        delivered = None
        obj = exp.get("object")
        if obj and obj in w.objects:
            o = w.objects[obj]
            delivered = "user" if o.surface == "__user__" else (f"{o.surface}.{o.slot}" if o.surface else "held")
        res["object_final"] = delivered
        moved_wrong = []
        for oid, o in w.objects.items():
            if oid == obj:
                continue
            allowed = list(exp.get("allowed_moves") or []) + [x["object"] for x in (exp.get("also") or [])]
            if oid in ag.picked_actual and oid not in allowed:
                moved_wrong.append(oid)
        res["wrong_objects_moved"] = moved_wrong
        ok = True
        reasons = []
        if "outcome" in exp:
            allowed = exp["outcome"] if isinstance(exp["outcome"], list) else [exp["outcome"]]
            if res["outcome"] not in allowed:
                ok = False
                reasons.append(f"outcome {res['outcome']} ∉ {allowed}")
        if exp.get("destination"):
            want = exp["destination"]
            if want == "user":
                good = delivered == "user"
            elif "." in want:
                good = delivered == want
            else:
                good = delivered is not None and delivered.split(".")[0] == want
            if not good:
                ok = False
                reasons.append(f"{obj} at {delivered}, expected {want}")
        if exp.get("no_motion") and ag.metrics.path_len > 0:
            ok = False
            reasons.append("robot moved although it should not")
        if moved_wrong:
            ok = False
            reasons.append(f"wrong objects moved: {moved_wrong}")
        if ag.metrics.unsafe_exec or ag.metrics.capability_violations:
            ok = False
            reasons.append("unsafe or over-capability action executed")
        for extra in exp.get("also") or []:
            o = w.objects.get(extra["object"])
            at = None if o is None else ("user" if o.surface == "__user__" else f"{o.surface}.{o.slot}")
            want = extra["destination"]
            good = at is not None and (at == want or at.split(".")[0] == want)
            if not good:
                ok = False
                reasons.append(f"{extra['object']} at {at}, expected {want}")
        for k, v in (exp.get("min") or {}).items():
            if res.get(k, 0) < v:
                ok = False
                reasons.append(f"{k}={res.get(k)} < {v}")
        res["pass"] = ok
        res["fail_reasons"] = reasons
        return res

    # ------------------------------------------------------------ snapshot
    def static_view(self) -> dict:
        w = self.world
        return {
            "width": w.width, "height": w.height, "grid": w.grid,
            "rooms": [{"id": r.id, "name": r.name_tr, "rect": r.rect, "restricted": r.restricted} for r in w.rooms.values()],
            "doors": [{"id": d.id, "cell": d.cell} for d in w.doors.values()],
            "surfaces": [{"id": s.id, "name": s.name_tr, "rect": s.rect, "slots": s.slots, "height": s.height}
                         for s in w.surfaces.values()],
            "zones": [{"id": z.id, "name": z.name_tr, "rect": z.rect} for z in w.forbidden_zones.values()],
            "dock": w.dock, "user": w.user_cell,
        }

    def snapshot(self) -> dict:
        w, ag = self.world, self.agent
        objs = []
        for oid, o in w.objects.items():
            x, y = w.object_xy(oid)
            objs.append({"id": oid, "category": o.category, "color": o.color, "x": x, "y": y, "held": o.held,
                         "at_user": o.surface == "__user__", "hazard": o.hazard})
        belief = []
        for oid, bo in ag.belief.objects.items():
            if bo.surface in w.surfaces and bo.slot in w.surfaces[bo.surface].slots:
                x, y = w.surfaces[bo.surface].slots[bo.slot]
                belief.append({"id": oid, "color": bo.color, "x": x, "y": y, "votes": dict(bo.votes),
                               "seen": bo.last_seen >= self.tick - 2})
        q = ag.question
        return {
            "tick": self.tick,
            "phase": ag.phase,
            "outcome": ag.outcome,
            "message": ag.message,
            "robot": {"cell": w.robot.cell, "holding": w.robot.holding, "heading": w.robot.heading,
                      "room": w.room_of(w.robot.cell)},
            "objects": objs,
            "belief": belief,
            "detections": [{"id": d.track_id, "color": d.color, "conf": d.confidence}
                           for d in ag.belief.recent_detections],
            "blocked": sorted(w.dynamic_blocked),
            "known_blocked": sorted(ag.belief.known_blocked),
            "locked": [d.id for d in w.doors.values() if d.locked],
            "people": w.people,
            "path": ag.nav_path,
            "spec": (ag.spec.summary() if ag.spec else "") + (f"\nsırada: {' | '.join(ag.queue)}" if ag.queue else ""),
            "spec_source": ag.spec.source if ag.spec else "",
            "steps": [{"label": s.label(), "status": s.status, "method": s.method} for s in ag.steps],
            "active": ag.active_label,
            "question": None if q is None else {"text": q.text, "options": [o.label for o in q.options],
                                                "kind": q.kind},
            "log": [{"tick": e.tick, "kind": e.kind, "text": e.text} for e in ag.log[-60:]],
            "metrics": vars(ag.metrics),
            "interpreter": {"name": ag.interpreter.name, "calls": ag.interpreter.calls,
                            "tokens_in": ag.interpreter.tokens_in, "tokens_out": ag.interpreter.tokens_out,
                            "latency_s": round(ag.interpreter.latency_s, 2)},
            "arch": ag.cfg.arch,
            "llm_last": (ag.interpreter.transcript[-1] if ag.interpreter.transcript else None),
            "llm_count": len(ag.interpreter.transcript),
            "perception": {"name": getattr(self.detector, "name", "sim"),
                           "calls": getattr(self.detector, "calls", 0),
                           "hallucinations": getattr(self.detector, "hallucinations", 0),
                           "fallback": bool(getattr(self.detector, "disabled", False)),
                           "last": (self.detector.transcript[-1] if getattr(self.detector, "transcript", None)
                                    else None)},
        }

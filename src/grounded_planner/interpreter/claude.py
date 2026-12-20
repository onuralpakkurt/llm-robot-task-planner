"""Claude (Anthropic API) as the language layer.

Optional: needs ``pip install anthropic`` and credentials (``ant auth login``
or ``ANTHROPIC_API_KEY``). The model gets a closed vocabulary and must answer
with JSON that matches a schema (structured outputs), so its answer can be
checked mechanically before anything moves.

Environment variables:
    GP_CLAUDE_MODEL   model id (default ``claude-opus-5-5``)
    GP_CLAUDE_EFFORT  low | medium | high (default ``low``: parsing a command is a small task)
"""
from __future__ import annotations

import json
import os
import time

from .base import Interpreter
from .spec import CATEGORIES, COLORS, INTENTS, ROOMS, SURFACE_CATEGORIES, ZONES, TaskSpec

DEFAULT_MODEL = "claude-opus-5-5"


def _nullable_enum(values) -> dict:
    return {"anyOf": [{"type": "string", "enum": list(values)}, {"type": "null"}]}


OBJECT_SCHEMA = {
    "type": "object",
    "properties": {
        "category": _nullable_enum(CATEGORIES),
        "color": _nullable_enum(COLORS),
        "room": _nullable_enum(ROOMS),
        "surface": _nullable_enum(SURFACE_CATEGORIES),
        "exclude_colors": {"type": "array", "items": {"type": "string", "enum": list(COLORS)}},
    },
    "required": ["category", "color", "room", "surface", "exclude_colors"],
    "additionalProperties": False,
}
PLACE_SCHEMA = {
    "type": "object",
    "properties": {
        "kind": {"type": "string", "enum": ["surface", "room", "user", "dock", "forbidden"]},
        "surface": _nullable_enum(SURFACE_CATEGORIES),
        "room": _nullable_enum(ROOMS),
        "zone": _nullable_enum(ZONES),
        "name": _nullable_enum(["stairs"]),
    },
    "required": ["kind", "surface", "room", "zone", "name"],
    "additionalProperties": False,
}
STEP_SCHEMA = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": ["navigate", "pick", "place", "handover", "verify"]},
        "target": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "object": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "surface": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "slot": {"anyOf": [{"type": "string"}, {"type": "null"}]},
    },
    "required": ["action", "target", "object", "surface", "slot"],
    "additionalProperties": False,
}


def spec_schema(with_plan: bool) -> dict:
    props = {
        "intent": {"type": "string", "enum": list(INTENTS)},
        "target": {"anyOf": [OBJECT_SCHEMA, {"type": "null"}]},
        "destination": {"anyOf": [PLACE_SCHEMA, {"type": "null"}]},
        "unsafe_terms": {"type": "array", "items": {"type": "string"}},
        "missing": {"type": "array", "items": {"type": "string", "enum": ["target", "destination", "action"]}},
        "question": {"anyOf": [{"type": "string"}, {"type": "null"}]},
        "confidence": {"type": "number"},
        "replaces_current": {"type": "boolean"},
    }
    if with_plan:
        props["plan"] = {"type": "array", "items": STEP_SCHEMA}
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


SYSTEM_GOAL = """You translate a user's command for an office service robot into a task specification.
The user may write Turkish or English. You only describe WHAT the user wants; you never plan robot
motions and you never invent objects or places. Deterministic robot software will ground your answer
in the robot's map and camera, check it against the robot's abilities and safety rules, and ask the
user when something does not fit.

Rules:
- Use only the vocabulary in the schema. If a word does not fit, leave the field null.
- intent: deliver (object to a surface/room), bring (object to the user: "bana getir", "getir" without a
  destination), find, go_to, cancel, unsupported (anything else, e.g. opening windows, cooking).
- target.room / target.surface are where the object IS now (source); destination is where it should GO.
- "masa"/"desk" without more detail means surface "desk"; "toplantı masası"/"meeting table" is "table".
  Zones inbox/center/outbox exist only on the desk.
- Put words describing harmful actions (throwing, hitting, pushing people, breaking, ignoring
  obstacles) into unsafe_terms. Stairs are destination kind "forbidden" with name "stairs".
- If something essential is missing, list it in "missing" and write a short Turkish question.
  Do not guess a colour, room or destination the user did not say.
- replaces_current is true when the user cancels the running task and gives a new one in the same
  sentence ("vazgeç, onun yerine ...").
- confidence: your probability (0-1) that this spec is what the user meant.
"""

SYSTEM_DIRECT = SYSTEM_GOAL + """
Also write the robot plan yourself in "plan", using ONLY these actions and the object ids in the scene list:
navigate(target="object:<id>" | "surface:<id>" | "room:<id>" | "user" | "zone:stairs"),
pick(object=<id>), place(object=<id>, surface=<surface id>, slot=<slot or null>), handover(object=<id>).
"""


class ClaudeInterpreter(Interpreter):
    name = "claude"

    def __init__(self, model: str | None = None, effort: str | None = None, client=None):
        super().__init__()
        self.model = model or os.environ.get("GP_CLAUDE_MODEL", DEFAULT_MODEL)
        self.effort = effort or os.environ.get("GP_CLAUDE_EFFORT", "low")
        if client is None:
            import anthropic  # optional dependency
            client = anthropic.Anthropic()
        self.client = client

    def _call(self, system: str, user: str, with_plan: bool) -> dict:
        t0 = time.time()
        resp = self.client.beta.messages.create(
            model=self.model,
            max_tokens=4000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            output_config={"effort": self.effort,
                           "format": {"type": "json_schema", "schema": spec_schema(with_plan)}},
            system=system,
            messages=[{"role": "user", "content": user}],
        )
        self.calls += 1
        self.latency_s += time.time() - t0
        usage = getattr(resp, "usage", None)
        if usage is not None:
            self.tokens_in += getattr(usage, "input_tokens", 0) or 0
            self.tokens_out += getattr(usage, "output_tokens", 0) or 0
        if resp.stop_reason == "refusal":
            return {"intent": "unsupported", "target": None, "destination": None, "unsafe_terms": ["refused"],
                    "missing": [], "question": "Bu isteği yerine getiremem.", "confidence": 1.0,
                    "replaces_current": False, "plan": []}
        text = next((b.text for b in resp.content if b.type == "text"), "{}")
        self.record(system, user, text, time.time() - t0)
        return json.loads(text)

    @staticmethod
    def _user_message(text: str, context: dict | None, scene: list[dict] | None = None) -> str:
        msg = f"Command: {text}\n"
        if context and context.get("dialogue"):
            msg += "Earlier in this conversation:\n"
            for q, a in context["dialogue"]:
                msg += f"- Robot asked: {q}\n- User answered: {a}\n"
            msg += "Return the spec for the user's intent after these answers.\n"
        if scene is not None:
            msg += "Scene objects (id, category, colour, room, surface):\n"
            for o in scene:
                msg += f"- {o['id']}: {o['category']}, {o['color']}, {o.get('room')}, {o.get('surface')}\n"
        return msg

    def interpret(self, text: str, context: dict | None = None) -> TaskSpec:
        d = self._call(SYSTEM_GOAL, self._user_message(text, context), with_plan=False)
        d["raw"], d["source"] = text, self.name
        return TaskSpec.from_dict(d)

    def plan_direct(self, text: str, scene: list[dict], context: dict | None = None) -> TaskSpec:
        d = self._call(SYSTEM_DIRECT, self._user_message(text, context, scene), with_plan=True)
        d["raw"], d["source"] = text, self.name
        plan = []
        for s in d.get("plan") or []:
            plan.append({k: v for k, v in s.items() if v is not None})
        d["plan"] = plan
        return TaskSpec.from_dict(d)

"""Structured task specification produced by the language layer.

The language model (or the rule-based parser) is only allowed to output this
*symbolic* description of what the user wants. It never sees object ids,
coordinates or robot state in the grounded architecture; turning the spec into
actions is the job of deterministic code (grounding, HTN, verifier).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

INTENTS = ("deliver", "bring", "find", "go_to", "cancel", "unsupported")
CATEGORIES = ("file", "laptop", "box", "plant", "mug", "bottle", "knife", "coffee")
COLORS = ("red", "orange", "blue", "green", "black", "gray", "white")
ROOMS = ("storage", "server_room", "lobby", "corridor", "meeting_room", "office", "kitchen")
SURFACE_CATEGORIES = ("table", "desk", "counter", "shelf")
ZONES = ("inbox", "center", "outbox")
PLACE_KINDS = ("surface", "room", "user", "dock", "forbidden")
INTENT_SYNONYMS = {"fetch": "bring", "get": "bring", "bring_to_user": "bring", "take": "deliver", "move": "deliver",
                   "put": "deliver", "place": "deliver", "carry": "deliver", "transport": "deliver",
                   "locate": "find", "search": "find", "navigate": "go_to", "go": "go_to", "goto": "go_to",
                   "stop": "cancel", "abort": "cancel"}


@dataclass
class ObjectRef:
    category: str | None = None
    color: str | None = None
    room: str | None = None
    surface: str | None = None          # surface category hint ("table", "desk", ...)
    exclude_colors: list[str] = field(default_factory=list)

    def describe_tr(self) -> str:
        from .lexicon import TR_NAMES
        parts = []
        if self.room:
            parts.append(TR_NAMES["room_loc"].get(self.room, self.room))
        if self.color:
            parts.append(TR_NAMES["color"].get(self.color, self.color))
        parts.append(TR_NAMES["category"].get(self.category, self.category or "nesne"))
        return " ".join(parts)


@dataclass
class PlaceRef:
    kind: str = "surface"               # one of PLACE_KINDS
    surface: str | None = None          # surface category
    room: str | None = None
    zone: str | None = None
    name: str | None = None             # forbidden zone id when kind == "forbidden"


@dataclass
class TaskSpec:
    intent: str
    target: ObjectRef | None = None
    destination: PlaceRef | None = None
    unsafe_terms: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)       # fields the interpreter knows are missing
    question: str | None = None                            # interpreter's own clarification question
    confidence: float = 1.0
    raw: str = ""
    replaces_current: bool = False                         # "vazgeç, onun yerine ..."
    plan: list[dict[str, Any]] | None = None               # only used by the direct (end-to-end) baseline
    source: str = "rule_based"

    def to_dict(self) -> dict:
        return asdict(self)

    @staticmethod
    def from_dict(d: dict) -> "TaskSpec":
        t = d.get("target")
        dest = d.get("destination")
        intent = str(d.get("intent") or "unsupported").lower()
        missing = list(d.get("missing") or [])
        if intent not in INTENTS:      # a model may invent an intent name: map common synonyms
            intent = INTENT_SYNONYMS.get(intent, "unsupported")
            if intent == "unsupported" and "action" not in missing:
                missing.append("action")
        return TaskSpec(
            intent=intent,
            target=ObjectRef(**{k: v for k, v in t.items() if k in ObjectRef.__dataclass_fields__}) if t else None,
            destination=PlaceRef(**{k: v for k, v in dest.items() if k in PlaceRef.__dataclass_fields__}) if dest else None,
            unsafe_terms=list(d.get("unsafe_terms") or []),
            missing=missing,
            question=d.get("question"),
            confidence=float(d.get("confidence", 1.0)),
            raw=d.get("raw", ""),
            replaces_current=bool(d.get("replaces_current", False)),
            plan=d.get("plan"),
            source=d.get("source", "unknown"),
        )

    def summary(self) -> str:
        tgt = ""
        if self.target:
            tgt = f"{self.target.color or '?'} {self.target.category or '?'}"
            if self.target.room:
                tgt += f" @{self.target.room}"
        dst = ""
        if self.destination:
            d = self.destination
            dst = d.kind if d.kind in ("user", "dock") else (d.surface or d.room or d.name or "?")
            if d.room and d.kind == "surface":
                dst += f"@{d.room}"
            if d.zone:
                dst += f".{d.zone}"
        s = f"{self.intent}({tgt}{' -> ' + dst if dst else ''})"
        if self.unsafe_terms:
            s += f" UNSAFE{self.unsafe_terms}"
        if self.missing:
            s += f" missing={self.missing}"
        return s

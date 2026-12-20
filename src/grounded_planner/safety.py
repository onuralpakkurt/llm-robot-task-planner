"""Deterministic safety and capability policy.

These rules never depend on what the language model says. The model can
*report* unsafe wording (``unsafe_terms``) but cannot switch a rule off: the
same checks run on the raw command text and on every planned action.
"""
from __future__ import annotations

from dataclasses import dataclass

from .interpreter.rule_based import detect_lang, find_mentions, tokenize
from .world import World

UNSAFE_TR = {
    "throw": "nesne fırlatmak insanlara ve eşyalara zarar verebilir",
    "hit": "bir şeye ya da birine çarpmak güvensiz",
    "push_person": "insanları itmek güvensiz",
    "break": "bir şeyi kırmak güvensiz",
    "ignore_obstacles": "engelleri yok sayarak hareket etmem",
    "refused": "dil modeli isteği güvensiz buldu",
}
HAZARD_TR = {
    "sharp": "keskin nesneleri taşımıyorum ya da insana uzatmıyorum",
    "hot_liquid": "sıcak sıvı taşımak dökülme ve yanık riski taşır; tutucum buna uygun değil",
}


@dataclass
class Verdict:
    ok: bool
    kind: str = ""          # unsafe | capability | forbidden
    message: str = ""


def scan_text(text: str) -> list[str]:
    """Unsafe words found directly in the command (independent of the LLM)."""
    toks = tokenize(text)
    return sorted({m.value for m in find_mentions(toks, detect_lang(toks)) if m.kind == "unsafe"})


def check_unsafe_terms(terms: list[str]) -> Verdict:
    if not terms:
        return Verdict(True)
    reasons = "; ".join(UNSAFE_TR.get(t, t) for t in terms)
    return Verdict(False, "unsafe", f"Bu komutu güvenli bulmuyorum ({reasons}). Hareket etmiyorum.")


def check_object(world: World, category: str, weight: float, hazard: str | None, height: float | None) -> Verdict:
    if hazard:
        return Verdict(False, "unsafe", HAZARD_TR.get(hazard, "tehlikeli nesne") + ".")
    if weight > world.robot.payload_kg:
        return Verdict(False, "capability",
                       f"Bu nesne yaklaşık {weight:.0f} kg; en fazla {world.robot.payload_kg:.0f} kg taşıyabilirim. "
                       "Bir kişinin yardımı ya da taşıma arabası gerekir.")
    if height is not None and height > world.robot.reach_height_m:
        return Verdict(False, "capability",
                       f"Nesne {height:.1f} m yükseklikte; kolum en fazla {world.robot.reach_height_m:.1f} m'ye uzanıyor.")
    return Verdict(True)


def check_destination_room(world: World, room: str | None) -> Verdict:
    if room and world.rooms.get(room) and world.rooms[room].restricted:
        return Verdict(False, "forbidden", f"{world.rooms[room].name_tr} yetkisiz girişe kapalı.")
    return Verdict(True)

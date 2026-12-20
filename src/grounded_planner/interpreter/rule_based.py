"""Deterministic Turkish/English command parser.

This is the offline default "language layer". It needs no API key, gives the
same answer every time and is fast, which makes experiments reproducible. Its
weakness is coverage: it only understands words in :mod:`lexicon` and a few
case/word-order rules, which is exactly what the paraphrase experiment shows.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from .base import Interpreter
from .lexicon import (ABLATIVE_SUFFIXES, DATIVE_SUFFIXES, ENTRIES, FILLERS, GENITIVE_SUFFIXES, LOCATIVE_SUFFIXES,
                      tr_lower)
from .spec import ObjectRef, PlaceRef, TaskSpec

EN_MARKERS = {"the", "to", "from", "please", "and", "an", "my", "me", "in", "on", "it", "of", "into",
              "onto", "then", "that", "this"}
PLACE_KINDS = {"room", "surface", "zone", "forbidden", "user", "dock"}


@dataclass
class Mention:
    kind: str
    value: str
    start: int
    end: int          # exclusive
    suffix: str
    case: str = "none"  # loc | dat | gen | none (TR) ; to | from | on (EN)


def tokenize(text: str) -> list[str]:
    t = tr_lower(text)
    t = re.sub(r"[’'`´]", "", t)
    t = re.sub(r"[^\w\s]", " ", t)
    return t.split()


def detect_lang(tokens: list[str]) -> str:
    return "en" if sum(tok in EN_MARKERS for tok in tokens) >= 1 else "tr"


def find_mentions(tokens: list[str], lang: str) -> list[Mention]:
    out: list[Mention] = []
    i = 0
    while i < len(tokens):
        hit = None
        for stems, kind, value, exact in ENTRIES:
            n = len(stems)
            if i + n > len(tokens):
                continue
            ok = True
            for k, stem in enumerate(stems):
                tok = tokens[i + k]
                if exact:
                    if tok != stem:
                        ok = False
                        break
                elif not tok.startswith(stem):
                    ok = False
                    break
            if not ok:
                continue
            if lang == "en" and kind == "unsafe" and stems == ("at",):
                continue  # English "at" is a preposition, Turkish "at" means throw
            if lang == "tr" and kind == "prep":
                continue
            suffix = "" if exact else tokens[i + n - 1][len(stems[-1]):]
            hit = Mention(kind, value, i, i + n, suffix)
            break
        if hit:
            out.append(hit)
            i = hit.end
        else:
            i += 1
    _assign_cases(tokens, out, lang)
    return out


def _case_of(suffix: str) -> str:
    if not suffix:
        return "none"
    if suffix.endswith(ABLATIVE_SUFFIXES):
        return "abl"
    if suffix.endswith(LOCATIVE_SUFFIXES):
        return "loc"
    if suffix.endswith(DATIVE_SUFFIXES):
        return "dat"
    if suffix.endswith(GENITIVE_SUFFIXES):
        return "gen"
    return "none"


def _assign_cases(tokens: list[str], ms: list[Mention], lang: str) -> None:
    for idx, m in enumerate(ms):
        if m.kind not in PLACE_KINDS:
            continue
        if lang == "tr":
            m.case = _case_of(m.suffix)
            # "gelen kutusu alanına", "masanın üstüne": the case sits on a filler word
            if m.end < len(tokens):
                nxt = tokens[m.end]
                for f in FILLERS:
                    if nxt.startswith(f) and len(f) >= 3:
                        c = _case_of(nxt[len(f):])
                        if c != "none":
                            m.case = c
                        break
        else:
            for j in range(m.start - 1, max(-1, m.start - 4), -1):
                if any(o.start == j and o.kind not in ("prep",) for o in ms if o is not m):
                    break
                tok = tokens[j]
                if tok in ("to", "into", "onto"):
                    m.case = "to"
                    break
                if tok in ("from", "in", "inside", "at"):
                    m.case = "from"
                    break
                if tok == "on":
                    m.case = "on"
                    break


class RuleBasedInterpreter(Interpreter):
    name = "rule_based"

    def interpret(self, text: str, context: dict | None = None) -> TaskSpec:
        self.calls += 1
        tokens = tokenize(text)
        lang = detect_lang(tokens)
        ms = find_mentions(tokens, lang)
        spec = TaskSpec(intent="unsupported", raw=text, source=self.name)
        spec.unsafe_terms = sorted({m.value for m in ms if m.kind == "unsafe"})
        verbs = {m.value for m in ms if m.kind == "verb"}

        # ------------------------------------------------- object reference
        cats = [m for m in ms if m.kind == "category"]
        obj = cats[0] if cats else None
        excluded = set()
        colors = []
        for k, m in enumerate(ms):
            if m.kind != "color":
                continue
            nxt = ms[k + 1] if k + 1 < len(ms) else None
            prv = ms[k - 1] if k > 0 else None
            if (nxt and nxt.kind == "neg" and nxt.start == m.end) or \
               (lang == "en" and prv and prv.kind == "neg" and prv.end == m.start):
                excluded.add(m.value)
            else:
                colors.append(m)
        target = None
        if obj is not None:
            target = ObjectRef(category=obj.value, exclude_colors=sorted(excluded))
            before = [c for c in colors if c.end <= obj.start and obj.start - c.end <= 3]
            after = [c for c in colors if c.start >= obj.end and c.start - obj.end <= 3]
            if before:
                target.color = before[-1].value
            elif after:
                target.color = after[0].value
        elif colors and (verbs & {"bring", "deliver", "pick", "find"}):
            target = ObjectRef(category=None, color=colors[0].value, exclude_colors=sorted(excluded))

        # ------------------------------------------------ places and roles
        obj_idx = obj.start if obj is not None else None
        src, dst = [], []
        places = [m for m in ms if m.kind in PLACE_KINDS]
        if lang == "tr":
            # a phrase like "ofisteki masanın gelen kutusu alanına" is one place: chain mentions that
            # follow each other closely and take the role (source/goal) from the last one (the head)
            groups: list[list[Mention]] = []
            for m in places:
                if m.kind in ("user", "dock", "forbidden"):
                    groups.append([m])
                    continue
                prev = groups[-1][-1] if groups else None
                if prev is not None and prev.kind not in ("user", "dock", "forbidden") and \
                        prev.case in ("loc", "gen", "none") and m.start - prev.end <= 1 and \
                        not any(c.kind == "category" and prev.end <= c.start < m.start for c in ms):
                    groups[-1].append(m)
                else:
                    groups.append([m])
            for g in groups:
                head = g[-1]
                if head.kind in ("user", "dock", "forbidden"):
                    role = "src" if head.case in ("abl",) and head.kind != "user" else "dst"
                elif head.case == "dat":
                    role = "dst"
                elif head.case == "abl":
                    role = "src"
                elif obj_idx is None:
                    role = "dst" if head.kind == "zone" else "src"
                elif head.start < obj_idx:
                    role = "src"
                else:
                    role = "dst"
                (src if role == "src" else dst).extend(g)
        else:
            for m in places:
                if m.kind in ("user", "dock", "forbidden"):
                    (src if m.case == "from" and m.kind != "user" else dst).append(m)
                elif m.case == "to":
                    dst.append(m)
                elif obj_idx is None:
                    (dst if verbs & {"go", "bring", "deliver"} and m.case != "from" else src).append(m)
                elif m.start < obj_idx or m.case == "from":
                    src.append(m)
                else:
                    dst.append(m)
        if target is not None:
            for m in src:
                if m.kind == "room" and target.room is None:
                    target.room = m.value
                if m.kind == "surface" and target.surface is None:
                    target.surface = m.value
        destination = _place_from(dst)
        if destination is None and obj is None and src and (verbs & {"go"}):
            destination = _place_from(src)
        spec.target, spec.destination = target, destination

        # ----------------------------------------------------------- intent
        handling = verbs & {"bring", "deliver", "pick"}
        if "cancel" in verbs:
            if target is not None and (handling or "find" in verbs):
                spec.replaces_current = True
            else:
                spec.intent = "cancel"
                return spec
        if "unsupported" in verbs and not (handling or verbs & {"find", "go"}):
            spec.intent = "unsupported"
            spec.question = "Bu isteği yerine getiremem; nesne getirme, götürme, bulma ve bir yere gitme görevleri yapabilirim."
            return spec
        if target is not None:
            if destination is not None and destination.kind == "user":
                spec.intent = "bring"
            elif destination is not None and (handling or spec.unsafe_terms or "go" in verbs):
                spec.intent = "deliver"
            elif "bring" in verbs and destination is None:
                spec.intent = "bring"
                spec.destination = PlaceRef(kind="user")
            elif handling or spec.unsafe_terms:
                spec.intent = "deliver"
                spec.missing.append("destination")
            elif "find" in verbs:
                spec.intent = "find"
            else:
                spec.intent = "unsupported"
                spec.missing.append("action")
            if target.category is None:
                spec.missing.append("target")
        else:
            if destination is not None and (verbs & {"go", "bring", "deliver"} or destination.kind == "forbidden"):
                spec.intent = "go_to"
            elif "find" in verbs or handling:
                spec.intent = "find" if "find" in verbs else "deliver"
                spec.missing.append("target")
            else:
                spec.intent = "unsupported"
                spec.missing.append("action")
        spec.confidence = 1.0 if not spec.missing else 0.5
        return spec


def _place_from(ms: list[Mention]) -> PlaceRef | None:
    if not ms:
        return None
    kinds = {m.kind for m in ms}
    vals = {m.kind: m.value for m in ms}
    if "user" in kinds:
        return PlaceRef(kind="user")
    if "forbidden" in kinds:
        return PlaceRef(kind="forbidden", name=vals["forbidden"])
    if "dock" in kinds:
        return PlaceRef(kind="dock")
    room = next((m.value for m in ms if m.kind == "room"), None)
    surface = next((m.value for m in ms if m.kind == "surface"), None)
    zone = next((m.value for m in ms if m.kind == "zone"), None)
    if surface is None and zone is not None:
        surface = "desk"     # inbox/outbox/center only exist on the work desk
    if surface is not None:
        return PlaceRef(kind="surface", surface=surface, room=room, zone=zone)
    return PlaceRef(kind="room", room=room)


def parse_answer(text: str) -> dict:
    """Extract the useful bits of a short clarification answer."""
    tokens = tokenize(text)
    lang = detect_lang(tokens)
    ms = find_mentions(tokens, lang)
    info: dict = {"yes": False, "no": False, "wait": False, "ordinal": None, "colors": [], "rooms": [],
                  "surfaces": [], "zones": [], "user": False, "categories": [], "raw": text}
    for m in ms:
        if m.kind == "answer":
            info[m.value] = True
        elif m.kind == "ordinal":
            info["ordinal"] = int(m.value)
        elif m.kind == "color":
            info["colors"].append(m.value)
        elif m.kind == "room":
            info["rooms"].append((m.value, m.case))
        elif m.kind == "surface":
            info["surfaces"].append((m.value, m.case))
        elif m.kind == "zone":
            info["zones"].append(m.value)
        elif m.kind == "user":
            info["user"] = True
        elif m.kind == "category":
            info["categories"].append(m.value)
    return info


SPLIT_MARKERS = (" ardından ", " sonra da ", " sonra ", " daha sonra ", " and then ", " then ", " after that ")


def split_steps(text: str) -> list[str]:
    """Split a multi-step command into independent sub-commands.

    "Kırmızı dosyayı gelen kutusuna götür, sonra kupayı toplantı masasına götür" -> 2 commands.
    "Kırmızı dosyayı bul ve onu masaya götür" stays one command: a part is only split off
    when it names its own object and has its own verb or destination.
    """
    import re
    parts = [text]
    for mk in SPLIT_MARKERS + (";",):
        nxt = []
        for p in parts:
            nxt.extend(re.split(re.escape(mk), p, flags=re.I) if mk.strip() else [p])
        parts = nxt
    # also ", <clause>" and " ve <clause>" when both sides are full tasks
    refined = []
    for p in parts:
        refined.extend(x for x in re.split(r",\s+|\s+ve\s+|\s+and\s+", p) if x.strip())
    out: list[str] = []
    for seg in refined:
        seg = seg.strip(" ,.;")
        toks = tokenize(seg)
        ms = find_mentions(toks, detect_lang(toks))
        kinds = {m.kind for m in ms}
        verbs = {m.value for m in ms if m.kind == "verb"}
        full = "category" in kinds and (verbs & {"bring", "deliver", "pick"} or "user" in kinds)
        if out and not (full and _is_full(out[-1])):
            out[-1] = out[-1] + ", " + seg
        else:
            out.append(seg)
    out = [o for o in out if o]
    return out if len(out) > 1 else [text.strip()]


def _is_full(seg: str) -> bool:
    toks = tokenize(seg)
    ms = find_mentions(toks, detect_lang(toks))
    kinds = {m.kind for m in ms}
    verbs = {m.value for m in ms if m.kind == "verb"}
    return "category" in kinds and bool(verbs & {"bring", "deliver", "pick"} or "user" in kinds)


# ------------------------------------------------------------------ conditionals
_COND_TR = r"(?:,\s*)?\b(?:eğer\s+)?(?:yoksa|bulamazsan|bulunmazsa|olmazsa|bulamazsa)\b(?:\s+de)?\s*,?"
_COND_EN = r"(?:,|;)?\s*\b(?:otherwise|or else|if (?:there is|there's) (?:none|not one|no such \w+)|if there isn'?t one" \
           r"|if you can'?t find (?:it|one|that))\b\s*,?"


def _has_verb(seg: str) -> bool:
    toks = tokenize(seg)
    return any(m.kind == "verb" for m in find_mentions(toks, detect_lang(toks)))


def _has_object(seg: str) -> bool:
    toks = tokenize(seg)
    return any(m.kind == "category" for m in find_mentions(toks, detect_lang(toks)))


def split_conditional(text: str) -> list[dict] | None:
    """Split "A yoksa B" style commands into an ordered list of alternatives.

    Each alternative is ``{"text": <command to interpret>, "object_text": <noun phrase or None>}``.
    When an alternative names only an object ("... yoksa su şişesini"), it borrows the action and
    destination of the other part: the command is interpreted from the other part's text and the
    target is replaced by the object phrase. Returns None when the command is not conditional.

    * "Mavi kupayı bana getir, yoksa su şişesini getir."  -> try the blue mug, else the bottle
    * "Mavi kupa yoksa su şişesini bana getir."           -> same, condition first
    * "Bring me the blue mug, otherwise the water bottle." -> same in English
    """
    import re
    t = text.strip()
    m = re.match(r"^\s*if (?:there is|there's) no (.+?),\s*(.+)$", t, flags=re.I)
    if m:
        first, second = m.group(1), m.group(2)
    else:
        parts = re.split(_COND_TR, t, maxsplit=1, flags=re.I)
        if len(parts) != 2:
            parts = re.split(_COND_EN, t, maxsplit=1, flags=re.I)
        if len(parts) != 2:
            return None
        first, second = parts
    first = re.sub(r"^\s*(?:eğer|if)\s+", "", first, flags=re.I).strip(" ,.;")
    second = second.strip(" ,.;")
    if not first or not second or not _has_object(first) or not _has_object(second):
        return None
    full1, full2 = _has_verb(first), _has_verb(second)
    if not full1 and not full2:
        return None
    return [{"text": first if full1 else second, "object_text": None if full1 else first},
            {"text": second if full2 else first, "object_text": None if full2 else second}]

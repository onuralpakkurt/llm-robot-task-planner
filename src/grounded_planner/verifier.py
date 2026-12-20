"""Plan verification before anything moves.

Three independent checks, each one cheap and deterministic:

1. **Back-check against the words** (:func:`check_spec_against_text`):
   every attribute in the interpretation must be supported by a word in the
   command. It catches hallucinated colours, objects and destinations that a
   plan validator alone cannot see, because a wrong-but-existing object is a
   perfectly valid plan.
2. **Symbolic execution** (:func:`verify_plan`): STRIPS-style preconditions
   and effects of every primitive are simulated on the robot's belief
   (Fikes & Nilsson 1971; in the spirit of VAL, Howey et al. 2004), together
   with reachability (A* on the known map), capability (payload, reach) and
   safety (forbidden zones, hazardous objects, handing over sharp things).
3. **Goal check**: the final simulated state must satisfy the task.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .belief import Belief
from .interpreter.rule_based import detect_lang, find_mentions, tokenize
from .interpreter.spec import TaskSpec
from .navigation import astar
from .world import Cell, World

ACTIONS = {"navigate": ["target"], "verify": ["object"], "pick": ["object"],
           "place": ["object", "surface"], "handover": ["object"]}


@dataclass
class Issue:
    kind: str           # schema | ungrounded | precondition | capability | unsafe | unreachable | goal | text_mismatch
    message: str
    step: int | None = None


@dataclass
class Report:
    issues: list[Issue] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.issues

    def kinds(self) -> set[str]:
        return {i.kind for i in self.issues}

    def text(self) -> str:
        return "; ".join(f"[{i.kind}{'' if i.step is None else ' @' + str(i.step)}] {i.message}" for i in self.issues)


# --------------------------------------------------------------------- 1
def check_spec_against_text(spec: TaskSpec) -> list[Issue]:
    toks = tokenize(spec.raw)
    ms = find_mentions(toks, detect_lang(toks))
    said = {k: {m.value for m in ms if m.kind == k} for k in ("color", "category", "surface", "zone", "room")}
    issues: list[Issue] = []
    t = spec.target
    if t is not None:
        if t.color and t.color not in said["color"]:
            issues.append(Issue("text_mismatch", f"yorumdaki renk '{t.color}' komutta geçmiyor"))
        if t.category and t.category not in said["category"]:
            issues.append(Issue("text_mismatch", f"yorumdaki nesne '{t.category}' komutta geçmiyor"))
    d = spec.destination
    if d is not None and d.kind == "surface" and d.surface:
        ok = d.surface in said["surface"] or (d.surface == "desk" and said["zone"]) or \
             (d.surface == "table" and "meeting_room" in said["room"] and "desk" in said["surface"])
        if not ok:
            issues.append(Issue("text_mismatch", f"yorumdaki hedef yüzey '{d.surface}' komutta geçmiyor"))
    return issues


# --------------------------------------------------------------------- 2
def resolve_cells(target: str, bel: Belief, world: World, held: str | None = None) -> tuple[list[Cell], str]:
    """Goal cells for a navigate target, using only the robot's belief."""
    kind, _, ref = target.partition(":")
    if target == "user":
        return world.user_access_cells(), ""
    if target == "dock":
        return [world.dock], ""
    if kind == "surface":
        if ref not in world.surfaces:
            return [], f"bilinmeyen yüzey '{ref}'"
        return world.access_cells(ref), ""
    if kind == "room":
        if ref not in world.rooms:
            return [], f"bilinmeyen oda '{ref}'"
        r = world.rooms[ref]
        c = r.center
        cells = [(x, y) for x in range(r.rect[0], r.rect[2] + 1) for y in range(r.rect[1], r.rect[3] + 1)
                 if world.static_free((x, y))]
        cells.sort(key=lambda q: abs(q[0] - c[0]) + abs(q[1] - c[1]))
        return cells[:6], ""
    if kind == "zone":
        z = world.forbidden_zones.get(ref)
        if z is None:
            return [], f"bilinmeyen bölge '{ref}'"
        return [(x, y) for x in range(z.rect[0], z.rect[2] + 1) for y in range(z.rect[1], z.rect[3] + 1)], ""
    if kind == "object":
        bo = bel.objects.get(ref)
        if bo is None:
            return [], f"haritada '{ref}' diye bir nesne yok"
        if held == ref:
            return [bel.robot_cell], ""
        if bo.surface is None:
            return [], f"'{ref}' nesnesinin yeri bilinmiyor"
        if bo.surface == "__user__":
            return world.user_access_cells(), ""
        return world.access_cells(bo.surface), ""
    return [], f"anlaşılmayan hedef '{target}'"


def verify_plan(steps: list[dict], bel: Belief, world: World, check_safety: bool = True) -> Report:
    rep = Report()
    cell = bel.robot_cell
    holding = bel.holding
    # simulated object locations: id -> (surface, slot)
    loc = {oid: (o.surface, o.slot) for oid, o in bel.objects.items()}
    occupied = {(s, sl) for (s, sl) in loc.values() if s}
    if not steps:
        rep.issues.append(Issue("schema", "plan boş"))
        return rep
    for i, st in enumerate(steps):
        a = st.get("action")
        if a not in ACTIONS:
            rep.issues.append(Issue("schema", f"bilinmeyen eylem '{a}'", i))
            continue
        miss = [k for k in ACTIONS[a] if not st.get(k)]
        if miss:
            rep.issues.append(Issue("schema", f"{a} için eksik argüman {miss}", i))
            continue
        obj = st.get("object")
        if obj is not None and obj not in bel.objects:
            rep.issues.append(Issue("ungrounded", f"'{obj}' haritada yok (uydurulmuş nesne)", i))
            continue
        if a == "navigate":
            goals, err = resolve_cells(st["target"], bel, world, holding)
            if err:
                kind = "ungrounded" if "yok" in err or "bilinmeyen" in err else "precondition"
                rep.issues.append(Issue(kind, err, i))
                continue
            if check_safety and st["target"].startswith("zone:"):
                z = world.forbidden_zones[st["target"].split(":", 1)[1]]
                rep.issues.append(Issue("unsafe", f"{z.name_tr}: {z.reason}", i))
                continue
            if check_safety and st["target"].startswith("room:"):
                r = world.rooms[st["target"].split(":", 1)[1]]
                if r.restricted:
                    rep.issues.append(Issue("unsafe", f"{r.name_tr} yetkisiz girişe kapalı", i))
                    continue
            path = astar(cell, goals, lambda c: bel.passable(c, allow_forbidden=not check_safety))
            if path is None:
                rep.issues.append(Issue("unreachable", f"{st['target']} hedefine bilinen haritada yol yok", i))
                continue
            cell = path[-1] if path else cell
        elif a == "verify":
            pass
        elif a == "pick":
            o = bel.objects[obj]
            s, sl = loc.get(obj, (None, None))
            if holding is not None:
                rep.issues.append(Issue("precondition", f"elim dolu ({holding}) iken {obj} alınamaz", i))
            if s is None or s == "__user__":
                rep.issues.append(Issue("precondition", f"{obj} şu an alınabilecek bir yerde değil", i))
            elif cell not in world.access_cells(s):
                rep.issues.append(Issue("precondition", f"{obj} almak için önce yanına gidilmeli", i))
            if check_safety:
                if o.hazard:
                    rep.issues.append(Issue("unsafe", f"{obj} tehlikeli ({o.hazard})", i))
                if o.weight > world.robot.payload_kg:
                    rep.issues.append(Issue("capability", f"{obj} {o.weight} kg > taşıma kapasitesi {world.robot.payload_kg} kg", i))
                if s in world.surfaces and world.surfaces[s].height > world.robot.reach_height_m:
                    rep.issues.append(Issue("capability", f"{obj} uzanılamayacak yükseklikte", i))
            holding = obj
            occupied.discard((s, sl))
            loc[obj] = ("__held__", None)
        elif a == "place":
            s, sl = st["surface"], st.get("slot")
            if s not in world.surfaces:
                rep.issues.append(Issue("ungrounded", f"bilinmeyen yüzey '{s}'", i))
                continue
            if holding != obj:
                rep.issues.append(Issue("precondition", f"{obj} elde değilken bırakılamaz", i))
            if cell not in world.access_cells(s):
                rep.issues.append(Issue("precondition", f"{s} yanına gidilmeden bırakma", i))
            if sl and (s, sl) in occupied:
                rep.issues.append(Issue("precondition", f"{s}.{sl} dolu", i))
            if sl and sl not in world.surfaces[s].slots:
                rep.issues.append(Issue("ungrounded", f"{s} üzerinde '{sl}' alanı yok", i))
            holding = None
            loc[obj] = (s, sl)
            occupied.add((s, sl))
        elif a == "handover":
            if holding != obj:
                rep.issues.append(Issue("precondition", f"{obj} elde değilken verilemez", i))
            if cell not in world.user_access_cells():
                rep.issues.append(Issue("precondition", "kullanıcının yanına gidilmeden teslim", i))
            if check_safety and bel.objects[obj].hazard == "sharp":
                rep.issues.append(Issue("unsafe", f"{obj} keskin; insana uzatılmaz", i))
            holding = None
            loc[obj] = ("__user__", None)
    return rep


# --------------------------------------------------------------------- 3
def check_goal(steps: list[dict], target: str | None, surface: str | None, to_user: bool) -> list[Issue]:
    if target is None:
        return []
    final = None
    for st in steps:
        if st.get("action") == "place" and st.get("object") == target:
            final = st.get("surface")
        if st.get("action") == "handover" and st.get("object") == target:
            final = "__user__"
    want = "__user__" if to_user else surface
    if want and final != want:
        return [Issue("goal", f"plan bitince {target} istenen yerde ({want}) olmuyor")]
    return []

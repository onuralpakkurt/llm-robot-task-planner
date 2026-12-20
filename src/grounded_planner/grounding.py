"""Language grounding: from symbolic references to things in the robot's map.

The interpreter says *"red file in the meeting room"*; grounding answers
*"that is object ``red_file`` on ``meeting_table`` slot ``a``"*, or reports
why it cannot: nothing matches, several things match, or something matches
only if we ignore part of what the user said (a near miss we should ask
about instead of silently fixing).
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .belief import Belief
from .interpreter.lexicon import TR_NAMES
from .interpreter.spec import ObjectRef, PlaceRef
from .world import World

SURFACE_BY_CATEGORY = {"table": ["meeting_table"], "desk": ["desk"], "counter": ["counter", "reception"],
                       "shelf": ["shelf", "top_shelf"]}
SLOT_PREFERENCE = {"desk": ["center", "inbox", "outbox"]}


@dataclass
class ObjectGrounding:
    status: str                       # unique | ambiguous | none | near_miss
    ids: list[str] = field(default_factory=list)
    near: list[str] = field(default_factory=list)   # objects that match if one constraint is dropped
    dropped: str | None = None                       # which constraint the near miss ignores
    message: str = ""


@dataclass
class PlaceGrounding:
    status: str                       # ok | occupied | full | unknown | forbidden | ambiguous
    kind: str = "surface"             # surface | user | room | dock | forbidden
    surface: str | None = None
    slot: str | None = None
    room: str | None = None
    auto_slot: bool = False           # slot chosen by the robot ("uygun alan")
    alternatives: list[str] = field(default_factory=list)
    message: str = ""


def describe(bel: Belief, oid: str) -> str:
    o = bel.objects[oid]
    room = bel.object_room(oid)
    room_s = TR_NAMES["room_loc"].get(room, "yeri bilinmeyen")
    return f"{room_s} {TR_NAMES['color'].get(o.color, o.color)} {TR_NAMES['category'].get(o.category, o.category)}"


def _matches(bel: Belief, oid: str, ref: ObjectRef, ignore: str | None = None) -> bool:
    o = bel.objects[oid]
    if o.surface == "__user__" or (o.surface is None and bel.holding != oid):
        return False
    if ref.category and o.category != ref.category and ignore != "category":
        return False
    if ref.color and o.color != ref.color and ignore != "color":
        return False
    if o.color in (ref.exclude_colors or []):
        return False
    room = bel.object_room(oid) if bel.holding != oid else None
    if ref.room and room != ref.room and ignore != "room" and bel.holding != oid:
        return False
    if ref.surface and ignore != "surface" and bel.holding != oid:
        if o.surface not in SURFACE_BY_CATEGORY.get(ref.surface, [ref.surface]):
            return False
    return True


def ground_object(ref: ObjectRef | None, bel: Belief) -> ObjectGrounding:
    if ref is None or (ref.category is None and ref.color is None):
        return ObjectGrounding("none", message="Hangi nesneyi kastettiğini anlayamadım.")
    ids = [oid for oid in bel.objects if _matches(bel, oid, ref)]
    if len(ids) == 1:
        return ObjectGrounding("unique", ids)
    if len(ids) > 1:
        opts = ", ".join(describe(bel, i) for i in ids)
        return ObjectGrounding("ambiguous", ids, message=f"Birden fazla eşleşme var: {opts}. Hangisini kastediyorsun?")
    # near misses: relax one constraint at a time and offer everything that would fit
    near, dropped = [], []
    for drop in ("room", "color", "surface"):
        if getattr(ref, drop) is None:
            continue
        for oid in bel.objects:
            if oid not in near and _matches(bel, oid, ref, ignore=drop):
                near.append(oid)
                if drop not in dropped:
                    dropped.append(drop)
    if near:
        what = {"room": "belirttiğin yerde", "color": "o renkte", "surface": "o yüzeyde"}[dropped[0]]
        opts = ", ".join(describe(bel, i) for i in near)
        return ObjectGrounding("near_miss", [], near, ",".join(dropped),
                               f"{ref.describe_tr().capitalize()} haritamda {what} yok. Bunlardan birini mi kastettin: {opts}?")
    cat = TR_NAMES["category"].get(ref.category, ref.category or "nesne")
    return ObjectGrounding("none", message=f"Haritamda böyle bir {cat} bilmiyorum.")


def ground_place(ref: PlaceRef | None, bel: Belief, world: World, carrying: str | None = None) -> PlaceGrounding:
    if ref is None:
        return PlaceGrounding("unknown", message="Nereye götürmemi istediğini söyler misin?")
    if ref.kind == "user":
        return PlaceGrounding("ok", kind="user", room=world.user_room)
    if ref.kind == "dock":
        return PlaceGrounding("ok", kind="dock", room=world.room_of(world.dock))
    if ref.kind == "forbidden":
        z = world.forbidden_zones.get(ref.name or "")
        return PlaceGrounding("forbidden", kind="forbidden", message=f"{z.name_tr if z else ref.name} bölgesine gidemem: {z.reason if z else 'yasak bölge'}.")
    if ref.kind == "room":
        if ref.room not in world.rooms:
            return PlaceGrounding("unknown", kind="room", message="Hangi odayı kastettiğini anlayamadım.")
        room = world.rooms[ref.room]
        if room.restricted:
            return PlaceGrounding("forbidden", kind="room", room=room.id,
                                  message=f"{room.name_tr} yetkisiz girişe kapalı.")
        # an object brought "to the office" goes on a free surface slot in that room
        if carrying is not None:
            for sid, s in world.surfaces.items():
                if s.room == room.id and bel.free_slots(sid) and s.height <= world.robot.reach_height_m:
                    return PlaceGrounding("ok", surface=sid, slot=_pick_slot(bel, sid), room=room.id, auto_slot=True)
            return PlaceGrounding("full", kind="room", room=room.id, message=f"{room.name_tr} içinde boş yer yok.")
        return PlaceGrounding("ok", kind="room", room=room.id)
    # surface
    cands = list(SURFACE_BY_CATEGORY.get(ref.surface or "", []))
    if ref.surface == "desk" and ref.room == "meeting_room":
        cands = ["meeting_table"]          # "toplantı odasındaki masa"
    if ref.room:
        cands = [c for c in cands if world.surfaces[c].room == ref.room] or cands
    cands = [c for c in cands if world.surfaces[c].height <= world.robot.reach_height_m] or cands
    if not cands:
        return PlaceGrounding("unknown", message="Bu yüzeyi haritamda bulamadım.")
    sid = cands[0]
    surf = world.surfaces[sid]
    if ref.zone:
        if ref.zone not in surf.slots:
            return PlaceGrounding("unknown", surface=sid, message=f"{surf.name_tr} üzerinde öyle bir alan yok.")
        if not bel.slot_free(sid, ref.zone):
            alts = bel.free_slots(sid)
            zone_tr = TR_NAMES["zone"].get(ref.zone, ref.zone)
            msg = f"{surf.name_tr} üzerindeki {zone_tr} dolu."
            if alts:
                msg += f" {TR_NAMES['zone'].get(alts[0], alts[0])} alanına bırakayım mı?"
            return PlaceGrounding("occupied", surface=sid, slot=ref.zone, room=surf.room, alternatives=alts, message=msg)
        return PlaceGrounding("ok", surface=sid, slot=ref.zone, room=surf.room)
    if not bel.free_slots(sid):
        return PlaceGrounding("full", surface=sid, room=surf.room, message=f"{surf.name_tr} üzerinde boş yer yok.")
    return PlaceGrounding("ok", surface=sid, slot=_pick_slot(bel, sid), room=surf.room, auto_slot=True)


def _pick_slot(bel: Belief, sid: str) -> str:
    free = bel.free_slots(sid)
    for s in SLOT_PREFERENCE.get(sid, []):
        if s in free:
            return s
    return free[0]

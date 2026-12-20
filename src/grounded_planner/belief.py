"""The robot's own semantic map (what it *believes* about the world).

It starts from a prior map (e.g. built during an earlier mapping run) that can
be stale, and is updated only through perception. Colour is decided by a
majority vote over the detections seen so far, so one confused detection does
not flip the belief.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field

from .perception import Detection
from .world import Cell, World


@dataclass
class BeliefObject:
    id: str
    category: str
    color: str                     # prior / current best colour
    weight: float                  # from the object database (may be unknown -> 0)
    surface: str | None
    slot: str | None
    hazard: str | None = None
    votes: Counter = field(default_factory=Counter)
    last_seen: int = -1
    missing_from: set = field(default_factory=set)  # surfaces where we looked and did not see it

    def observed_color(self, min_votes: int = 1) -> str | None:
        if sum(self.votes.values()) < min_votes:
            return None
        return self.votes.most_common(1)[0][0]


class Belief:
    def __init__(self, world: World, prior_objects: dict | None = None):
        # ``world`` is used only for the static layout (rooms, walls, surfaces).
        self.static = world
        self.objects: dict[str, BeliefObject] = {}
        src = prior_objects if prior_objects is not None else {
            oid: dict(category=o.category, color=o.color, weight=o.weight, surface=o.surface,
                      slot=o.slot, hazard=o.hazard)
            for oid, o in world.objects.items()
        }
        for oid, o in src.items():
            self.objects[oid] = BeliefObject(oid, o["category"], o["color"], o.get("weight", 0.0),
                                             o.get("surface"), o.get("slot"), o.get("hazard"))
        self.known_blocked: set[Cell] = set()
        self.locked_doors: set[str] = {d.id for d in world.doors.values() if d.locked}
        self.holding: str | None = None
        self.robot_cell: Cell = world.robot.cell
        self.recent_detections: list[Detection] = []

    # ----------------------------------------------------------- updates
    def update_detections(self, dets: list[Detection], tick: int) -> None:
        self.recent_detections = dets
        for d in dets:
            bo = self.objects.get(d.track_id)
            if bo is None:
                bo = BeliefObject(d.track_id, d.category, d.color, 0.0, d.surface, d.slot)
                self.objects[d.track_id] = bo
            if (bo.surface, bo.slot) != (d.surface, d.slot):
                # object was found somewhere else than the map said
                bo.votes.clear()
            bo.surface, bo.slot = d.surface, d.slot
            bo.votes[d.color] += 1
            bo.last_seen = tick
            bo.missing_from.discard(d.surface)
            if sum(bo.votes.values()) >= 2:
                bo.color = bo.votes.most_common(1)[0][0]

    def mark_missing(self, oid: str, surface: str) -> None:
        bo = self.objects[oid]
        bo.missing_from.add(surface)
        if bo.surface == surface:
            bo.surface, bo.slot = None, None  # location unknown now
            bo.votes.clear()

    def update_obstacles(self, cell: Cell, rng: int, blocked: set, locked: set) -> None:
        for c in list(self.known_blocked):
            if abs(c[0] - cell[0]) + abs(c[1] - cell[1]) <= rng and c not in blocked:
                self.known_blocked.discard(c)
        self.known_blocked |= blocked
        for d in self.static.doors.values():
            if abs(d.cell[0] - cell[0]) + abs(d.cell[1] - cell[1]) <= rng:
                if d.id in locked:
                    self.locked_doors.add(d.id)
                else:
                    self.locked_doors.discard(d.id)

    # ----------------------------------------------------------- queries
    def passable(self, c: Cell, allow_forbidden: bool = False) -> bool:
        w = self.static
        if not w.static_free(c) or c in self.known_blocked or c == w.user_cell:
            return False
        d = w.door_at(c)
        if d and d.id in self.locked_doors:
            return False
        if not allow_forbidden and w.forbidden_zone_at(c):
            return False
        return True

    def object_room(self, oid: str) -> str | None:
        bo = self.objects.get(oid)
        if bo is None or bo.surface is None:
            return None
        if bo.surface == "__user__":
            return self.static.user_room
        return self.static.surfaces[bo.surface].room

    def slot_free(self, surface: str, slot: str) -> bool:
        return all(not (o.surface == surface and o.slot == slot) for o in self.objects.values())

    def free_slots(self, surface: str) -> list[str]:
        return [s for s in self.static.surfaces[surface].slots if self.slot_free(surface, s)]

"""Simulated camera + object detector.

This stands in for a real VLM / open-vocabulary detector (e.g. OWL-ViT,
Grounding DINO). It is deliberately imperfect so that experiments can show
what happens when the plan trusts language or a stale map over evidence:

* an object is only seen if it is in the robot's room and within range,
* a "close-up look" (``focus``) at a few objects cuts their colour confusion by
  ``close_factor``. It stands for moving the camera closer, zooming or changing
  the viewing angle, which in a real robot costs time but gives a cleaner view,
* each object is detected with probability ``p_detect``,
* the colour can be confused (red<->orange, blue<->green, ...) with
  probability ``p_color_confusion``; confused detections tend to have lower
  confidence, but the ranges overlap so a threshold alone is not enough.

Detections carry the object's track id. In a real system that would come from
a tracker / re-identification module; here it is a stated simplification.
"""
from __future__ import annotations

import random
from dataclasses import dataclass

from .world import World

CONFUSABLE = {
    "red": "orange", "orange": "red",
    "blue": "green", "green": "blue",
    "black": "gray", "gray": "black",
    "white": "gray",
}


@dataclass
class Detection:
    track_id: str
    category: str
    color: str
    confidence: float
    surface: str | None
    slot: str | None
    tick: int


class Detector:
    def __init__(self, rng: random.Random, p_detect: float = 0.95, p_color_confusion: float = 0.05,
                 close_factor: float = 0.25):
        self.rng = rng
        self.p_detect = p_detect
        self.p_color_confusion = p_color_confusion
        self.close_factor = close_factor
        self.focus: set[str] = set()     # objects currently looked at from close up

    def observe(self, world: World, tick: int) -> list[Detection]:
        rc = world.robot.cell
        room = world.room_of(rc)
        dets: list[Detection] = []
        for o in world.objects.values():
            if o.held or o.surface is None or o.surface == "__user__":
                continue
            if world.surfaces[o.surface].room != room:
                continue
            ox, oy = world.surfaces[o.surface].slots[o.slot]
            if abs(ox - rc[0]) + abs(oy - rc[1]) > world.robot.sensor_range:
                continue
            if self.rng.random() > self.p_detect:
                continue
            color = o.color
            p_conf = self.p_color_confusion * (self.close_factor if o.id in self.focus else 1.0)
            if self.rng.random() < p_conf and o.color in CONFUSABLE:
                color = CONFUSABLE[o.color]
                conf = self.rng.uniform(0.40, 0.80)
            else:
                conf = self.rng.uniform(0.60, 0.97)
            dets.append(Detection(o.id, o.category, color, round(conf, 2), o.surface, o.slot, tick))
        return dets

    def sense_obstacles(self, world: World) -> tuple[set, set]:
        """Blocked cells and locked doors within ``obstacle_range`` (ground truth)."""
        rc = world.robot.cell
        r = world.robot.obstacle_range
        blocked, locked = set(), set()
        for x in range(rc[0] - r, rc[0] + r + 1):
            for y in range(rc[1] - r, rc[1] + r + 1):
                c = (x, y)
                if abs(x - rc[0]) + abs(y - rc[1]) > r or not world.in_bounds(c):
                    continue
                if c in world.dynamic_blocked or c in world.people.values():
                    blocked.add(c)
                d = world.door_at(c)
                if d and d.locked:
                    locked.add(d.id)
        return blocked, locked

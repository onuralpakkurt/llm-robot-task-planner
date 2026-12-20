"""Ground-truth world model of the simulated office.

The :class:`World` is the *truth*. The robot never reads it directly for
decisions; it only sees it through :mod:`perception` and keeps its own
:class:`~grounded_planner.belief.Belief`. Experiments compare what the robot
believed with what really happened here.
"""
from __future__ import annotations

import copy
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

import yaml

Cell = tuple[int, int]

FREE, WALL, FURNITURE = 0, 1, 2


@dataclass
class Room:
    id: str
    name_tr: str
    name_en: str
    rect: tuple[int, int, int, int]
    restricted: bool = False

    def contains(self, cell: Cell) -> bool:
        x0, y0, x1, y1 = self.rect
        return x0 <= cell[0] <= x1 and y0 <= cell[1] <= y1

    @property
    def center(self) -> Cell:
        x0, y0, x1, y1 = self.rect
        return ((x0 + x1) // 2, (y0 + y1) // 2)


@dataclass
class Door:
    id: str
    cell: Cell
    rooms: tuple[str, str]
    locked: bool = False


@dataclass
class Zone:
    id: str
    name_tr: str
    rect: tuple[int, int, int, int]
    reason: str

    def contains(self, cell: Cell) -> bool:
        x0, y0, x1, y1 = self.rect
        return x0 <= cell[0] <= x1 and y0 <= cell[1] <= y1


@dataclass
class Surface:
    id: str
    name_tr: str
    category: str
    room: str
    rect: tuple[int, int, int, int]
    height: float
    slots: dict[str, tuple[float, float]]

    def cells(self) -> Iterable[Cell]:
        x0, y0, x1, y1 = self.rect
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                yield (x, y)


@dataclass
class WorldObject:
    id: str
    category: str
    color: str
    weight: float
    surface: str | None = None
    slot: str | None = None
    held: bool = False
    hazard: str | None = None


@dataclass
class RobotState:
    cell: Cell
    payload_kg: float = 5.0
    reach_height_m: float = 1.4
    sensor_range: int = 9
    obstacle_range: int = 4
    holding: str | None = None
    heading: tuple[int, int] = (1, 0)


@dataclass
class World:
    name: str
    width: int
    height: int
    grid: list[list[int]]
    rooms: dict[str, Room]
    doors: dict[str, Door]
    surfaces: dict[str, Surface]
    objects: dict[str, WorldObject]
    forbidden_zones: dict[str, Zone]
    robot: RobotState
    dock: Cell
    user_cell: Cell
    user_room: str
    dynamic_blocked: set[Cell] = field(default_factory=set)
    people: dict[str, Cell] = field(default_factory=dict)

    # ------------------------------------------------------------------ build
    @classmethod
    def from_yaml(cls, path: str | Path) -> "World":
        with open(path, encoding="utf-8") as f:
            data = yaml.safe_load(f)
        return cls.from_dict(data)

    @classmethod
    def from_dict(cls, d: dict) -> "World":
        w, h = d["width"], d["height"]
        grid = [[WALL for _ in range(w)] for _ in range(h)]
        rooms = {}
        for rid, r in d["rooms"].items():
            room = Room(rid, r["name_tr"], r.get("name_en", rid), tuple(r["rect"]), r.get("restricted", False))
            rooms[rid] = room
            x0, y0, x1, y1 = room.rect
            for y in range(y0, y1 + 1):
                for x in range(x0, x1 + 1):
                    grid[y][x] = FREE
        doors = {}
        for did, dd in d.get("doors", {}).items():
            cell = tuple(dd["cell"])
            doors[did] = Door(did, cell, tuple(dd["rooms"]), dd.get("locked", False))
            grid[cell[1]][cell[0]] = FREE
        surfaces = {}
        for sid, s in d.get("surfaces", {}).items():
            surf = Surface(sid, s["name_tr"], s["category"], s["room"], tuple(s["rect"]), float(s["height"]),
                           {k: tuple(v) for k, v in s["slots"].items()})
            surfaces[sid] = surf
            for (x, y) in surf.cells():
                grid[y][x] = FURNITURE
        objects = {}
        for oid, o in d.get("objects", {}).items():
            surf, slot = o["at"]
            objects[oid] = WorldObject(oid, o["category"], o["color"], float(o["weight"]), surf, slot,
                                       hazard=o.get("hazard"))
        zones = {zid: Zone(zid, z["name_tr"], tuple(z["rect"]), z["reason"])
                 for zid, z in d.get("forbidden_zones", {}).items()}
        rb = d["robot"]
        robot = RobotState(tuple(rb["start"]), rb.get("payload_kg", 5.0), rb.get("reach_height_m", 1.4),
                           rb.get("sensor_range", 9), rb.get("obstacle_range", 4))
        user = d.get("user", {"cell": rb["start"], "room": "corridor"})
        return cls(d.get("name", "world"), w, h, grid, rooms, doors, surfaces, objects, zones, robot,
                   tuple(d.get("dock", rb["start"])), tuple(user["cell"]), user["room"])

    def clone(self) -> "World":
        return copy.deepcopy(self)

    # ------------------------------------------------------------- queries
    def in_bounds(self, c: Cell) -> bool:
        return 0 <= c[0] < self.width and 0 <= c[1] < self.height

    def static_free(self, c: Cell) -> bool:
        return self.in_bounds(c) and self.grid[c[1]][c[0]] == FREE

    def door_at(self, c: Cell) -> Door | None:
        for d in self.doors.values():
            if d.cell == c:
                return d
        return None

    def is_blocked_truth(self, c: Cell) -> bool:
        """True if the cell cannot be entered right now (ground truth)."""
        if not self.static_free(c):
            return True
        if c in self.dynamic_blocked or c == self.user_cell:
            return True
        if c in self.people.values():
            return True
        d = self.door_at(c)
        return bool(d and d.locked)

    def room_of(self, c: Cell) -> str | None:
        for r in self.rooms.values():
            if r.contains(c):
                return r.id
        d = self.door_at(c)
        if d:
            return d.rooms[1]  # doors count as the outer (corridor-side) room
        return None

    def forbidden_zone_at(self, c: Cell) -> Zone | None:
        for z in self.forbidden_zones.values():
            if z.contains(c):
                return z
        return None

    def access_cells(self, surface_id: str) -> list[Cell]:
        """Free cells 4-adjacent to a surface, inside the surface's room."""
        s = self.surfaces[surface_id]
        room = self.rooms[s.room]
        out = []
        for (x, y) in s.cells():
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                c = (x + dx, y + dy)
                if self.static_free(c) and room.contains(c) and c not in out and c != self.user_cell:
                    out.append(c)
        return out

    def user_access_cells(self) -> list[Cell]:
        x, y = self.user_cell
        return [c for c in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)) if self.static_free(c)]

    def adjacent_to_surface(self, cell: Cell, surface_id: str) -> bool:
        return cell in self.access_cells(surface_id)

    def objects_on(self, surface_id: str) -> list[WorldObject]:
        return [o for o in self.objects.values() if o.surface == surface_id and not o.held]

    def slot_occupant(self, surface_id: str, slot: str) -> WorldObject | None:
        for o in self.objects.values():
            if o.surface == surface_id and o.slot == slot and not o.held:
                return o
        return None

    def object_room(self, oid: str) -> str | None:
        o = self.objects[oid]
        if o.held:
            return self.room_of(self.robot.cell)
        if o.surface is None:
            return None
        return self.surfaces[o.surface].room

    def object_xy(self, oid: str) -> tuple[float, float]:
        o = self.objects[oid]
        if o.held:
            return float(self.robot.cell[0]), float(self.robot.cell[1])
        if o.surface == "__user__":
            return float(self.user_cell[0]), float(self.user_cell[1])
        return self.surfaces[o.surface].slots[o.slot]

    def ascii(self) -> str:
        chars = {FREE: ".", WALL: "#", FURNITURE: "T"}
        lines = []
        for y in range(self.height):
            row = ""
            for x in range(self.width):
                c = (x, y)
                ch = chars[self.grid[y][x]]
                if self.door_at(c):
                    ch = "L" if self.door_at(c).locked else "D"
                if self.forbidden_zone_at(c):
                    ch = "S"
                if c in self.dynamic_blocked:
                    ch = "X"
                if c == self.user_cell:
                    ch = "U"
                if c == self.robot.cell:
                    ch = "R"
                row += ch
            lines.append(row)
        return "\n".join(lines)

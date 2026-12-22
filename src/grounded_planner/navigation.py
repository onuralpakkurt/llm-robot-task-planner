"""A* path planning on the 4-connected grid (Hart, Nilsson & Raphael, 1968)."""
from __future__ import annotations

import heapq
from typing import Callable

from .world import Cell


def astar(start: Cell, goals: list[Cell], passable: Callable[[Cell], bool],
          trace: list[Cell] | None = None) -> list[Cell] | None:
    """Shortest path from ``start`` to the nearest of ``goals``.

    Returns the list of cells *after* ``start`` (empty if already at a goal),
    or ``None`` if no goal is reachable. If ``trace`` is a list, every expanded
    cell is appended to it in order (the interface draws the search with it).
    """
    goal_set = set(goals)
    if not goal_set:
        return None
    if start in goal_set:
        return []

    def h(c: Cell) -> int:
        return min(abs(c[0] - g[0]) + abs(c[1] - g[1]) for g in goal_set)

    open_heap = [(h(start), 0, start)]
    came: dict[Cell, Cell] = {}
    cost = {start: 0}
    while open_heap:
        _, g, cur = heapq.heappop(open_heap)
        if trace is not None and g <= cost.get(cur, 1 << 30):
            trace.append(cur)
        if cur in goal_set:
            path = [cur]
            while path[-1] in came and came[path[-1]] != start:
                path.append(came[path[-1]])
            return list(reversed(path))
        if g > cost.get(cur, 1 << 30):
            continue
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = (cur[0] + dx, cur[1] + dy)
            if not passable(nb):
                continue
            ng = g + 1
            if ng < cost.get(nb, 1 << 30):
                cost[nb] = ng
                came[nb] = cur
                heapq.heappush(open_heap, (ng + h(nb), ng, nb))
    return None

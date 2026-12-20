"""Minimal Behavior Tree engine (Colledanchise & Ögren, 2018).

Only what the executor needs: Sequence and Fallback with memory, leaf nodes
that can return RUNNING across ticks, and a ``trace`` of which leaf is
active so the UI can highlight it. Every leaf receives the agent as context.
"""
from __future__ import annotations

from enum import Enum


class Status(str, Enum):
    SUCCESS = "SUCCESS"
    FAILURE = "FAILURE"
    RUNNING = "RUNNING"


class Node:
    def __init__(self, name: str):
        self.name = name
        self.status: Status | None = None
        self.failure_reason: str = ""

    def tick(self, ctx) -> Status:
        self.status = self._tick(ctx)
        return self.status

    def _tick(self, ctx) -> Status:  # pragma: no cover - abstract
        raise NotImplementedError

    def reset(self) -> None:
        self.status = None
        self.failure_reason = ""

    def active_leaf(self) -> "Node | None":
        return self if self.status == Status.RUNNING else None

    def walk(self):
        yield self


class Composite(Node):
    def __init__(self, name: str, children: list[Node]):
        super().__init__(name)
        self.children = children
        self.idx = 0

    def reset(self) -> None:
        super().reset()
        self.idx = 0
        for c in self.children:
            c.reset()

    def active_leaf(self):
        if self.status != Status.RUNNING or self.idx >= len(self.children):
            return None
        return self.children[self.idx].active_leaf()

    def walk(self):
        yield self
        for c in self.children:
            yield from c.walk()


class Sequence(Composite):
    """Ticks children in order; fails as soon as one fails (with memory)."""

    def _tick(self, ctx) -> Status:
        while self.idx < len(self.children):
            child = self.children[self.idx]
            st = child.tick(ctx)
            if st == Status.RUNNING:
                return st
            if st == Status.FAILURE:
                self.failure_reason = child.failure_reason
                return st
            self.idx += 1
        return Status.SUCCESS


class Fallback(Composite):
    """Tries children in order until one succeeds (with memory)."""

    def _tick(self, ctx) -> Status:
        reasons = []
        while self.idx < len(self.children):
            child = self.children[self.idx]
            st = child.tick(ctx)
            if st == Status.RUNNING:
                return st
            if st == Status.SUCCESS:
                return st
            reasons.append(child.failure_reason)
            self.idx += 1
        self.failure_reason = reasons[-1] if reasons else "fallback exhausted"
        return Status.FAILURE


class Leaf(Node):
    """A leaf whose behaviour is a generator-free state machine in ``update``."""

    def __init__(self, name: str, step_index: int | None = None):
        super().__init__(name)
        self.step_index = step_index
        self.started = False

    def reset(self) -> None:
        super().reset()
        self.started = False

    def _tick(self, ctx) -> Status:
        if not self.started:
            self.started = True
            ctx.on_leaf_start(self)
            st = self.start(ctx)
            if st is not None:
                return self._finish(ctx, st)
        return self._finish(ctx, self.update(ctx))

    def _finish(self, ctx, st: Status) -> Status:
        if st != Status.RUNNING:
            ctx.on_leaf_end(self, st)
        return st

    def start(self, ctx) -> Status | None:
        return None

    def update(self, ctx) -> Status:  # pragma: no cover - abstract
        raise NotImplementedError

    def fail(self, reason: str) -> Status:
        self.failure_reason = reason
        return Status.FAILURE

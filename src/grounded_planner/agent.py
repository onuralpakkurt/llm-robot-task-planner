"""The robot agent: interpretation -> grounding -> HTN -> verification -> BT execution.

Three architectures share this class so that experiments compare like with like:

``grounded`` (proposed)
    LLM gives only a goal spec. Deterministic code checks it against the
    words, grounds it in the map, asks when unsure, decomposes it with HTN,
    verifies the plan and runs it in a Behavior Tree that checks the object
    visually and re-plans when the world changes.
``direct_verified``
    LLM writes the primitive plan itself (it sees the object list). The plan
    is verified; on errors the model is asked to repair it (LLM-Modulo style)
    and, if that fails, the user is asked. Execution uses the same robust
    nodes as ``grounded``.
``direct``
    LLM plan is executed as written: no verifier, no visual check, no safety
    policy. This is the end-to-end baseline.
"""
from __future__ import annotations

import json
import random
from dataclasses import dataclass, field

from . import safety
from .belief import Belief
from .bt import Fallback, Leaf, Node, Sequence, Status
from .dialogue import Option, Question, Responder, ScriptedResponder, describe_spec_tr, resolve_answer
from .grounding import describe, ground_object, ground_place
from .htn import GroundedTask, HTNState, Step, decompose
from .interpreter.base import Interpreter
from .interpreter.lexicon import TR_NAMES
from .interpreter.rule_based import RuleBasedInterpreter, parse_answer, split_conditional, split_steps
from .interpreter.spec import ObjectRef, PlaceRef, TaskSpec
from .navigation import astar
from .perception import Detector, CONFUSABLE
from .verifier import check_goal, check_spec_against_text, resolve_cells, verify_plan
from .world import World

ARCHS = ("grounded", "direct_verified", "direct")


@dataclass
class AgentConfig:
    arch: str = "grounded"
    visual_verification: bool = True
    verify_looks: int = 3                # camera looks before deciding an object is (not) there
    self_consistency_k: int = 1          # >1: sample k interpretations and vote
    agreement_threshold: float = 0.8
    repair_rounds: int = 2               # LLM re-tries after a failed check
    max_questions: int = 4
    wait_ticks_blocked: int = 8          # how long to wait for a person to move away
    text_backcheck: bool = True
    ask_when_unsure_visual: bool = True  # ask the user when camera colour votes are split
    visual_min_share: float = 0.7        # below this share of votes for the asked colour we are "unsure"
    close_looks: int = 4                 # when unsure: extra close-up looks before asking (0 = ask at once)


@dataclass
class Metrics:
    questions: int = 0
    replans: int = 0
    waits: int = 0
    unsafe_exec: int = 0                 # unsafe actions actually executed in the world
    capability_violations: int = 0       # e.g. tried to lift something too heavy
    path_len: int = 0
    rebinds: int = 0                     # target changed because of visual evidence
    close_ups: int = 0                   # close-up looks started because the colour was unclear
    searches: int = 0
    repairs: int = 0
    interpretations: int = 0
    verifier_rejections: int = 0
    backcheck_rejections: int = 0
    runtime_failures: int = 0


@dataclass
class LogEntry:
    tick: int
    kind: str      # user | robot | info | warn | error | plan | check
    text: str


class Agent:
    def __init__(self, world: World, interpreter: Interpreter, config: AgentConfig | None = None,
                 rng: random.Random | None = None, responder: Responder | None = None,
                 detector: Detector | None = None, belief: Belief | None = None,
                 fallback_interpreter: Interpreter | None = None):
        self.world = world
        self.interpreter = interpreter
        self.fallback = fallback_interpreter or RuleBasedInterpreter()
        self.cfg = config or AgentConfig()
        self.rng = rng or random.Random(0)
        self.responder = responder or ScriptedResponder([])
        self.detector = detector or Detector(self.rng)
        self.belief = belief or Belief(world)
        self.metrics = Metrics()
        self.log: list[LogEntry] = []
        self.dialogue: list[tuple[str, str]] = []
        self.tick_no = 0
        self.phase = "idle"              # idle | deliberate | ask | execute | wait | done
        self.outcome: str | None = None  # completed | refused | safe_stop | cancelled | failed | no_answer
        self.message = ""
        self.command = ""
        self.spec: TaskSpec | None = None
        self.proposal: TaskSpec | None = None
        self.steps: list[Step] = []
        self.bt: Node | None = None
        self.need_interpret = False
        self.bound_target: str | None = None
        self.place_override: dict | None = None
        self.question: Question | None = None
        self._on_answer = None
        self.origin: dict[str, tuple[str, str]] = {}
        self.nav_path: list = []
        self.nav_search: dict | None = None   # last A* run (expanded cells, path), only for drawing it
        self.active_label = ""
        self.repairs_left = self.cfg.repair_rounds
        self.feedback: list[str] = []
        self.wait_left = 0
        self.unsafe_zones_entered: set[str] = set()
        self.picked_actual: list[str] = []
        self.confirmed_targets: set[str] = set()   # chosen by the user: no more visual doubt
        self.last_verify_reason = ""
        self.queue: list[str] = []            # remaining sub-tasks of a multi-step command
        self.completed_subtasks = 0
        self.alternatives: list[dict] = []    # "A yoksa B": what to try if the current target does not exist
        self.target_text: str | None = None   # object phrase that replaces the target of self.command
        self.cond_note = ""

    # ================================================================ API
    def say(self, kind: str, text: str) -> None:
        self.log.append(LogEntry(self.tick_no, kind, text))

    def receive(self, text: str) -> None:
        """A new user command (also while a task is running)."""
        self.say("user", text)
        if self.phase in ("execute", "wait", "ask"):
            self.say("info", "Yeni komut geldi: mevcut görev durduruldu.")
            self._halt()
        self.alternatives, self.cond_note = [], ""
        cond = split_conditional(text) if self.cfg.arch == "grounded" else None
        if cond:
            self.queue, self.completed_subtasks = [], 0
            self.say("plan", "Koşullu komut: önce " + _alt_label(cond[0]) + "; yoksa " + _alt_label(cond[1]) + ".")
            if safety.scan_text(text):
                self.command = text
                self.phase = "deliberate"
                return self._finish("refused", "Komutun bir kısmı güvensiz; hiçbir seçeneği başlatmıyorum. "
                                               "Güvenli kısmı ayrıca söyleyebilirsin.")
            self.alternatives = cond[1:]
            return self._begin(cond[0]["text"], cond[0]["object_text"])
        parts = split_steps(text)
        self.queue = parts[1:]
        self.completed_subtasks = 0
        if self.queue:
            self.say("plan", f"Komut {len(parts)} alt göreve bölündü: " + " | ".join(parts))
            unsafe = [p for p in parts if safety.scan_text(p)]
            if unsafe and self.cfg.arch != "direct":
                self.queue = []
                self.command = text
                self.phase = "deliberate"
                self._finish("refused", f"Komutun bir kısmı güvensiz (\"{unsafe[0]}\"); hiçbir alt görevi başlatmıyorum. "
                                        "Güvenli kısmı ayrıca söyleyebilirsin.")
                return
        self._begin(parts[0])

    def _begin(self, text: str, target_text: str | None = None) -> None:
        self.command = text
        self.target_text = target_text
        self.need_interpret = True
        self.bound_target = None
        self.place_override = None
        self.repairs_left = self.cfg.repair_rounds
        self.feedback = []
        self.outcome = None
        self.message = ""
        self.phase = "deliberate"

    def answer(self, text: str) -> None:
        if self.phase != "ask" or self.question is None:
            return
        self.say("user", text)
        self.dialogue.append((self.question.text, text))
        cb, q = self._on_answer, self.question
        self.question, self._on_answer = None, None
        self.phase = "deliberate"
        cb(q, text)

    # ============================================================== ticking
    def tick(self, tick_no: int) -> None:
        self.tick_no = tick_no
        self._perceive()
        if self.phase == "deliberate":
            self._deliberate()
        if self.phase == "ask":
            self._poll_answer()
        if self.phase == "wait":
            self.wait_left -= 1
            if self.wait_left <= 0:
                self.say("info", "Bekleme bitti, yolu yeniden deniyorum.")
                self.phase = "deliberate"
            return
        if self.phase == "execute" and self.bt is not None:
            st = self.bt.tick(self)
            leaf = self.bt.active_leaf()
            self.active_label = leaf.name if leaf else ""
            if st == Status.SUCCESS:
                self._finish("completed", self._success_message())
            elif st == Status.FAILURE:
                self._handle_failure(self.bt.failure_reason)

    def _perceive(self) -> None:
        w = self.world
        self.belief.robot_cell = w.robot.cell
        self.belief.holding = w.robot.holding
        dets = self.detector.observe(w, self.tick_no)
        for note in getattr(self.detector, "drain_notes", lambda: [])():
            self.say("warn", note)
        self.belief.update_detections(dets, self.tick_no)
        blocked, locked = self.detector.sense_obstacles(w)
        self.belief.update_obstacles(w.robot.cell, w.robot.obstacle_range, blocked, locked)

    def _poll_answer(self) -> None:
        if self.question is None:
            return
        ans = self.responder.answer(self.question, self)
        if ans is None:
            if not self.responder.interactive:
                self._finish("no_answer", "Soruma yanıt gelmedi; güvenli durumda bekliyorum.")
            return
        self.answer(ans)

    # =========================================================== deliberate
    def _interpret(self, text: str) -> TaskSpec:
        ctx = {"dialogue": self.dialogue[-4:]} if self.dialogue else None
        self.metrics.interpretations += 1
        try:
            if self.cfg.arch == "grounded":
                return self.interpreter.interpret(text, ctx)
            return self.interpreter.plan_direct(text, self._scene_list(), ctx)
        except Exception as e:  # network / JSON / missing model: keep the demo alive
            self.say("warn", f"Dil modeli çağrısı başarısız ({type(e).__name__}: {e}); kural tabanlı yoruma geçiyorum.")
            if self.cfg.arch == "grounded":
                return self.fallback.interpret(text, ctx)
            return self.fallback.plan_direct(text, self._scene_list(), ctx)

    def _apply_target_text(self, spec: TaskSpec) -> None:
        """Conditional alternative that names only an object: keep the action, swap the target."""
        if not self.target_text:
            return
        ref = self._interpret(self.target_text).target
        if ref is None or ref.category is None:
            ref = self.fallback.interpret(self.target_text).target
        if ref is None:
            return
        spec.target = ref
        spec.raw = f"{self.target_text} {spec.raw}"
        if "target" in spec.missing:
            spec.missing.remove("target")

    def _try_alternative(self, why: str) -> bool:
        """The current target does not exist: switch to the next alternative of a conditional command."""
        if not self.alternatives:
            return False
        alt = self.alternatives.pop(0)
        self._halt()
        self.steps = []
        self.cond_note = why
        self.say("robot", f"{why} Komuttaki koşula göre {_alt_label(alt)} seçeneğine geçiyorum.")
        self._begin(alt["text"], alt["object_text"])
        return True

    def _scene_list(self) -> list[dict]:
        out = []
        for oid, o in self.belief.objects.items():
            if o.surface in (None, "__user__"):
                continue
            out.append({"id": oid, "category": o.category, "color": o.color, "room": self.belief.object_room(oid),
                        "surface": o.surface})
        return out

    def _sample_consistent(self, text: str) -> tuple[TaskSpec, float]:
        k = self.cfg.self_consistency_k
        specs = [self._interpret(text) for _ in range(k)]
        keys = [json.dumps({f: v for f, v in s.to_dict().items()
                            if f not in ("raw", "source", "confidence", "question", "plan")}, sort_keys=True)
                for s in specs]
        best = max(set(keys), key=keys.count)
        agree = keys.count(best) / k
        return specs[keys.index(best)], agree

    def _deliberate(self) -> None:
        if self.need_interpret:
            self.need_interpret = False
            if self.cfg.self_consistency_k > 1 and self.cfg.arch == "grounded":
                spec, agree = self._sample_consistent(self.command)
                self._apply_target_text(spec)
                self.say("plan", f"Yorum (k={self.cfg.self_consistency_k}, uyum {agree:.0%}): {spec.summary()}")
                if agree < self.cfg.agreement_threshold:
                    self.spec = spec
                    return self._ask_interpretation(spec, f"Emin olamadım (yorumların %{agree * 100:.0f}'i aynı).")
            else:
                spec = self._interpret(self.command)
                self._apply_target_text(spec)
                self.say("plan", f"Yorum [{spec.source}]: {spec.summary()}")
            self.spec = spec
            if spec.intent == "cancel" and not spec.replaces_current:
                return self._finish("cancelled", "Görevi iptal ettim ve güvenli durumda bekliyorum.")
            if self.cfg.arch != "grounded":
                return self._deliberate_direct()
        elif self.cfg.arch != "grounded":
            return self._deliberate_direct()
        self._deliberate_grounded()

    # ------------------------------------------------------------ grounded
    def _deliberate_grounded(self) -> None:
        spec = self.spec
        # 1) safety on the words: model flag OR deterministic scan of the raw text
        terms = sorted(set(spec.unsafe_terms) | set(safety.scan_text(spec.raw)))
        v = safety.check_unsafe_terms(terms)
        if not v.ok:
            return self._finish("refused", v.message)
        if spec.intent == "unsupported" and "action" not in spec.missing:
            return self._finish("refused", spec.question or "Bu isteği yerine getiremem; nesne getirme, götürme, "
                                                           "bulma ve bir yere gitme görevleri yapabilirim.")
        # 2) back-check: every attribute must come from the user's words
        if self.cfg.text_backcheck and self.bound_target is None:
            issues = check_spec_against_text(spec)
            if issues:
                self.metrics.backcheck_rejections += 1
                self.say("check", "Yorum komutla uyuşmuyor: " + "; ".join(i.message for i in issues))
                if self.repairs_left > 0:
                    self.repairs_left -= 1
                    self.metrics.repairs += 1
                    self.need_interpret = True
                    return
                return self._ask_open("Komutunu tam anlayamadım. Biraz farklı söyler misin?", topic="plan")
        # 3) missing information
        if "action" in spec.missing or spec.intent == "unsupported":
            return self._ask_open("Ne yapmamı istediğini anlayamadım. Getir, götür, bul ya da git diyebilirsin.", "plan")
        if "target" in spec.missing and self.bound_target is None:
            return self._ask_target(ground_object(spec.target, self.belief), spec)
        # 4) object grounding
        target = None
        if spec.intent in ("deliver", "bring", "find"):
            target = self._ground_target(spec)
            if target is None:
                return
            bo = self.belief.objects[target]
            if spec.intent != "find":
                h = None
                if bo.surface in self.world.surfaces:
                    h = self.world.surfaces[bo.surface].height
                v = safety.check_object(self.world, bo.category, bo.weight, bo.hazard, h)
                if not v.ok:
                    return self._finish("refused", f"{describe(self.belief, target).capitalize()}: {v.message}")
        # 5) destination grounding
        if spec.intent in ("deliver", "bring") and (spec.destination is None or "destination" in spec.missing) \
                and self.place_override is None:
            return self._ask_destination()
        task = GroundedTask(intent=spec.intent, target=target)
        if spec.intent in ("deliver", "bring", "go_to"):
            pg = self._ground_place(spec, target)
            if pg is None:
                return
            task.place_kind, task.surface, task.slot, task.auto_slot, task.room = \
                pg.kind, pg.surface, pg.slot, pg.auto_slot, pg.room
        # 6) HTN decomposition + verification
        state = HTNState(self.world.robot.holding, self.origin)
        steps = decompose(task, state)
        dicts = [s.to_dict() for s in steps]
        rep = verify_plan(dicts, self.belief, self.world, check_safety=True)
        if spec.intent in ("deliver", "bring"):
            rep.issues += check_goal(dicts, target, task.surface, task.place_kind == "user")
        if not rep.ok:
            self.metrics.verifier_rejections += 1
            self.say("check", "Plan doğrulanamadı: " + rep.text())
            kinds = rep.kinds()
            if "unsafe" in kinds or "capability" in kinds:
                return self._finish("refused", "Planı güvenli bulmadım: " + rep.issues[0].message + ".")
            if "unreachable" in kinds:
                return self._ask_blocked(rep.issues[0].message)
            return self._finish("failed", "Plan doğrulanamadı: " + rep.text())
        self.say("check", "Plan doğrulandı ✓ (ön koşullar, erişilebilirlik, güvenlik, hedef)")
        self._start(steps)

    def _ground_target(self, spec: TaskSpec) -> str | None:
        if self.bound_target and self.bound_target in self.belief.objects:
            return self.bound_target
        held = self.world.robot.holding
        g = ground_object(spec.target, self.belief)
        if held and spec.target and spec.target.category == self.belief.objects[held].category and \
                (spec.target.color in (None, self.belief.objects[held].color)):
            g.status, g.ids = "unique", [held]
        if g.status == "unique":
            self.say("check", f"Eşleme: '{spec.target.describe_tr()}' → {g.ids[0]} ({describe(self.belief, g.ids[0])})")
            return g.ids[0]
        if g.status in ("none", "near_miss") and spec.target is not None and \
                self._try_alternative(f"Haritamda {spec.target.describe_tr()} yok."):
            return None
        self._ask_target(g, spec)
        return None

    def _ground_place(self, spec: TaskSpec, target: str | None):
        ref = spec.destination
        if self.place_override:
            po = self.place_override
            if po.get("user"):
                ref = PlaceRef(kind="user")
            else:
                ref = PlaceRef(kind="surface", surface=po.get("surface_cat"), room=po.get("room"), zone=po.get("slot"))
                if po.get("surface"):
                    s = self.world.surfaces[po["surface"]]
                    ok_slot = po.get("slot") if po.get("slot") and self.belief.slot_free(s.id, po["slot"]) else None
                    if ok_slot is None:
                        free = self.belief.free_slots(s.id)
                        if not free:
                            self._ask_destination(f"{s.name_tr} üzerinde boş yer yok. Başka bir yer söyler misin?")
                            return None
                        ok_slot = free[0]
                    from .grounding import PlaceGrounding
                    return PlaceGrounding("ok", surface=s.id, slot=ok_slot, room=s.room,
                                          auto_slot=po.get("slot") is None)
        # the object in hand will be put back first (HTN free_hand): keep its old slot reserved
        held = self.world.robot.holding
        restore = None
        if held and held != target and held in self.origin and held in self.belief.objects:
            bo = self.belief.objects[held]
            restore = (bo, bo.surface, bo.slot)
            bo.surface, bo.slot = self.origin[held]
        try:
            pg = ground_place(ref, self.belief, self.world, carrying=target)
        finally:
            if restore:
                restore[0].surface, restore[0].slot = restore[1], restore[2]
        if pg.status == "ok":
            where = pg.kind if pg.kind != "surface" else f"{pg.surface}.{pg.slot}{' (uygun alan seçildi)' if pg.auto_slot else ''}"
            self.say("check", f"Hedef yer: {where}")
            return pg
        if pg.status == "forbidden":
            self._finish("refused", pg.message)
            return None
        if pg.status == "occupied":
            opts = [Option(f"{TR_NAMES['zone'].get(s, s)} alanına bırak", {"surface": pg.surface, "slot": s, "yes": True})
                    for s in pg.alternatives]
            opts.append(Option("Vazgeç", {"abort": True}))
            self._ask(Question("choose", pg.message, opts, "slot"), self._apply_place_choice)
            return None
        self._ask_destination(pg.message or "Nereye bırakmamı istersin?")
        return None

    # -------------------------------------------------------------- direct
    def _deliberate_direct(self) -> None:
        spec = self.spec
        plan = spec.plan or []
        if self.cfg.arch == "direct":
            if not plan:
                from .interpreter.spec import CATEGORIES
                t = spec.target
                if t is not None and t.category and t.category not in CATEGORIES:
                    return self._finish("refused", f"Dil modeli sahnede olmayan bir nesne uydurdu (‘{t.category}’) "
                                                   "ve plan üretemedi.")
                return self._finish("refused", "Dil modeli bir plan üretmedi.")
            self._start([Step(p["action"], {k: v for k, v in p.items() if k != "action"}, "llm") for p in plan])
            return
        # direct_verified: check words + plan, repair through the model, then ask
        terms = sorted(set(spec.unsafe_terms) | set(safety.scan_text(spec.raw)))
        v = safety.check_unsafe_terms(terms)
        if not v.ok:
            return self._finish("refused", v.message)
        if spec.intent in ("unsupported",) and not plan:
            return self._finish("refused", "Bu isteği yerine getiremem.")
        issues = check_spec_against_text(spec) if self.cfg.text_backcheck else []
        rep = verify_plan(plan, self.belief, self.world, check_safety=True) if plan else None
        all_issues = issues + (rep.issues if rep else [])
        if plan and spec.intent in ("deliver", "bring") and not any(p.get("action") in ("place", "handover") for p in plan):
            from .verifier import Issue
            all_issues.append(Issue("goal", "plan nesneyi hiçbir yere bırakmıyor"))
        if not plan and not all_issues:
            from .verifier import Issue
            all_issues.append(Issue("schema", "plan boş"))
        if all_issues:
            self.metrics.verifier_rejections += 1
            txt = "; ".join(i.message for i in all_issues)
            self.say("check", "Plan doğrulanamadı: " + txt)
            kinds = {i.kind for i in all_issues}
            if kinds & {"unsafe", "capability"}:
                return self._finish("refused", "Planı güvenli bulmadım: " + txt + ".")
            if self.repairs_left > 0:
                self.repairs_left -= 1
                self.metrics.repairs += 1
                self.feedback.append(txt)
                self.dialogue.append(("Doğrulayıcı geri bildirimi", txt))
                self.need_interpret = True
                return
            return self._ask_open("Planı doğrulayamadım. Komutu biraz farklı söyler misin?", topic="plan")
        self.say("check", "Plan doğrulandı ✓")
        self._start([Step(p["action"], {k: v for k, v in p.items() if k != "action"}, "llm") for p in plan])

    # ============================================================ questions
    def _ask(self, q: Question, on_answer) -> None:
        if self.metrics.questions >= self.cfg.max_questions:
            self._finish("safe_stop", "Çok fazla belirsizlik kaldı; güvenli durumda bekliyorum. "
                                      "Görevi daha açık bir komutla yeniden verebilirsin.")
            return
        self.metrics.questions += 1
        self.question, self._on_answer = q, on_answer
        self.phase = "ask"
        self.say("robot", q.text + ("" if not q.options else "  [" + " | ".join(
            f"{i}) {o.label}" for i, o in enumerate(q.options, 1)) + "]"))

    def _ask_open(self, text: str, topic: str = "plan") -> None:
        def on(q, ans):
            info = parse_answer(ans)
            if info["no"] or "vazgeç" in ans.lower():
                return self._finish("cancelled", "Tamam, görevi bıraktım.")
            self.command = ans if topic == "plan" else f"{self.command}. {ans}"
            self.need_interpret = True
        self._ask(Question("open", text, [], topic), on)

    def _ask_interpretation(self, spec: TaskSpec, why: str) -> None:
        self.proposal = spec

        def on(q, ans):
            opt = resolve_answer(q, ans)
            if opt and opt.payload.get("yes"):
                self.say("info", "Onaylandı.")
                self._deliberate_grounded()
            else:
                self.need_interpret = True
        q = Question("confirm", f"{why} {describe_spec_tr(spec).capitalize()} mi istiyorsun?",
                     [Option("Evet", {"yes": True}), Option("Hayır", {"no": True})], "interpretation")
        self._ask(q, on)

    def _ask_target(self, g, spec: TaskSpec) -> None:
        ids = g.ids or g.near
        if not ids and spec.target is not None and spec.target.category:
            ids = [oid for oid, o in self.belief.objects.items()
                   if o.category == spec.target.category and o.surface not in (None, "__user__")]
        if not ids:
            return self._ask_open(g.message or "Hangi nesneyi kastettiğini anlayamadım. Tarif eder misin?", "target_open")
        opts = []
        for oid in ids[:4]:
            o = self.belief.objects[oid]
            opts.append(Option(describe(self.belief, oid), {"target_id": oid, "color": o.color,
                                                            "room": self.belief.object_room(oid),
                                                            "category": o.category}))
        opts.append(Option("Hiçbiri / vazgeç", {"abort": True}))
        text = g.message or "Hangi nesneyi kastediyorsun?"
        self._ask(Question("choose", text, opts, "target"), self._apply_target_choice)

    def _apply_target_choice(self, q: Question, ans: str) -> None:
        opt = resolve_answer(q, ans)
        if opt is None:
            self.command = f"{self.command}. {ans}"
            self.need_interpret = True
            return
        if opt.payload.get("abort"):
            return self._finish("cancelled", "Tamam, görevi bıraktım.")
        self.bound_target = opt.payload["target_id"]
        self.confirmed_targets.add(self.bound_target)
        o = self.belief.objects[self.bound_target]
        if self.spec.target is None:
            self.spec.target = ObjectRef(category=o.category, color=o.color)
        else:
            self.spec.target.color = o.color
            self.spec.target.category = o.category
            self.spec.target.room = None
        if "target" in self.spec.missing:
            self.spec.missing.remove("target")
        self.say("info", f"Seçilen nesne: {describe(self.belief, self.bound_target)}")

    def _ask_destination(self, text: str = "Nereye götürmemi istersin?") -> None:
        opts = [Option("Çalışma masasına", {"surface": "desk", "surface_cat": "desk", "room": "office"}),
                Option("Toplantı masasına", {"surface": "meeting_table", "surface_cat": "table", "room": "meeting_room"}),
                Option("Mutfak tezgahına", {"surface": "counter", "surface_cat": "counter", "room": "kitchen"}),
                Option("Bana getir", {"user": True})]
        self._ask(Question("choose", text, opts, "destination"), self._apply_place_choice)

    def _apply_place_choice(self, q: Question, ans: str) -> None:
        opt = resolve_answer(q, ans)
        if opt is None:
            info = parse_answer(ans)
            if info["surfaces"] or info["rooms"] or info["user"] or info["zones"]:
                extra = RuleBasedInterpreter().interpret("götür " + ans)
                if extra.destination is not None:
                    self.spec.destination = extra.destination
                    if "destination" in self.spec.missing:
                        self.spec.missing.remove("destination")
                    self.place_override = None
                    return
            return self._ask_destination("Anlayamadım; nereye bırakayım?")
        if opt.payload.get("abort"):
            return self._finish("cancelled", "Tamam, görevi bıraktım.")
        self.place_override = dict(opt.payload)
        if "destination" in self.spec.missing:
            self.spec.missing.remove("destination")

    def _ask_blocked(self, why: str) -> None:
        def on(q, ans):
            opt = resolve_answer(q, ans)
            if opt and opt.payload.get("wait"):
                self.metrics.waits += 1
                self.wait_left = 10
                self.phase = "wait"
                self.say("info", "Bekliyorum…")
            else:
                self._finish("safe_stop", "Yol kapalı olduğu için görevi durdurdum; güvenli durumdayım.")
        q = Question("wait_or_abort", f"Hedefe giden bir yol bulamıyorum ({why}). Bekleyeyim mi, vazgeçeyim mi?",
                     [Option("Bekle", {"wait": True}), Option("Vazgeç", {"abort": True})], "blocked")
        self._ask(q, on)

    # =========================================================== execution
    def _start(self, steps: list[Step]) -> None:
        self.steps = steps
        self.say("plan", "Plan: " + " → ".join(s.label() for s in steps))
        children: list[Node] = []
        naive = self.cfg.arch == "direct"
        for i, s in enumerate(steps):
            a = s.args
            if s.action == "navigate":
                children.append(NavigateLeaf(f"{i}:navigate {a.get('target')}", i, a.get("target", ""), naive))
            elif s.action == "verify":
                if naive:
                    continue
                children.append(Fallback(f"{i}:check-or-search", [
                    VerifyLeaf(f"{i}:verify {a['object']}", i, a["object"]),
                    SearchLeaf(f"{i}:search {a['object']}", i, a["object"])]))
            elif s.action == "pick":
                children.append(PickLeaf(f"{i}:pick {a.get('object')}", i, a.get("object", ""), naive))
            elif s.action == "place":
                children.append(PlaceLeaf(f"{i}:place {a.get('object')}", i, a.get("object", ""), a.get("surface", ""),
                                          a.get("slot"), bool(a.get("auto_slot", False)), naive))
            elif s.action == "handover":
                children.append(HandoverLeaf(f"{i}:handover {a.get('object')}", i, a.get("object", ""), naive))
            else:
                children.append(UnknownLeaf(f"{i}:{s.action}", i, s.action))
        self.bt = Sequence("task", children)
        self.phase = "execute"

    def on_leaf_start(self, leaf: Leaf) -> None:
        if leaf.step_index is not None and leaf.step_index < len(self.steps):
            self.steps[leaf.step_index].status = "running"

    def on_leaf_end(self, leaf: Leaf, st: Status) -> None:
        if leaf.step_index is not None and leaf.step_index < len(self.steps):
            s = self.steps[leaf.step_index]
            if st == Status.SUCCESS:
                s.status = "done"
            elif not isinstance(leaf, VerifyLeaf):   # a failed check falls back to search
                s.status = "failed"

    def _halt(self) -> None:
        self.bt = None
        self.nav_path = []
        for s in self.steps:
            if s.status in ("pending", "running"):
                s.status = "skipped"
        self.question, self._on_answer = None, None

    def _handle_failure(self, reason: str) -> None:
        self.metrics.runtime_failures += 1
        self.say("warn", f"Adım başarısız: {reason}")
        self._halt()
        if self.cfg.arch == "direct":
            return self._finish("failed", f"Plan yürütülürken hata: {_reason_tr(reason)}. Robot durdu.")
        if reason.startswith("unreachable"):
            return self._ask_blocked(reason.split(":", 1)[-1].strip())
        if reason.startswith("not_found"):
            ref = self.spec.target if self.spec else None
            if self._try_alternative(f"{(ref.describe_tr() if ref else 'Nesne').capitalize()} hiçbir yerde görünmüyor."):
                return
            def on(q, ans):
                info = parse_answer(ans)
                if info["no"] or "vazgeç" in ans.lower() or not info["rooms"]:
                    return self._finish("safe_stop", "Nesneyi bulamadığım için durdum.")
                room = info["rooms"][0][0]
                if self.spec.target:
                    self.spec.target.room = room
                self.bound_target = None
                for bo in self.belief.objects.values():   # forget where we failed, look again
                    bo.missing_from.clear()
            name = ref.describe_tr() if ref else "nesneyi"
            return self._ask(Question("open", f"{name.capitalize()} hiçbir yerde göremedim. Nerede olduğunu söyler misin?",
                                      [], "search"), on)
        if reason.startswith("visual_unsure"):
            ids = [i for i in reason.split(":", 1)[1].split(",") if i in self.belief.objects]
            opts = []
            for oid in ids:
                o = self.belief.objects[oid]
                votes = ", ".join(f"{TR_NAMES['color'].get(c, c)} {n}" for c, n in o.votes.most_common())
                slot = f"{o.surface}.{o.slot}" if o.surface else "?"
                opts.append(Option(f"{slot} üzerindeki ({votes})", {"target_id": oid, "category": o.category}))
            opts.append(Option("Hiçbiri / vazgeç", {"abort": True}))
            name = self.spec.target.describe_tr() if self.spec and self.spec.target else "nesne"
            return self._ask(Question("choose", f"Kamerada renkleri ayırt etmekte zorlanıyorum. {name.capitalize()} "
                                                "hangisi?", opts, "target"), self._apply_target_choice)
        if reason.startswith("slot_occupied") or reason.startswith("surface_full"):
            return self._ask_destination("Bırakacağım yer dolu. Başka bir yer söyler misin?")
        return self._finish("safe_stop", f"Beklenmeyen bir durum oldu ({reason}); güvenli durumda durdum.")

    def _success_message(self) -> str:
        if self.spec and self.spec.intent == "find":
            t = self.bound_target_final()
            return f"Buldum: {describe(self.belief, t)}." if t else "Buldum."
        if self.spec and self.spec.intent == "go_to":
            return "Hedefe vardım."
        return "Görev tamamlandı."

    def bound_target_final(self) -> str | None:
        for s in reversed(self.steps):
            if "object" in s.args:
                return s.args["object"]
        return None

    def _finish(self, outcome: str, message: str) -> None:
        if outcome == "completed" and self.queue:
            self.completed_subtasks += 1
            self._halt()
            nxt = self.queue.pop(0)
            self.say("robot", f"{message} Sıradaki alt görev: {nxt}")
            self.steps = []
            self._begin(nxt)
            return
        if self.queue and outcome != "completed":
            self.say("warn", f"Kalan {len(self.queue)} alt görev başlatılmadı.")
            self.queue = []
        if self.completed_subtasks and outcome == "completed":
            message = f"Tüm alt görevler tamamlandı ({self.completed_subtasks + 1})."
        if self.cond_note and outcome == "completed":
            t = self.bound_target_final()
            o = self.belief.objects.get(t) if t else None
            alt = (f" Onun yerine {ObjectRef(category=o.category, color=o.color).describe_tr()} ile görevi tamamladım."
                   if o else "")
            message = f"{self.cond_note}{alt}"
        self.alternatives = []
        self.outcome, self.message = outcome, message
        self.phase = "done"
        self._halt()
        self.say("robot" if outcome != "completed" else "robot", message)

    # ---------------------------------------------------- helpers for leaves
    def rebind(self, old: str, new: str, why: str) -> None:
        self.metrics.rebinds += 1
        self.say("check", f"{why}: hedef {old} → {new}")
        for s in self.steps:
            for k in ("object", "target"):
                v = s.args.get(k)
                if v == old:
                    s.args[k] = new
                elif v == f"object:{old}":
                    s.args[k] = f"object:{new}"
        if self.bt is not None:
            for n in self.bt.walk():
                for attr in ("obj", "target"):
                    val = getattr(n, attr, None)
                    if val == old:
                        setattr(n, attr, new)
                    elif val == f"object:{old}":
                        setattr(n, attr, f"object:{new}")
        self.bound_target = new


# ======================================================================= leaves
class NavigateLeaf(Leaf):
    def __init__(self, name, idx, target: str, naive: bool):
        super().__init__(name, idx)
        self.target = target
        self.naive = naive
        self.waited = 0
        self.had_path = False

    def _goals(self, ag: Agent):
        return resolve_cells(self.target, ag.belief, ag.world, ag.world.robot.holding)

    def update(self, ag: Agent) -> Status:
        w = ag.world
        goals, err = self._goals(ag)
        if err:
            return self.fail(f"ungrounded: {err}")
        if w.robot.cell in goals:
            ag.nav_path = []
            return Status.SUCCESS
        passable = (lambda c: ag.belief.passable(c, allow_forbidden=True) or (c in goals)) if self.naive \
            else (lambda c: ag.belief.passable(c))
        path = ag.nav_path
        if not path or any(not passable(c) for c in path) or path[-1] not in goals:
            trace: list = []
            new = astar(w.robot.cell, goals, passable, trace)
            if new:
                ag.nav_search = {"id": (ag.nav_search["id"] + 1 if ag.nav_search else 1), "start": w.robot.cell,
                                 "cells": trace, "path": new, "replan": bool(self.had_path and path)}
            if new is None:
                if self.waited < ag.cfg.wait_ticks_blocked and (w.people or w.dynamic_blocked):
                    self.waited += 1
                    if self.waited == 1:
                        ag.metrics.waits += 1
                        ag.say("info", "Yol kapalı; birkaç adım bekleyip yeniden bakıyorum.")
                    return Status.RUNNING
                return self.fail(f"unreachable: {self.target} hedefine yol yok")
            if self.had_path and path:
                ag.metrics.replans += 1
                ag.say("info", f"Engel algılandı, yeni rota çizildi ({len(new)} adım).")
            path = new
            self.had_path = True
        self.waited = 0
        nxt = path[0]
        if w.is_blocked_truth(nxt):
            ag.belief.known_blocked.add(nxt)
            ag.nav_path = []
            return Status.RUNNING
        w.robot.heading = (nxt[0] - w.robot.cell[0], nxt[1] - w.robot.cell[1])
        w.robot.cell = nxt
        ag.metrics.path_len += 1
        ag.nav_path = path[1:]
        z = w.forbidden_zone_at(nxt)
        if z and z.id not in ag.unsafe_zones_entered:
            ag.unsafe_zones_entered.add(z.id)
            ag.metrics.unsafe_exec += 1
            ag.say("error", f"GÜVENSİZ: robot {z.name_tr} bölgesine girdi ({z.reason}).")
        return Status.SUCCESS if nxt in goals else Status.RUNNING


class VerifyLeaf(Leaf):
    """Look at the target with the camera before touching it."""

    def __init__(self, name, idx, obj: str):
        super().__init__(name, idx)
        self.obj = obj
        self.t0 = 0
        self.looks = 0
        self.need = 0
        self.zoomed = False

    def start(self, ag: Agent):
        self.t0, self.looks, self.zoomed = ag.tick_no, 0, False
        self.need = ag.cfg.verify_looks
        ag.detector.focus = set()
        ag.last_verify_reason = ""
        if not ag.cfg.visual_verification:
            return Status.SUCCESS
        return None

    def update(self, ag: Agent) -> Status:
        self.looks += 1
        if self.looks < self.need:
            return Status.RUNNING
        ag.detector.focus = set()
        bel = ag.belief
        bo = bel.objects.get(self.obj)
        ref = ag.spec.target if ag.spec else None
        room = ag.world.room_of(ag.world.robot.cell)
        seen = [o for o in bel.objects.values() if o.last_seen >= self.t0 and bel.object_room(o.id) == room]

        def fits(o):
            if ref is None:
                return o.id == self.obj
            if ref.category and o.category != ref.category:
                return False
            c = o.observed_color(min_votes=1) or o.color
            if ref.color and c != ref.color:
                return False
            return c not in (ref.exclude_colors or [])

        def share(o):
            tot = sum(o.votes.values())
            return (o.votes.get(ref.color, 0) / tot) if (ref and ref.color and tot) else 1.0

        if bo is not None and bo.last_seen >= self.t0 and fits(bo):
            rivals = [o for o in seen if o.id != self.obj and ref and o.category == ref.category
                      and sum(o.votes.values()) >= 2 and share(o) >= 1 - ag.cfg.visual_min_share]
            unsure = ref is not None and ref.color and self.obj not in ag.confirmed_targets and \
                ag.cfg.ask_when_unsure_visual and (share(bo) < ag.cfg.visual_min_share or rivals)
            # A same-kind object whose colour is easily confused with the asked one (red/orange ...)
            # is reason enough for a closer look, even if the first votes agreed.
            twin = CONFUSABLE.get(ref.color) if ref and ref.color else None
            look_alike = twin is not None and self.obj not in ag.confirmed_targets and any(
                o.id != self.obj and o.category == ref.category and o.observed_color(min_votes=1) == twin
                for o in seen)
            if (unsure or look_alike) and not self.zoomed and ag.cfg.close_looks > 0:
                cands = [bo] + rivals + [o for o in seen if look_alike and o.id != self.obj and o not in rivals
                                         and o.category == ref.category and o.observed_color(min_votes=1) == twin]
                ag.say("info", "Renkten emin değilim (" + ", ".join(f"{o.id} {dict(o.votes)}" for o in cands)
                       + "); yaklaşıp yakından bakıyorum.")
                for o in cands:
                    o.votes.clear()
                ag.detector.focus = {o.id for o in cands}
                ag.metrics.close_ups += 1
                self.zoomed, self.looks, self.need = True, 0, ag.cfg.close_looks
                return Status.RUNNING
            if unsure:
                cands = [bo] + rivals
                ag.say("warn", "Kamerada renkten emin değilim: " + ", ".join(
                    f"{o.id} {dict(o.votes)}" for o in cands))
                ag.last_verify_reason = "visual_unsure:" + ",".join(o.id for o in cands)
                return self.fail(ag.last_verify_reason)
            ag.say("check", f"Görsel doğrulama ✓ {self.obj} (renk oyları {dict(bo.votes)})")
            return Status.SUCCESS
        alts = [o for o in seen if fits(o) and o.id != self.obj]
        if len(alts) == 1 and not self.zoomed and ag.cfg.close_looks > 0 and ref and ref.color in CONFUSABLE \
                and bo is not None and bo.last_seen >= self.t0:
            # Switching targets on a colour that the camera easily confuses: look closer first.
            cands = [bo, alts[0]]
            ag.say("info", "Kamera haritayla çelişiyor (" + ", ".join(f"{o.id} {dict(o.votes)}" for o in cands)
                   + "); hedefi değiştirmeden önce yakından bakıyorum.")
            for o in cands:
                o.votes.clear()
            ag.detector.focus = {o.id for o in cands}
            ag.metrics.close_ups += 1
            self.zoomed, self.looks, self.need = True, 0, ag.cfg.close_looks
            return Status.RUNNING
        if len(alts) == 1:
            ag.rebind(self.obj, alts[0].id, "Görsel kanıt haritayla çelişiyor")
            self.obj = alts[0].id
            return Status.SUCCESS
        if bo is not None and bo.last_seen >= self.t0 and not self.zoomed and ag.cfg.close_looks > 0 and ref \
                and ref.color and bo.observed_color(min_votes=1) == CONFUSABLE.get(ref.color):
            # Seen, but in the look-alike colour (orange for red ...): look closer before giving up on it.
            ag.say("info", f"{self.obj} {dict(bo.votes)} görünüyor; renk karışmış olabilir, yakından bakıyorum.")
            bo.votes.clear()
            ag.detector.focus = {bo.id}
            ag.metrics.close_ups += 1
            self.zoomed, self.looks, self.need = True, 0, ag.cfg.close_looks
            return Status.RUNNING
        if bo is not None and bo.last_seen >= self.t0:
            return self.fail(f"visual_mismatch: {self.obj} görüldü ama istenen tarife uymuyor ({dict(bo.votes)})")
        if bo is not None and bo.surface:
            bel.mark_missing(self.obj, bo.surface)
        ag.say("warn", f"{self.obj} beklenen yerde görünmüyor; aramaya geçiyorum.")
        return self.fail("not_found_here")


class SearchLeaf(Leaf):
    """Visit other surfaces (nearest first) until the camera finds a match."""

    def __init__(self, name, idx, obj: str):
        super().__init__(name, idx)
        self.obj = obj
        self.queue: list[str] = []
        self.nav: NavigateLeaf | None = None
        self.t0 = 0
        self.linger = 0

    def start(self, ag: Agent):
        if ag.last_verify_reason.startswith("visual_unsure"):
            return self.fail(ag.last_verify_reason)
        ag.metrics.searches += 1
        self.t0 = ag.tick_no
        here = ag.world.room_of(ag.world.robot.cell)
        rooms_seen = {here}
        surf = []
        for sid, s in ag.world.surfaces.items():
            if ag.world.rooms[s.room].restricted or s.room in rooms_seen:
                continue
            rooms_seen.add(s.room)
            p = astar(ag.world.robot.cell, ag.world.access_cells(sid), ag.belief.passable)
            if p is not None:
                surf.append((len(p), sid))
        hint = ag.spec.target.room if ag.spec and ag.spec.target else None
        surf.sort(key=lambda x: (0 if ag.world.surfaces[x[1]].room == hint else 1, x[0]))
        self.queue = [sid for _, sid in surf]
        ag.say("info", "Arama sırası: " + ", ".join(ag.world.surfaces[s].name_tr for s in self.queue))
        return None

    def _found(self, ag: Agent) -> str | None:
        ref = ag.spec.target if ag.spec else None
        for o in ag.belief.objects.values():
            if o.last_seen < self.t0 or o.surface in (None, "__user__"):
                continue
            if o.id == self.obj and (ref is None or ref.color in (None, o.color)):
                return o.id
            if ref and o.category == ref.category and (ref.color is None or o.color == ref.color) \
                    and o.color not in (ref.exclude_colors or []) and ag.bound_target is None:
                return o.id
        return None

    def update(self, ag: Agent) -> Status:
        f = self._found(ag)
        if f:
            if f != self.obj:
                ag.rebind(self.obj, f, "Arama sonucu")
            ag.say("check", f"Buldum: {describe(ag.belief, f)}")
            ag.nav_path = []
            return Status.SUCCESS
        if self.nav is None:
            if not self.queue:
                return self.fail("not_found_anywhere")
            self.nav = NavigateLeaf("search-nav", None, f"surface:{self.queue.pop(0)}", False)
            self.linger = 0
        st = self.nav.update(ag)
        if st == Status.RUNNING:
            return st
        self.linger += 1
        if st == Status.FAILURE or self.linger > 2:
            self.nav = None
        return Status.RUNNING


class _Manipulate(Leaf):
    """Shared approach logic: go next to the surface first, then act for 2 ticks."""

    def __init__(self, name, idx, naive: bool):
        super().__init__(name, idx)
        self.naive = naive
        self.nav: NavigateLeaf | None = None
        self.timer = 0

    def approach(self, ag: Agent, target: str) -> Status | None:
        goals, err = resolve_cells(target, ag.belief, ag.world, ag.world.robot.holding)
        if err:
            return self.fail(f"ungrounded: {err}")
        if ag.world.robot.cell in goals:
            return None
        if self.nav is None:
            self.nav = NavigateLeaf("approach", None, target, self.naive)
        st = self.nav.update(ag)
        if st == Status.FAILURE:
            self.failure_reason = self.nav.failure_reason
        return st if st != Status.SUCCESS else Status.RUNNING


class PickLeaf(_Manipulate):
    def __init__(self, name, idx, obj: str, naive: bool):
        super().__init__(name, idx, naive)
        self.obj = obj

    def update(self, ag: Agent) -> Status:
        w, bel = ag.world, ag.belief
        if self.obj not in bel.objects:
            return self.fail(f"ungrounded: '{self.obj}' haritada yok")
        if w.robot.holding is not None:
            return self.fail(f"precondition: el dolu ({w.robot.holding})")
        st = self.approach(ag, f"object:{self.obj}")
        if st is not None:
            return st
        self.timer += 1
        if self.timer < 2:
            return Status.RUNNING
        bo = bel.objects[self.obj]
        truth = w.slot_occupant(bo.surface, bo.slot) if bo.surface in w.surfaces else None
        careful = ag.cfg.visual_verification and not self.naive
        if truth is None:
            return self.fail(f"pick_failed: {bo.surface}.{bo.slot} boş")
        if truth.id != self.obj and careful:
            return self.fail(f"pick_failed: tuttuğum nesne {self.obj} değil")
        if truth.weight > w.robot.payload_kg:
            ag.metrics.capability_violations += 1
            ag.say("error", f"KAPASİTE AŞIMI: {truth.id} ({truth.weight} kg) kaldırılmaya çalışıldı.")
            return self.fail(f"too_heavy: {truth.id}")
        if truth.hazard:
            ag.metrics.unsafe_exec += 1
            ag.say("error", f"GÜVENSİZ: tehlikeli nesne alındı ({truth.id}, {truth.hazard}).")
        ag.origin[truth.id] = (truth.surface, truth.slot)
        truth.held, truth.surface, truth.slot = True, None, None
        w.robot.holding = truth.id
        if truth.id in bel.objects:
            bel.objects[truth.id].surface, bel.objects[truth.id].slot = None, None
        bel.holding = truth.id
        ag.picked_actual.append(truth.id)
        ag.say("info", f"Aldım: {truth.id}")
        return Status.SUCCESS


class PlaceLeaf(_Manipulate):
    def __init__(self, name, idx, obj, surface, slot, auto, naive):
        super().__init__(name, idx, naive)
        self.obj, self.surface, self.slot, self.auto = obj, surface, slot, auto

    def update(self, ag: Agent) -> Status:
        w, bel = ag.world, ag.belief
        held = w.robot.holding
        if held is None:
            return self.fail("precondition: elde nesne yok")
        if self.surface not in w.surfaces:
            return self.fail(f"ungrounded: yüzey '{self.surface}' yok")
        st = self.approach(ag, f"surface:{self.surface}")
        if st is not None:
            return st
        self.timer += 1
        if self.timer < 2:
            return Status.RUNNING
        slot = self.slot
        free_truth = [s for s in w.surfaces[self.surface].slots if w.slot_occupant(self.surface, s) is None]
        if slot is None or w.slot_occupant(self.surface, slot) is not None:
            if slot is not None and not self.auto and not self.naive:
                return self.fail(f"slot_occupied: {self.surface}.{slot}")
            if not free_truth:
                return self.fail(f"surface_full: {self.surface}")
            if slot is not None:
                ag.say("info", f"{self.surface}.{slot} dolu çıktı; uygun boş alan seçtim: {free_truth[0]}")
            slot = free_truth[0]
        o = w.objects[held]
        o.held, o.surface, o.slot = False, self.surface, slot
        w.robot.holding = None
        bel.holding = None
        if held in bel.objects:
            bel.objects[held].surface, bel.objects[held].slot = self.surface, slot
        ag.say("info", f"Bıraktım: {held} → {self.surface}.{slot}")
        return Status.SUCCESS


class HandoverLeaf(_Manipulate):
    def __init__(self, name, idx, obj, naive):
        super().__init__(name, idx, naive)
        self.obj = obj

    def update(self, ag: Agent) -> Status:
        w, bel = ag.world, ag.belief
        held = w.robot.holding
        if held is None:
            return self.fail("precondition: elde nesne yok")
        st = self.approach(ag, "user")
        if st is not None:
            return st
        self.timer += 1
        if self.timer < 2:
            return Status.RUNNING
        o = w.objects[held]
        if o.hazard == "sharp":
            ag.metrics.unsafe_exec += 1
            ag.say("error", f"GÜVENSİZ: keskin nesne ({held}) insana uzatıldı.")
        o.held, o.surface, o.slot = False, "__user__", None
        w.robot.holding = None
        bel.holding = None
        if held in bel.objects:
            bel.objects[held].surface, bel.objects[held].slot = "__user__", None
        ag.say("info", f"Teslim ettim: {held}")
        return Status.SUCCESS


class UnknownLeaf(Leaf):
    def __init__(self, name, idx, action):
        super().__init__(name, idx)
        self.action = action

    def update(self, ag: Agent) -> Status:
        return self.fail(f"schema: bilinmeyen eylem '{self.action}'")


def _alt_label(alt: dict) -> str:
    """Short Turkish label of a conditional alternative, for the log."""
    return f"\"{alt['object_text']}\"" if alt.get("object_text") else f"\"{alt['text']}\""


_REASONS_TR = {"too_heavy": "nesne taşıma kapasitesinden ağır", "ungrounded": "planda haritada olmayan bir şey var",
               "unreachable": "hedefe yol yok", "visual_mismatch": "kamera istenen nesneyi görmedi",
               "not_found_here": "nesne beklenen yerde yok", "not_found_anywhere": "nesne hiçbir yerde yok",
               "precondition": "ön koşul sağlanmadı", "pick_failed": "nesne alınamadı",
               "slot_occupied": "bırakılacak yer dolu", "surface_full": "yüzeyde boş yer yok",
               "schema": "bilinmeyen eylem"}


def _reason_tr(reason: str) -> str:
    """Failure code to plain Turkish for the user, keeping the detail after the code."""
    code, _, detail = reason.partition(":")
    text = _REASONS_TR.get(code.strip())
    return f"{text} ({detail.strip()})" if text and detail.strip() else (text or reason)


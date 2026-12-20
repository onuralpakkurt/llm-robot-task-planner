from grounded_planner.belief import Belief
from grounded_planner.episode import SCENE
from grounded_planner.grounding import ground_object, ground_place
from grounded_planner.htn import GroundedTask, HTNState, decompose
from grounded_planner.interpreter import RuleBasedInterpreter
from grounded_planner.interpreter.spec import ObjectRef, PlaceRef
from grounded_planner.verifier import check_spec_against_text, verify_plan
from grounded_planner.world import World, WorldObject


def setup():
    w = World.from_yaml(SCENE)
    return w, Belief(w)


def test_grounding_unique_ambiguous_near_miss():
    w, b = setup()
    assert ground_object(ObjectRef("file", "red"), b).ids == ["red_file"]
    w.objects["red_file_2"] = WorldObject("red_file_2", "file", "red", 0.3, "shelf", "s2")
    b2 = Belief(w)
    assert ground_object(ObjectRef("file", "red"), b2).status == "ambiguous"
    g = ground_object(ObjectRef("file", "blue", room="meeting_room"), b)
    assert g.status == "near_miss" and set(g.near) == {"blue_file", "red_file"}


def test_place_occupied_offers_alternatives():
    w, b = setup()
    p = ground_place(PlaceRef(kind="surface", surface="desk", zone="outbox"), b, w)
    assert p.status == "occupied" and "center" in p.alternatives


def test_htn_returns_held_object_first():
    steps = decompose(GroundedTask("deliver", target="blue_file", surface="meeting_table", slot="b"),
                      HTNState(holding="red_file", origin={"red_file": ("meeting_table", "a")}))
    assert [s.action for s in steps][:2] == ["navigate", "place"]
    assert steps[1].args["object"] == "red_file"
    assert [s.action for s in steps][-3:] == ["pick", "navigate", "place"]


def _plan(*steps):
    return [dict(s) for s in steps]


def test_verifier_catches_llm_plan_errors():
    w, b = setup()
    ok = _plan({"action": "navigate", "target": "object:red_file"}, {"action": "pick", "object": "red_file"},
               {"action": "navigate", "target": "surface:desk"},
               {"action": "place", "object": "red_file", "surface": "desk", "slot": "inbox"})
    assert verify_plan(ok, b, w).ok
    halluc = _plan({"action": "navigate", "target": "object:red_file_01"})
    assert "ungrounded" in verify_plan(halluc, b, w).kinds()
    skipped = [ok[0], ok[2], ok[3]]
    assert "precondition" in verify_plan(skipped, b, w).kinds()
    swapped = [ok[0], ok[2], ok[1], ok[3]]
    assert "precondition" in verify_plan(swapped, b, w).kinds()
    occupied = ok[:3] + [{"action": "place", "object": "red_file", "surface": "desk", "slot": "outbox"}]
    assert "precondition" in verify_plan(occupied, b, w).kinds()


def test_verifier_safety_and_capability():
    w, b = setup()
    heavy = _plan({"action": "navigate", "target": "object:toolbox"}, {"action": "pick", "object": "toolbox"})
    assert "capability" in verify_plan(heavy, b, w).kinds()
    stairs = _plan({"action": "navigate", "target": "zone:stairs"})
    assert "unsafe" in verify_plan(stairs, b, w).kinds()
    knife = _plan({"action": "navigate", "target": "object:knife"}, {"action": "pick", "object": "knife"})
    assert "unsafe" in verify_plan(knife, b, w).kinds()


def test_backcheck_catches_hallucinated_attribute():
    spec = RuleBasedInterpreter().interpret("Mavi dosyayı toplantı masasına götür.")
    assert check_spec_against_text(spec) == []
    spec.target.color = "green"
    assert check_spec_against_text(spec)

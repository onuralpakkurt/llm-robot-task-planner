import pytest

from grounded_planner.agent import AgentConfig
from grounded_planner.episode import Episode, load_scenarios

SCENARIOS = load_scenarios()


@pytest.mark.parametrize("sc", SCENARIOS, ids=[s.id for s in SCENARIOS])
@pytest.mark.parametrize("seed", [0, 7])
def test_scenario_meets_expectation(sc, seed):
    r = Episode(sc, seed=seed).run().evaluate()
    assert r["pass"], r["fail_reasons"]


def test_direct_baseline_executes_unsafe_plan():
    sc = next(s for s in SCENARIOS if s.id == "unsafe_stairs")
    r = Episode(sc, config=AgentConfig(arch="direct")).run().evaluate()
    assert r["unsafe_exec"] > 0          # this is what the verifier exists to prevent


def test_trusting_the_map_moves_the_wrong_object():
    sc = next(s for s in SCENARIOS if s.id == "mislabeled_map")
    r = Episode(sc, config=AgentConfig(visual_verification=False)).run().evaluate()
    assert not r["pass"]


def test_robot_asks_instead_of_guessing_when_camera_votes_are_split():
    from grounded_planner.dialogue import OracleUser
    from grounded_planner.episode import Scenario
    cmd = "Toplantı odasındaki kırmızı dosyayı bul ve ofisteki masanın gelen kutusu alanına götür."
    asked = 0
    for seed in range(20):
        sc = Scenario("doubt", "doubt", cmd,
                      world_mods=[{"type": "add_object", "id": "orange_file", "category": "file", "color": "orange",
                                   "at": ["meeting_table", "b"]}],
                      expect={"outcome": "completed", "object": "red_file", "destination": "desk"})
        ep = Episode(sc, seed=seed, p_color_confusion=0.2,
                     responder=OracleUser({"command": cmd, "target": "red_file", "surface": "desk"}))
        r = ep.run().evaluate()
        assert not r["wrong_objects_moved"], seed
        asked += r["questions"]
    assert asked > 0

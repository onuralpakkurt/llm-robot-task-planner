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

"""
The IE workbook's style 10356563 on line 12 (New Layout Format.xlsx, OBD sheet): 11 in-line operations,
5.2643 SMV, 15 operators + 1 helper, 100 % standard (as the workbook plans it).
"""
from collections import defaultdict

import pytest

from app.model import solve
from app.schema import Op, Person, Problem, Rules

OBD = [
    # no, seq, smv, machine
    ("1", 1, 0.2695, "SNLS"),
    ("8", 2, 0.3899, "4OL"),
    ("2", 3, 0.5183, "4OL"),
    ("9", 4, 0.7304, "4OL"),
    ("4", 5, 0.2772, "FB"),
    ("5", 6, 0.3000, "SNLS"),
    ("H2", 7, 0.4800, "HEL"),
    ("6", 8, 0.3000, "CYL"),
    ("10", 9, 0.6282, "4OL"),
    ("12", 10, 0.6699, "LSC"),
    ("11", 11, 0.7009, "LSC"),
]
MACHINES = {"4OL": 8, "SNLS": 3, "FB": 1, "CYL": 1, "LSC": 4}
RULES = Rules(minShareMinutes=6, maxOps=4, maxMachineTypes=2, maxSplit=3)


def problem(objective="MAX_OUTPUT", people=16, eff=100, target=0.0, machines=MACHINES, previous=None):
    ops = [Op(id=no, opNo=no, seq=seq, smv=smv, machine=m, manual=m == "HEL") for no, seq, smv, m in OBD]
    persons = [Person(id=f"E{k:02d}", eff={o.id: eff for o in ops}) for k in range(people)]
    return Problem(
        ops=ops,
        operators=persons,
        machineCounts=machines,
        rules=RULES,
        objective=objective,
        targetPerHour=target,
        previous=previous or {},
        timeLimitSec=10,
    )


def check_rules(p: Problem, r):
    ops = {o.id: o for o in p.ops}
    share = defaultdict(float)
    splits = defaultdict(int)
    machine_use = defaultdict(int)
    for st in r.stations:
        assert len(st.tasks) <= p.rules.maxOps
        types = {ops[t.opId].machine for t in st.tasks}
        assert len(types) <= p.rules.maxMachineTypes
        for mt in types:
            machine_use[mt] += 1
        cycle = sum(t.share * ops[t.opId].smv for t in st.tasks)  # 100 % standard
        assert cycle <= 60 / r.P + 1e-3, f"station {st.pos} cycle {cycle} above takt {60 / r.P}"
        for t in st.tasks:
            share[t.opId] += t.share
            splits[t.opId] += 1
    for o in p.ops:
        assert share[o.id] == pytest.approx(1, abs=1e-3), f"op {o.id} covered {share[o.id]}"
        assert splits[o.id] <= p.rules.maxSplit
    for mt, n in machine_use.items():
        if mt in p.machineCounts:
            assert n <= p.machineCounts[mt]
    assert [s.pos for s in r.stations] == list(range(1, len(r.stations) + 1))


def test_max_output_beats_the_hand_layout():
    p = problem()
    r = solve(p)
    assert r.status in ("OPTIMAL", "FEASIBLE")
    check_rules(p, r)
    # 4 cutter machines carry ops 12 + 11 (1.3708 min): 240 / 1.3708 = 175.1 pcs/h is the ceiling.
    assert r.P == pytest.approx(175.08, abs=0.5)
    assert len(r.stations) <= 16
    assert any("cutter" in r.binding.lower() or "LSC" in r.binding for _ in [0])


def test_more_cutters_reach_pitch_time():
    p = problem(machines={**MACHINES, "LSC": 6})
    r = solve(p)
    check_rules(p, r)
    # 16 people on 5.2643 SMV: 60 / (5.2643 / 16) = 182.4 pcs/h with perfect balance. The 6 min/h smallest share
    # costs about one piece (proven optimum 181.28); without it the solver reaches pitch time.
    assert 180.5 <= r.P <= 182.37
    p.rules.minShareMinutes = 0
    assert solve(p).P == pytest.approx(182.36, abs=0.1)


def test_min_manpower_meets_target_with_fewer_people():
    p = problem("MIN_MANPOWER", target=120)
    r = solve(p)
    assert r.status in ("OPTIMAL", "FEASIBLE")
    check_rules(p, r)
    assert r.P >= 120
    assert len(r.stations) <= 12  # 120 × 5.2643 / 60 = 10.5 people


def test_balance_keeps_output():
    best = solve(problem()).P
    r = solve(problem("BALANCE"))
    check_rules(problem("BALANCE"), r)
    assert r.P == pytest.approx(best, abs=0.05)


def test_min_movements_keeps_people_on_their_work():
    first = solve(problem())
    previous = {st.operatorId: [t.opId for t in st.tasks] for st in first.stations}
    p = problem("MIN_MOVEMENTS", previous=previous)
    r = solve(p)
    check_rules(p, r)
    same = sum(1 for st in r.stations if sorted(t.opId for t in st.tasks) == sorted(previous.get(st.operatorId, [])))
    assert same >= len(r.stations) - 2


def test_unqualified_operation_is_explained():
    p = problem()
    for person in p.operators:
        person.eff.pop("6")
    r = solve(p)
    assert r.status == "INFEASIBLE"
    assert "op 6" in r.note


def test_missing_machine_is_explained():
    r = solve(problem(machines={**MACHINES, "CYL": 0}))
    assert r.status == "INFEASIBLE"
    assert "CYL" in r.note

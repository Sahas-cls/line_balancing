"""
Line balancing as one CP-SAT model. Every operator who gets work is one workstation, as on the IE workbook's
Layout sheet: an operation may be spread over several operators, and an operator may combine operations.

Units are integers so the model is exact:
  t[i,j]  centi-minutes per hour operator j spends on operation i (0..6000)
  eff     percent (1..100) of standard operator j reaches on operation i
  smv     1/10 000 minute
  P       centi-pieces per hour: the line output

Operation i produces  Σ_j (eff/100)·(t/100) / smv  pieces per hour, so "every operation keeps up with P" is
  100 · Σ_j eff[i,j]·t[i,j]  ≥  P · smv_i

Hard rules (factory balancing settings, per run):
  minShare·x ≤ t ≤ 6000·x            an operator either does a useful share of an operation or none of it
  Σ_i t[i,j] ≤ 6000·u[j]             an hour has 60 minutes
  Σ_i x[i,j] ≤ maxOps                operations per operator
  x[i,j] ≤ y[j,m(i)]; Σ_m y ≤ K      machine types per operator
  Σ_j x[i,j] ≤ maxSplit              operators sharing one operation
  Σ_j y[j,m] ≤ machines of type m    the line's machine count (manual workplaces have no limit)

Goals are lexicographic: phase 1 settles the main goal, phase 2 keeps it and improves the second one.

Sewing sequence (soft): phase 2 also keeps each workstation's work close together in the sequence. A station's
spread is the distance, in sequence steps, between its first and last operation; the tidy-up minimises the total
spread, so a station does not mix op 5 with op 80 and send pieces back up the line. It never costs output.
"""
from __future__ import annotations

import math
import os
import time
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from .schema import Problem, Rules, SolveResponse, StationOut, TaskOut
from .order import order_stations

HOUR = 6000  # centi-minutes
# Tidy-up weights (output already fixed).
W_SEQ = 20
W_SPLIT = 1
W_MACHINE = 1
# Share of the time budget kept for the tidy-up phase. Output comes first, so it stays small. Tested on Line 04 /
# 1617 (109 ops, 35 operators): the sequence spread keeps falling the longer the tidy-up runs, so the Thorough
# search time gives the most compact stations.
TIDY_SHARE = 0.2


@dataclass
class Built:
    model: cp_model.CpModel
    P: cp_model.IntVar
    x: dict[tuple[int, int], cp_model.IntVar]
    t: dict[tuple[int, int], cp_model.IntVar]
    y: dict[tuple[int, str], cp_model.IntVar]
    u: list[cp_model.IntVar]
    load: list[cp_model.IntVar]
    smv: list[int] = field(default_factory=list)
    spread: object = None  # total sequence spread of all stations, built on first use


def _seq_spread(b: Built, p: Problem):
    """Σ over stations of (last − first sequence step of its work). Steps are dense ranks of seq, so gaps in the
    numbering (10, 20, 30 …) don't count."""
    if b.spread is not None:
        return b.spread
    rank = {v: n for n, v in enumerate(sorted({o.seq for o in p.ops}))}
    step = [rank[o.seq] for o in p.ops]
    top = max(step, default=0)
    m = b.model
    parts = []
    for j in range(len(p.operators)):
        mine = [i for i in range(len(p.ops)) if (i, j) in b.x]
        if len(mine) < 2 or min(step[i] for i in mine) == max(step[i] for i in mine):
            continue
        hi = m.new_int_var(0, top, f"seqhi{j}")
        lo = m.new_int_var(0, top, f"seqlo{j}")
        for i in mine:
            m.add(hi >= step[i]).only_enforce_if(b.x[i, j])
            m.add(lo <= step[i]).only_enforce_if(b.x[i, j])
        m.add(lo <= hi)
        parts.append(hi - lo)
    b.spread = sum(parts) if parts else 0
    return b.spread


def _tidy(b: Built, p: Problem):
    """Tidy-up objective at a fixed output. One step of sequence spread outweighs 20 extra operator-operation pairs,
    so the sequence comes first; splits, machine types and skill-grade gaps (one point per grade step) break ties.
    (A separate spread-then-splits pass was tried: its second stage rarely finished in time.)"""
    return W_SEQ * _seq_spread(b, p) + W_SPLIT * sum(b.x.values()) + W_MACHINE * sum(b.y.values()) + _costs(b, p, 20)


def _build(p: Problem, rules: Rules, machine_limits: bool = True) -> Built:
    m = cp_model.CpModel()
    ops, people = p.ops, p.operators
    smv = [max(1, round(o.smv * 10_000)) for o in ops]
    min_share = max(0, min(HOUR, round(rules.minShareMinutes * 100)))

    # Upper bound on output: everyone at full efficiency on the shortest total work.
    total = sum(smv) / 10_000
    ub = math.ceil(100 * 60 * max(1, len(people)) / max(total, 1e-4)) + 1
    # At least 0.01 pcs/h: an output of 0 "satisfies" everything and would hide an impossible problem.
    P = m.new_int_var(1, ub, "P")

    x: dict[tuple[int, int], cp_model.IntVar] = {}
    t: dict[tuple[int, int], cp_model.IntVar] = {}
    for j, person in enumerate(people):
        for i, o in enumerate(ops):
            if person.eff.get(o.id, 0) <= 0:
                continue  # not qualified
            x[i, j] = m.new_bool_var(f"x{i}_{j}")
            t[i, j] = m.new_int_var(0, HOUR, f"t{i}_{j}")
            m.add(t[i, j] <= HOUR * x[i, j])
            m.add(t[i, j] >= min_share * x[i, j])

    u = [m.new_bool_var(f"u{j}") for j in range(len(people))]
    load = []
    y: dict[tuple[int, str], cp_model.IntVar] = {}
    machines = sorted({o.machine for o in ops})
    for j in range(len(people)):
        mine = [i for i in range(len(ops)) if (i, j) in x]
        lj = m.new_int_var(0, HOUR, f"load{j}")
        m.add(lj == sum(t[i, j] for i in mine))
        m.add(lj <= HOUR * u[j])
        for i in mine:
            m.add(u[j] >= x[i, j])
        load.append(lj)
        if mine:
            m.add(sum(x[i, j] for i in mine) <= rules.maxOps)
            used_types = []
            for mt in machines:
                mine_mt = [i for i in mine if ops[i].machine == mt]
                if not mine_mt:
                    continue
                y[j, mt] = m.new_bool_var(f"y{j}_{mt}")
                for i in mine_mt:
                    m.add(x[i, j] <= y[j, mt])
                used_types.append(y[j, mt])
            m.add(sum(used_types) <= rules.maxMachineTypes)
        else:
            m.add(u[j] == 0)

    for i, o in enumerate(ops):
        who = [j for j in range(len(people)) if (i, j) in x]
        if not who:
            m.add_bool_or([])  # nobody can do it: infeasible, explained by diagnose()
            continue
        m.add(sum(x[i, j] for j in who) <= rules.maxSplit)
        m.add(100 * sum(people[j].eff[o.id] * t[i, j] for j in who) >= P * smv[i])

    if machine_limits:
        for mt in machines:
            if mt in p.machineCounts:
                m.add(sum(v for (j, k), v in y.items() if k == mt) <= p.machineCounts[mt])

    return Built(m, P, x, t, y, u, load, smv)


class _Snap:
    """The values of one solution, kept so a later phase that finds nothing in its time can't lose it."""

    def __init__(self, s: cp_model.CpSolver, b: Built):
        vs = [b.P, *b.x.values(), *b.t.values(), *b.y.values(), *b.u, *b.load]
        self._v = {v.index: s.value(v) for v in vs}

    def value(self, v) -> int:
        return self._v[v.index]


def _solver(seconds: float) -> cp_model.CpSolver:
    s = cp_model.CpSolver()
    s.parameters.max_time_in_seconds = max(0.5, seconds)
    # One search worker per CPU core (8 to 16): more workers try more strategies at once.
    s.parameters.num_workers = max(8, min(16, os.cpu_count() or 8))
    return s


def _ok(status) -> bool:
    return status in (cp_model.OPTIMAL, cp_model.FEASIBLE)


def _hint_from(b: Built, s: cp_model.CpSolver):
    b.model.clear_hints()
    for v in [*b.x.values(), *b.t.values()]:
        b.model.add_hint(v, s.value(v))


def _hint_previous(b: Built, p: Problem):
    """Start from the line's running plan: who does what today."""
    if not p.previous:
        return
    idx_op = {o.id: i for i, o in enumerate(p.ops)}
    for j, person in enumerate(p.operators):
        today = {idx_op[o] for o in p.previous.get(person.id, []) if o in idx_op}
        for i in range(len(p.ops)):
            if (i, j) in b.x:
                b.model.add_hint(b.x[i, j], 1 if i in today else 0)


def solve(p: Problem) -> SolveResponse:
    t0 = time.perf_counter()
    if not p.ops or not p.operators:
        return SolveResponse(status="INFEASIBLE", note="Nothing to balance: no operations or no operators present.", ms=0)

    # One time budget for the whole run. The main goal (phase 1) gets most of it, because that decides the
    # output; the tidy-up phase 2 (fewer splits, balance, movements) gets a capped slice of what is left.
    budget = float(p.timeLimitSec)
    deadline = t0 + budget
    left = lambda: max(0.0, deadline - time.perf_counter())  # noqa: E731
    tidy_cap = max(5.0, TIDY_SHARE * budget)

    target = max(0, round(p.targetPerHour * 100))
    b = _build(p, p.rules)
    _hint_previous(b, p)
    s = _solver(budget)
    status_text = "OPTIMAL"
    note = ""
    # Every phase keeps the previous phase's goals as constraints, so the latest solution found is the best one.
    last: _Snap | None = None

    def run(seconds: float):
        nonlocal last
        s.parameters.max_time_in_seconds = max(1.0, seconds)
        st = s.solve(b.model)
        if _ok(st):
            last = _Snap(s, b)
        return st

    def tidy(seconds: float):
        """Output already fixed: compact sewing sequence on every station, then fewer splits and machine types."""
        b.model.minimize(_tidy(b, p))
        return run(seconds)

    def best_output(main_share: float):
        """Max output, then the same output with the fewest splits and combinations and the cheapest skill matches."""
        nonlocal status_text
        b.model.maximize(b.P)
        st = run(main_share * left())
        if not _ok(st):
            return st
        if st != cp_model.OPTIMAL:
            status_text = "FEASIBLE"
        best = s.value(b.P)
        _hint_from(b, s)
        b.model.add(b.P >= best)
        tidy(min(tidy_cap, left()))  # if it finds nothing in time, the max-output solution stands
        return st

    if p.objective == "MIN_MANPOWER":
        # Phase 1: fewest people that still reach the target.
        b.model.add(b.P >= target)
        b.model.minimize(sum(b.u))
        st = run(0.4 * budget)
        if _ok(st):
            people = round(s.objective_value)
            if st != cp_model.OPTIMAL:
                status_text = "FEASIBLE"
            _hint_from(b, s)
            # Phase 2: with that many people, as much output as possible.
            b.model.add(sum(b.u) <= people)
            b.model.maximize(b.P)
            st = run(max(1.0, left() - min(tidy_cap, 0.5 * left())))
            if _ok(st):
                # Phase 3: same people and output, tidy work (sequence, splits).
                best = s.value(b.P)
                _hint_from(b, s)
                b.model.add(b.P >= best)
                tidy(max(1.0, left()))
        else:
            # Target out of reach (or not reached in the time allowed): the best output with everyone, solved
            # the same way as MAX_OUTPUT.
            proven = st == cp_model.INFEASIBLE
            b = _build(p, p.rules)
            last = None
            _hint_previous(b, p)
            st = best_output(1 - TIDY_SHARE)
            status_text = "TARGET_NOT_MET"
            note = (
                f"The target of {p.targetPerHour:.1f} pcs/h is not reachable with the {len(p.operators)} operators present."
                if proven
                else f"No plan reaching {p.targetPerHour:.1f} pcs/h was found in the time allowed."
            ) + " Showing the best output with everyone present."
    elif p.objective in ("MIN_MOVEMENTS", "BALANCE"):
        # Phase 1: highest output.
        b.model.maximize(b.P)
        st = run((1 - TIDY_SHARE) * budget)
        if _ok(st):
            best = s.value(b.P)
            if st != cp_model.OPTIMAL:
                status_text = "FEASIBLE"
            _hint_from(b, s)
            if p.objective == "MIN_MOVEMENTS" and p.previous:
                floor = min(target, int(best * 0.97)) if target else int(best * 0.97)
                b.model.add(b.P >= max(floor, 1))
                # Movements first; sequence spread only breaks ties.
                b.model.minimize(1000 * _movements(b, p) + _seq_spread(b, p))
            elif p.objective == "BALANCE":
                b.model.add(b.P >= best)
                hi = b.model.new_int_var(0, HOUR, "hi")
                lo = b.model.new_int_var(0, HOUR, "lo")
                for j, lj in enumerate(b.load):
                    b.model.add(hi >= lj)
                    b.model.add(lo <= lj + HOUR * (1 - b.u[j]))
                # Even loads first (centi-minutes); sequence spread only breaks ties.
                b.model.minimize(100 * (hi - lo) + _seq_spread(b, p))
            else:
                b.model.add(b.P >= best)
            # If phase 2 finds nothing in time, phase 1's answer stands.
            if p.objective == "MIN_MOVEMENTS" and not p.previous:
                tidy(max(3.0, min(tidy_cap, left())))
            else:
                run(max(3.0, min(tidy_cap, left())))
    else:
        st = best_output(1 - TIDY_SHARE)

    ms = round((time.perf_counter() - t0) * 1000)
    if last is None:
        return SolveResponse(status="INFEASIBLE", note=diagnose(p), ms=ms)
    if not _ok(st) and status_text == "OPTIMAL":
        status_text = "FEASIBLE"
    sol = last

    out = _read(b, sol, p)
    P = sol.value(b.P) / 100
    if status_text != "TARGET_NOT_MET" and target and sol.value(b.P) < target:
        status_text = "TARGET_NOT_MET"
        note = f"Best output {P:.1f} pcs/h is below the target of {p.targetPerHour:.1f} pcs/h."
    # A machine type limits output when every machine of it is in use and the people on them have no idle time.
    at_limit = []
    for mt, n in p.machineCounts.items():
        users = [j for (j, k), v in b.y.items() if k == mt and sol.value(v)]
        if users and len(users) >= n and all(sol.value(b.load[j]) >= HOUR - 100 for j in users):
            at_limit.append(mt)
    return SolveResponse(
        status=status_text,
        note=note,
        P=P,
        stations=out,
        binding=_binding(b, sol, p, at_limit),
        atLimit=sorted(at_limit),
        ms=round((time.perf_counter() - t0) * 1000),
    )


def _movements(b: Built, p: Problem):
    """Operator-operation pairs that differ from the running plan."""
    idx_op = {o.id: i for i, o in enumerate(p.ops)}
    terms = []
    for j, person in enumerate(p.operators):
        today = {idx_op[o] for o in p.previous.get(person.id, []) if o in idx_op}
        for i in range(len(p.ops)):
            if (i, j) in b.x:
                terms.append(1 - b.x[i, j] if i in today else b.x[i, j])
    return sum(terms)


def _costs(b: Built, p: Problem, per: int = 1):
    terms = []
    for (i, j), v in b.x.items():
        c = p.operators[j].cost.get(p.ops[i].id, 0)
        if c:
            terms.append(max(1, c // per) * v)
    return sum(terms) if terms else 0


def _read(b: Built, s: "_Snap", p: Problem) -> list[StationOut]:
    # Each operation's work goes to its operators in proportion to what they produce; shares sum to 1 exactly.
    made: dict[int, dict[int, int]] = {}
    for (i, j), tv in b.t.items():
        if s.value(b.x[i, j]) and s.value(tv) > 0:
            made.setdefault(i, {})[j] = p.operators[j].eff[p.ops[i].id] * s.value(tv)
    by_person: dict[int, list[TaskOut]] = {}
    for i, parts in made.items():
        total = sum(parts.values())
        items = sorted(parts.items())
        acc = 0.0
        for n, (j, v) in enumerate(items):
            share = round(v / total, 4) if n < len(items) - 1 else round(1 - acc, 4)
            acc += share
            if share > 0:
                by_person.setdefault(j, []).append(TaskOut(opId=p.ops[i].id, share=share))
    return order_stations(p, {p.operators[j].id: tasks for j, tasks in by_person.items()})


def _binding(b: Built, s: "_Snap", p: Problem, at_limit: list[str]) -> str:
    if at_limit:
        return "Machines at their limit: " + ", ".join(f"{p.machineCounts[m]} × {p.machineNames.get(m, m)}" for m in sorted(at_limit))
    used = [j for j in range(len(p.operators)) if s.value(b.u[j])]
    full = [j for j in used if s.value(b.load[j]) >= HOUR - 50]
    if used and len(used) == len(p.operators):
        return f"Operator time: all {len(used)} operators present are used ({len(full)} fully loaded)"
    if used:
        return f"Skill and sharing rules: {len(p.operators) - len(used)} operators present could not be given useful work"
    return ""


def diagnose(p: Problem) -> str:
    """Why no plan exists: the first rule whose relaxation makes the model feasible."""
    for o in p.ops:
        if not any(person.eff.get(o.id, 0) > 0 for person in p.operators):
            return f"Nobody present is qualified for op {o.opNo} ({o.name}). Lower the minimum skill level or update the skill matrix."
        if o.machine in p.machineCounts and p.machineCounts[o.machine] <= 0:
            return f"The line has no {p.machineNames.get(o.machine, o.machine)} machine, needed by op {o.opNo}. Add one on Machine capacity."
    # Too few qualified people for the number of operations on one machine type. Each of them can take at most
    # maxOps operations, and no more than 60/minShare (each share takes at least minShare minutes of the hour).
    per_person = p.rules.maxOps
    if p.rules.minShareMinutes > 0:
        per_person = min(per_person, int(60 // p.rules.minShareMinutes))
    by_type: dict[str, list] = {}
    for o in p.ops:
        by_type.setdefault(o.machine, []).append(o)
    short = []
    for mt, mops in by_type.items():
        who = {person.id for person in p.operators for o in mops if person.eff.get(o.id, 0) > 0}
        if len(who) * per_person < len(mops):
            short.append((len(mops) - len(who) * per_person, mt, len(mops), len(who)))
    if short:
        short.sort(reverse=True)
        limit = "operations per operator" if per_person == p.rules.maxOps else "smallest useful share"
        parts = [
            f"{_mname(p, mt)} has {n} operations but only {k} qualified operator{'s' if k != 1 else ''} present "
            f"(they can cover {k * per_person})"
            for _, mt, n, k in short[:3]
        ]
        more = f" and {len(short) - 3} more machine types" if len(short) > 3 else ""
        return (
            f"Not enough qualified operators: {'; '.join(parts)}{more}. Each operator can take at most {per_person} "
            f"operations (the {limit} rule). Mark more operators present, add their machine skills on the skill matrix, "
            f"lower the minimum skill level, or allow more operations per operator."
        )
    trials = [
        ("machine counts", "Add machines on the Machine capacity page", None),
        ("max operators per operation", "Allow more operators to share one operation", p.rules.model_copy(update={"maxSplit": 99})),
        ("max operations per operator", "Allow more operations per operator", p.rules.model_copy(update={"maxOps": 99})),
        ("max machine types per operator", "Allow more machine types per operator", p.rules.model_copy(update={"maxMachineTypes": 99})),
        ("smallest useful share", "Lower the smallest useful share", p.rules.model_copy(update={"minShareMinutes": 0})),
    ]
    for name, fix, rules in trials:
        b = _build(p, rules or p.rules, machine_limits=rules is not None)
        b.model.add(b.P >= 1)
        if _ok(_solver(3).solve(b.model)):
            return f"The {name} rule makes every plan impossible. {fix}."
    return "No plan satisfies the rules with the operators present. Mark more operators present or relax the rules."


def _mname(p: Problem, code: str) -> str:
    name = p.machineNames.get(code, code)
    return code if name == code or not name else f"{code} ({name})"

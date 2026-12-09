"""
Puts the stations in line order. The workbook's Layout sheet numbers stations zig-zag along a two-sided line
(1 left, 2 right, 3 left …) with work flowing in sewing-sequence order, so stations are sorted by the
SMV-weighted mean sequence of their work, then numbered 1..N.
"""
from __future__ import annotations

from .schema import Problem, StationOut, TaskOut


def order_stations(p: Problem, work: dict[str, list[TaskOut]]) -> list[StationOut]:
    ops = {o.id: o for o in p.ops}

    def key(item: tuple[str, list[TaskOut]]):
        tasks = item[1]
        weight = sum(t.share * ops[t.opId].smv for t in tasks) or 1
        mean_seq = sum(t.share * ops[t.opId].smv * ops[t.opId].seq for t in tasks) / weight
        return (mean_seq, min(ops[t.opId].seq for t in tasks), item[0])

    ordered = sorted(((pid, tasks) for pid, tasks in work.items() if tasks), key=key)
    return [
        StationOut(pos=n + 1, operatorId=pid, tasks=sorted(tasks, key=lambda t: ops[t.opId].seq))
        for n, (pid, tasks) in enumerate(ordered)
    ]

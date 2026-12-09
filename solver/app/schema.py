"""Request and response of POST /solve. Ids are strings so the API can send database ids or EPF numbers."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

Objective = Literal["MAX_OUTPUT", "MIN_MANPOWER", "MIN_MOVEMENTS", "BALANCE"]


class Op(BaseModel):
    id: str
    opNo: str = ""
    name: str = ""
    seq: int = 0
    smv: float = Field(gt=0)
    machine: str
    manual: bool = False


class Person(BaseModel):
    id: str
    # Percent of standard on each operation. Missing or 0 = not qualified (below the minimum skill level).
    eff: dict[str, int] = {}
    # Optional preference cost per operation (e.g. grade below the operation's grade); used to break ties.
    cost: dict[str, int] = {}


class Rules(BaseModel):
    minShareMinutes: float = Field(6, ge=0, le=60)
    maxOps: int = Field(4, ge=1, le=99)
    maxMachineTypes: int = Field(2, ge=1, le=99)
    maxSplit: int = Field(3, ge=1, le=99)


class Problem(BaseModel):
    ops: list[Op]
    operators: list[Person]
    # Machines of each type on the line. Types not listed (manual workplaces) have no limit.
    machineCounts: dict[str, int] = {}
    machineNames: dict[str, str] = {}
    rules: Rules = Rules()
    objective: Objective = "MAX_OUTPUT"
    targetPerHour: float = 0
    # The running plan: operator id → operation ids, for MIN_MOVEMENTS and as a starting point.
    previous: dict[str, list[str]] = {}
    timeLimitSec: float = Field(20, ge=1, le=600)


class TaskOut(BaseModel):
    opId: str
    share: float


class StationOut(BaseModel):
    pos: int
    operatorId: str
    tasks: list[TaskOut]


class SolveResponse(BaseModel):
    status: Literal["OPTIMAL", "FEASIBLE", "TARGET_NOT_MET", "INFEASIBLE"]
    note: str = ""
    P: float = 0
    stations: list[StationOut] = []
    binding: str = ""
    atLimit: list[str] = []
    ms: int = 0

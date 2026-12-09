"""LineIQ optimiser: OR-Tools CP-SAT behind a small HTTP API. Only the LineIQ API calls it."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from ortools import __version__ as ortools_version

from .model import solve
from .schema import Problem, SolveResponse

app = FastAPI(title="LineIQ optimiser", version="1.0.0")


@app.get("/health")
def health():
    return {"ok": True, "engine": f"OR-Tools CP-SAT {ortools_version}"}


@app.post("/solve", response_model=SolveResponse)
async def solve_route(problem: Problem) -> SolveResponse:
    # CP-SAT blocks; keep the event loop free for health checks while it searches.
    return await run_in_threadpool(solve, problem)

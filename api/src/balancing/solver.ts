/**
 * Client for the optimiser service (solver/: OR-Tools CP-SAT behind FastAPI) and the problem it is given.
 * SOLVER_URL defaults to http://localhost:4100 (npm run dev starts it). No fallback: if it is down the run fails
 * with a clear message instead of quietly using a weaker method.
 */
import { HttpError } from '../lib/errors.js';
import type { LineCtx, Rules } from './context.js';
import { targetPerHour } from './evaluate.js';

const SOLVER_URL = (process.env.SOLVER_URL ?? 'http://localhost:4100').replace(/\/+$/, '');

export type Objective = 'MAX_OUTPUT' | 'MIN_MANPOWER' | 'MIN_MOVEMENTS' | 'BALANCE';

export interface SolveAnswer {
  status: 'OPTIMAL' | 'FEASIBLE' | 'TARGET_NOT_MET' | 'INFEASIBLE';
  note: string;
  P: number;
  stations: { pos: number; operatorId: string; tasks: { opId: string; share: number }[] }[];
  binding: string;
  atLimit: string[];
  ms: number;
}

/** How long the optimiser may search. Longer finds better plans on big styles; small styles finish early anyway. */
export const SEARCH_SECONDS = { quick: 20, standard: 60, thorough: 180 } as const;
export type Search = keyof typeof SEARCH_SECONDS;

export interface RunInput {
  targetDay: number;
  search?: Search;
  objective: Objective;
  basis: 'skill' | 'standard';
  present: string[];
  rules: Rules;
}

/** Operator grade A+ > A > B > C > D; operation grades A–D. A gap below the operation's grade costs a little. */
const GRADE_RANK: Record<string, number> = { 'A+': 5, A: 4, B: 3, C: 2, D: 1 };

export function buildProblem(ctx: LineCtx, input: RunInput) {
  const present = new Set(input.present);
  const s = ctx.settings;
  const active = ctx.plans.find((p) => p.status === 'ACTIVE');
  const previous: Record<string, string[]> = {};
  active?.stations.forEach((st) => {
    if (st.operator) previous[st.operator.epf] = st.tasks.map((t) => t.operation.opNo);
  });
  const effOf = (lv: number) => (input.basis === 'standard' ? 100 : (s[`effLevel${Math.min(4, lv)}` as 'effLevel1'] ?? 0));

  return {
    ops: ctx.operations.map((o) => ({ id: o.no, opNo: o.no, name: o.name, seq: o.seq, smv: o.smv, machine: o.machine, manual: !!ctx.machines[o.machine]?.manual })),
    operators: ctx.operators
      .filter((p) => present.has(p.id))
      .map((p) => {
        const eff: Record<string, number> = {};
        const cost: Record<string, number> = {};
        for (const o of ctx.operations) {
          const lv = p.skills[o.no] ?? 0;
          if (lv < input.rules.minSkillLevel) continue; // not qualified
          eff[o.no] = Math.max(1, Math.round(effOf(lv)));
          const gap = (GRADE_RANK[o.grade] ?? 0) - (GRADE_RANK[p.grade] ?? 0);
          if (gap > 0) cost[o.no] = 20 * gap;
        }
        return { id: p.id, eff, cost };
      }),
    machineCounts: Object.fromEntries(Object.entries(ctx.machinesAvail).filter(([m]) => !ctx.machines[m]?.manual)),
    machineNames: Object.fromEntries(Object.values(ctx.machines).map((m) => [m.code, m.name])),
    rules: {
      minShareMinutes: input.rules.minShareMinutes,
      maxOps: input.rules.maxOpsPerOperator,
      maxMachineTypes: input.rules.maxMachineTypesPerOperator,
      maxSplit: input.rules.maxOperatorsPerOperation,
    },
    objective: input.objective,
    targetPerHour: targetPerHour(s, input.targetDay),
    previous,
    timeLimitSec: SEARCH_SECONDS[input.search ?? 'standard'],
  };
}

export async function callSolver(problem: ReturnType<typeof buildProblem>): Promise<SolveAnswer> {
  let res: Response;
  try {
    res = await fetch(`${SOLVER_URL}/solve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(problem),
      signal: AbortSignal.timeout((problem.timeLimitSec + 60) * 1000),
    });
  } catch (e) {
    const timedOut = e instanceof Error && e.name === 'TimeoutError';
    throw new HttpError(
      503,
      timedOut ? 'The optimiser did not answer within 90 seconds. Try again, or relax the rules.' : 'The optimiser is not running. Start it with npm run dev (or npm run dev:solver).',
      'SOLVER_UNAVAILABLE',
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error('solver error', res.status, body.slice(0, 2000));
    throw new HttpError(502, `The optimiser rejected the problem (${res.status}).`, 'SOLVER_ERROR');
  }
  return (await res.json()) as SolveAnswer;
}

export async function solverHealth(): Promise<{ ok: boolean; engine?: string }> {
  try {
    const res = await fetch(`${SOLVER_URL}/health`, { signal: AbortSignal.timeout(2_000) });
    return res.ok ? ((await res.json()) as { ok: boolean; engine: string }) : { ok: false };
  } catch {
    return { ok: false };
  }
}

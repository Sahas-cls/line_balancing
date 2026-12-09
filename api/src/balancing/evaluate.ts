/**
 * The IE maths for one plan, the same as web/src/features/balancing/engine.ts evaluate() (which the layout editor
 * runs on every drag). The API runs it when a plan is saved and stores the figures as the plan's metrics.
 *
 *   per item   std = share × SMV, min = std ÷ efficiency
 *   station    cycle = Σ min, std = Σ std
 *   line       output = 60 ÷ slowest cycle, LBE = Σ cycle ÷ (N × slowest), line eff = output × SMV ÷ (N × 60)
 */
import type { LineCtx, StationDto } from './context.js';

export const availMinutes = (s: LineCtx['settings']) => s.hoursPerDay * 60 - (s.breakMinutes || 0);
export const targetPerHour = (s: LineCtx['settings'], targetDay: number) => targetDay / (availMinutes(s) / 60);

export function effFor(ctx: LineCtx, emp: string | null, no: string, basis: string) {
  if (basis === 'standard' || !emp) return 1;
  const lv = ctx.operators.find((o) => o.id === emp)?.skills[no] ?? 0;
  if (lv <= 0) return 0.15;
  return (ctx.settings[`effLevel${Math.min(4, lv)}` as 'effLevel1'] ?? 0) / 100;
}

export interface Issue {
  sev: 'error' | 'warning';
  text: string;
}

export function evaluate(ctx: LineCtx, stations: StationDto[], basis: string, targetDay: number, minSkillLevel = ctx.settings.minSkillLevel) {
  const ops = new Map(ctx.operations.map((o) => [o.no, o]));
  const evals = stations.map((st) => {
    const items = st.ops
      .filter((a) => ops.has(a.no))
      .map((a) => {
        const op = ops.get(a.no)!;
        const eff = effFor(ctx, st.emp, a.no, basis);
        const std = a.share * op.smv;
        return { ...a, op, eff, std, min: std / eff, level: ctx.operators.find((o) => o.id === st.emp)?.skills[a.no] ?? 0 };
      });
    return {
      ...st,
      items,
      cycle: items.reduce((t, i) => t + i.min, 0),
      std: items.reduce((t, i) => t + i.std, 0),
      machines: [...new Set(items.map((i) => i.op.machine))],
    };
  });
  const staffed = evals.filter((s) => s.emp && s.items.length);
  const N = staffed.length;
  const smv = ctx.operations.reduce((t, o) => t + o.smv, 0);
  const maxCycle = N ? Math.max(...staffed.map((s) => s.cycle)) : 0;
  const output = maxCycle ? 60 / maxCycle : 0;
  const T = targetPerHour(ctx.settings, targetDay);

  const issues: Issue[] = [];
  for (const o of ctx.operations) {
    const share = evals.reduce((t, s) => t + s.items.filter((i) => i.no === o.no).reduce((a, i) => a + i.share, 0), 0);
    if (share < 0.995) issues.push({ sev: 'error', text: `Op ${o.no} ${o.name} is ${share ? Math.round(share * 100) + '% allocated' : 'not allocated to anyone'}` });
    else if (share > 1.005) issues.push({ sev: 'warning', text: `Op ${o.no} is allocated ${Math.round(share * 100)}% (more than 100%)` });
  }
  const used: Record<string, number> = {};
  for (const s of staffed) {
    for (const m of s.machines) if (!ctx.machines[m]?.manual) used[m] = (used[m] ?? 0) + 1;
    for (const i of s.items) if (i.level < minSkillLevel) issues.push({ sev: 'warning', text: `${s.emp} is level ${i.level} on op ${i.no} (minimum ${minSkillLevel})` });
  }
  for (const [m, n] of Object.entries(used)) {
    const a = ctx.machinesAvail[m] ?? 0;
    if (n > a) issues.push({ sev: 'error', text: `Needs ${n} × ${m} but ${ctx.line.name} has ${a}` });
  }

  const bottleneck = staffed.find((s) => s.cycle === maxCycle);
  return {
    stations: evals,
    metrics: {
      N,
      smv: round(smv, 4),
      maxCycle: round(maxCycle, 4),
      output: round(output, 2),
      daily: round(output * (availMinutes(ctx.settings) / 60), 0),
      pitch: N ? round(smv / N, 4) : 0,
      lineEff: N ? round((output * smv) / (N * 60), 4) : 0,
      lbe: N && maxCycle ? round(staffed.reduce((t, s) => t + s.cycle, 0) / (N * maxCycle), 4) : 0,
      bottleneck: bottleneck?.pos ?? null,
      targetPerHour: round(T, 2),
      meetsTarget: output >= T - 1e-6,
      errors: issues.filter((i) => i.sev === 'error').length,
      warnings: issues.filter((i) => i.sev === 'warning').length,
    },
    issues,
  };
}
export type PlanEvaluation = ReturnType<typeof evaluate>;

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

/**
 * Line balancing maths. Pure functions over BalancingState.
 *
 * evaluate() is the IE maths for one plan (cycle, output, LBE, issues). The layout editor calls it on every change,
 * so it stays in the browser even after the backend exists.
 *
 * Plans themselves come from the OR-Tools CP-SAT optimiser (solver/, called by POST /api/balancing/runs). The API
 * runs the same maths (api/src/balancing/evaluate.ts) when it saves a plan.
 */
import type { BalancingState, Basis, MachineCode, Objective, Operation, OperatorId, Plan, Station } from './types';
import { fmt, pct } from './format';

export const OBJECTIVES: Record<Objective, { label: string; help: string }> = {
  MAX_OUTPUT: { label: 'Maximise output', help: 'Highest pieces per hour with the operators and machines you have.' },
  MIN_MANPOWER: { label: 'Fewest operators for target', help: 'Meets the target with as few people as possible. Frees operators for other lines.' },
  MIN_MOVEMENTS: { label: 'Fewest movements', help: 'Keeps people at their current operations unless moving them raises output.' },
  BALANCE: { label: 'Even workload', help: 'Highest output first, then spreads work as evenly as possible.' },
};

/* ───────────── Derived inputs ───────────── */

export const totalSmv = (s: BalancingState) => s.operations.reduce((a, o) => a + o.smv, 0);
export const availMinutes = (s: BalancingState) => s.settings.hoursPerDay * 60 - (s.settings.breakMinutes || 0);
export const targetHour = (s: BalancingState) => s.setup.targetDay / (availMinutes(s) / 60);
export const opsByNo = (s: BalancingState) => Object.fromEntries(s.operations.map((o) => [o.no, o]));
export const operatorById = (s: BalancingState, id: OperatorId | null) => (id ? s.operators.find((o) => o.id === id) : undefined);
export const presentOperators = (s: BalancingState) => s.operators.filter((o) => s.present[o.id]);

/** Planning efficiency for a skill level, as a fraction. */
export const effOfLevel = (s: BalancingState, lv: number) =>
  lv <= 0 ? 0 : (s.settings[`effLevel${Math.min(4, lv)}` as 'effLevel1'] ?? 0) / 100;

export const isInvalid = (s: BalancingState, emp: OperatorId | null, no: string) => !!emp && s.invalid[`${emp}|${no}`] !== undefined;

export function level(s: BalancingState, emp: OperatorId | null, no: string): number {
  if (!emp || isInvalid(s, emp, no)) return 0;
  return operatorById(s, emp)?.skills[no] ?? 0;
}

/** Unreadable values are evaluated at the minimum level and flagged; level 0 = not qualified (heavy penalty). */
export function effFor(s: BalancingState, emp: OperatorId, no: string, basis: Basis): number {
  if (basis === 'standard') return 1;
  if (isInvalid(s, emp, no)) return effOfLevel(s, s.settings.minSkillLevel);
  const lv = level(s, emp, no);
  return lv > 0 ? effOfLevel(s, lv) : 0.15;
}

/** A skill-based plan made while the efficiencies were unconfirmed (checked against the settings version it used). */
export const isEstimate = (s: BalancingState, p: Plan) => p.basis === 'skill' && !(p.effConfirmed ?? s.settings.effConfirmed);

/* ───────────── Evaluate one plan ───────────── */

export interface EvalItem {
  no: string;
  share: number;
  op: Operation;
  eff: number;
  level: number;
  invalid: boolean;
  /** Standard minutes per piece. */
  std: number;
  /** Actual minutes per piece at this operator's efficiency. */
  min: number;
}

export interface EvalStation extends Station {
  items: EvalItem[];
  cycle: number;
  std: number;
  machines: MachineCode[];
}

export interface Issue {
  sev: 'error' | 'warning';
  text: string;
  /** Where the fix happens. */
  fix: 'layout' | 'skills' | 'machines';
}

export interface Coverage {
  op: Operation;
  share: number;
  who: EvalStation[];
}

export interface Evaluation {
  stations: EvalStation[];
  staffed: EvalStation[];
  N: number;
  smv: number;
  maxCycle: number;
  output: number;
  daily: number;
  bottleneck: EvalStation | undefined;
  coverage: Coverage[];
  machinesUsed: Record<MachineCode, number>;
  issues: Issue[];
  pitch: number;
  lineEff: number;
  lbe: number;
  targetCycle: number;
  meetsTarget: boolean;
}

export function evaluate(s: BalancingState, p: Plan): Evaluation {
  const OPS = opsByNo(s);
  const name = (id: OperatorId | null) => operatorById(s, id)?.name ?? id ?? '—';
  const stations: EvalStation[] = p.stations.map((st) => {
    const items = st.ops
      .filter((a) => OPS[a.no])
      .map((a) => {
        const op = OPS[a.no];
        const eff = st.emp ? effFor(s, st.emp, a.no, p.basis) : 1;
        return {
          ...a,
          op,
          eff,
          level: level(s, st.emp, a.no),
          invalid: isInvalid(s, st.emp, a.no),
          std: a.share * op.smv,
          min: (a.share * op.smv) / eff,
        };
      });
    return {
      ...st,
      items,
      cycle: items.reduce((x, i) => x + i.min, 0),
      std: items.reduce((x, i) => x + i.std, 0),
      machines: [...new Set(items.map((i) => i.op.machine))],
    };
  });

  const staffed = stations.filter((st) => st.emp && st.items.length);
  const N = staffed.length;
  const smv = totalSmv(s);
  const maxCycle = N ? Math.max(...staffed.map((st) => st.cycle)) : 0;
  const output = maxCycle ? 60 / maxCycle : 0;
  const T = targetHour(s);

  const coverage = s.operations.map((op) => ({
    op,
    share: stations.reduce((x, st) => x + st.items.filter((i) => i.no === op.no).reduce((a, i) => a + i.share, 0), 0),
    who: stations.filter((st) => st.items.some((i) => i.no === op.no)),
  }));

  const machinesUsed: Record<string, number> = {};
  staffed.forEach((st) =>
    st.machines.forEach((m) => {
      if (!s.machines[m]?.manual) machinesUsed[m] = (machinesUsed[m] ?? 0) + 1;
    }),
  );

  const issues: Issue[] = [];
  coverage
    .filter((c) => c.share < 0.995)
    .forEach((c) => issues.push({ sev: 'error', fix: 'layout', text: `Op ${c.op.no} ${c.op.name} is ${c.share ? pct(c.share) + ' allocated' : 'not allocated to anyone'}` }));
  coverage
    .filter((c) => c.share > 1.005)
    .forEach((c) => issues.push({ sev: 'warning', fix: 'layout', text: `Op ${c.op.no} is allocated ${pct(c.share)} (more than 100%)` }));
  staffed.forEach((st) =>
    st.items.forEach((i) => {
      if (i.invalid) issues.push({ sev: 'error', fix: 'skills', text: `${name(st.emp)}: skill on op ${i.no} recorded as "${s.invalid[`${st.emp}|${i.no}`]}" — fix in skill matrix` });
      else if (i.level < s.settings.minSkillLevel) issues.push({ sev: 'warning', fix: 'layout', text: `${name(st.emp)} is level ${i.level} on op ${i.no} (minimum ${s.settings.minSkillLevel})` });
    }),
  );
  Object.entries(machinesUsed).forEach(([m, n]) => {
    const a = s.machinesAvail[m] ?? 0;
    if (n > a) issues.push({ sev: 'error', fix: 'machines', text: `Needs ${n} × ${m} but ${s.line.name} has ${a}` });
  });
  staffed.forEach((st) => {
    if (st.machines.length > s.settings.maxMachineTypesPerOperator) issues.push({ sev: 'warning', fix: 'layout', text: `Station ${st.pos} uses ${st.machines.length} machine types` });
  });

  return {
    stations,
    staffed,
    N,
    smv,
    maxCycle,
    output,
    daily: output * (availMinutes(s) / 60),
    bottleneck: staffed.find((st) => st.cycle === maxCycle),
    coverage,
    machinesUsed,
    issues,
    pitch: N ? smv / N : 0,
    lineEff: N ? (output * smv) / (N * 60) : 0,
    lbe: N && maxCycle ? staffed.reduce((x, st) => x + st.cycle, 0) / (N * maxCycle) : 0,
    targetCycle: T ? 60 / T : 0,
    meetsTarget: output >= T - 1e-6,
  };
}

/* ───────────── Explanations (generated from solver output, no free text) ───────────── */

export type ExplainIcon = 'target' | 'swap' | 'users' | 'list' | 'cpu' | 'info';

export function explain(s: BalancingState, p: Plan, ev: Evaluation, base: Plan | null): { icon: ExplainIcon; text: string }[] {
  const out: { icon: ExplainIcon; text: string }[] = [];
  const name = (id: string | null) => operatorById(s, id)?.name ?? '—';
  const b = ev.bottleneck;
  if (b)
    out.push({
      icon: 'target',
      text: `Bottleneck is station ${b.pos} (${name(b.emp)}, ${b.items.map((x) => 'op ' + x.no).join(' + ')}) at ${fmt(b.cycle, 3)} min/pc, which sets the line at ${fmt(ev.output, 1)} pcs/h.`,
    });
  if (base && p.id !== base.id) {
    const key = (st: Station) => st.ops.map((o) => o.no).sort().join(',');
    const before: Record<string, string> = {};
    base.stations.forEach((st) => st.emp && (before[st.emp] = key(st)));
    const staffed = p.stations.filter((st) => st.emp);
    const moved = staffed.filter((st) => before[st.emp!] !== key(st));
    const added = staffed.filter((st) => before[st.emp!] === undefined);
    out.push({
      icon: 'swap',
      text: `${moved.length} of ${staffed.length} operators change work compared with ${base.short}${
        added.length ? `, including ${added.length} not on today's layout (${added.map((x) => name(x.emp)).join(', ')})` : ''
      }.`,
    });
  }
  const split = ev.coverage.filter((c) => c.who.length > 1);
  if (split.length) out.push({ icon: 'users', text: `${split.length} operations are shared between operators: ${split.map((c) => `op ${c.op.no} (${c.who.length})`).join(', ')}.` });
  const multi = ev.staffed.filter((st) => st.items.length > 1);
  if (multi.length) out.push({ icon: 'list', text: `${multi.length} operators combine two or more operations to fill idle time.` });
  if (p.solve?.atLimit.length)
    out.push({
      icon: 'cpu',
      text: `Machines at their limit: ${p.solve.atLimit.map((m) => `${m} (${s.machinesAvail[m] ?? 0})`).join(', ')}. An extra machine of this type is the most likely way to raise output.`,
    });
  if (p.solve?.binding) out.push({ icon: 'info', text: `What stops more output: ${p.solve.binding}.` });
  return out;
}

/* ───────────── Readiness checks before a run ───────────── */

export interface Check {
  ok: boolean;
  tone: 'green' | 'amber' | 'red' | 'violet';
  title: string;
  text: string;
  /** Route that fixes it. */
  go?: string;
  cta?: string;
  /** Fixed on this page instead of on another route. */
  action?: 'confirm-eff';
}

export function readiness(s: BalancingState): Check[] {
  const present = presentOperators(s);
  const thin = s.operations.filter((o) => present.filter((p) => level(s, p.id, o.no) >= s.settings.minSkillLevel).length <= 1);
  const nobody = s.operations.filter((o) => !present.some((p) => level(s, p.id, o.no) >= s.settings.minSkillLevel));
  const inv = Object.keys(s.invalid).length;
  const plural = (n: number) => (n > 1 ? 's' : '');
  const noMachine = s.noMachine ?? [];
  const short = Object.entries(s.machinesAvail).filter(([, n]) => n <= 0).map(([m]) => m);
  const opsLink = s.style ? `/master/operations?styleId=${s.style.id}` : '/master/operations';
  return [
    s.solver && !s.solver.ok
      ? { ok: false, tone: 'red', title: 'Optimiser not running', text: 'Start it with npm run dev (or npm run dev:solver), then refresh this page.' }
      : { ok: true, tone: 'green', title: 'Optimiser', text: s.solver?.engine ?? 'Ready' },
    !s.operations.length
      ? { ok: false, tone: 'red', title: 'No operations to balance', text: `Style ${s.line.styleCode} has no in-line operations. Import its OB GSD.`, go: '/imports', cta: 'Import' }
      : noMachine.length
        ? { ok: false, tone: 'red', title: 'Operations without a machine', text: `Op ${noMachine.join(', ')} need a machine type before the line can be balanced.`, go: opsLink, cta: 'Fix' }
        : { ok: true, tone: 'green', title: 'Operation bulletin', text: `${s.operations.length} in-line operations · ${fmt(totalSmv(s), 4)} SMV` },
    s.style && !s.style.sequenceConfirmed
      ? { ok: false, tone: 'amber', title: 'Sequence not confirmed', text: 'Stations are ordered along the line by the operation sequence. Check and confirm it first.', go: '/sequence', cta: 'Review' }
      : { ok: true, tone: 'green', title: 'Operation sequence', text: 'Confirmed: stations follow it along the line' },
    nobody.length
      ? { ok: false, tone: 'red', title: 'Operations nobody present can do', text: `${nobody.map((o) => 'op ' + o.no).join(', ')}: no one present reaches level ${s.settings.minSkillLevel} on the machine. Lower the minimum level or update the skill matrix.`, go: '/master/skill-matrix', cta: 'Skills' }
      : { ok: true, tone: 'green', title: 'Qualified people', text: `Every operation has someone present at level ${s.settings.minSkillLevel}+` },
    inv
      ? { ok: false, tone: 'red', title: 'Unreadable skill values', text: `${inv} cell${plural(inv)} outside 1–4 (e.g. "44"). Evaluated at the minimum level until fixed.`, go: '/master/skill-matrix', cta: 'Fix' }
      : { ok: true, tone: 'green', title: 'Skill data', text: 'All values are 0–4' },
    { ok: present.length > 0, tone: present.length ? 'green' : 'red', title: 'Operators available', text: `${present.length} of ${s.operators.length} on the roster are marked present` },
    thin.length
      ? { ok: false, tone: 'amber', title: 'Single-skill risk', text: `${thin.map((o) => 'op ' + o.no).join(', ')} ha${thin.length > 1 ? 've' : 's'} only one qualified operator present.`, go: '/master/skill-matrix', cta: 'View' }
      : { ok: true, tone: 'green', title: 'Skill coverage', text: 'Every operation has 2+ qualified operators' },
    short.length
      ? { ok: false, tone: 'red', title: 'Machines missing on the line', text: `No ${short.join(', ')} on ${s.line.name}. Enter the line's machine counts.`, go: '/capacity', cta: 'Edit' }
      : { ok: true, tone: 'green', title: 'Machine counts', text: Object.entries(s.machinesAvail).map(([m, n]) => `${n}× ${m}`).join(' · '), go: '/capacity', cta: 'Edit' },
    s.setup.basis === 'standard'
      ? { ok: true, tone: 'green', title: 'Efficiency basis', text: '100% standard (same as the workbook). Ignores individual skill.' }
      : s.settings.effConfirmed
        ? { ok: true, tone: 'green', title: 'Skill efficiencies', text: `Confirmed by ${s.settings.effConfirmedBy || 'IE'}` }
        : { ok: false, tone: 'violet', title: 'Skill efficiencies are assumptions', text: 'Results will be labelled Estimate and cannot be approved.', action: 'confirm-eff', cta: 'Confirm' },
  ];
}

/* ───────────── Replacement candidates for one station ───────────── */

export interface Candidate {
  id: OperatorId;
  output: number;
  lowestLevel: number;
  swapWith: number | null;
  issues: number;
}

/** Ranked by resulting line output, then by lowest skill level on the station's work. */
export function candidates(s: BalancingState, p: Plan, pos: number, limit = 6): Candidate[] {
  const st = p.stations.find((x) => x.pos === pos);
  if (!st) return [];
  return presentOperators(s)
    .filter((o) => o.id !== st.emp)
    .map((o) => {
      const trial = applySwap(p, pos, o.id);
      const tev = evaluate(s, trial);
      const other = p.stations.find((x) => x.emp === o.id);
      return {
        id: o.id,
        output: tev.output,
        lowestLevel: st.ops.length ? Math.min(...st.ops.map((it) => level(s, o.id, it.no))) : 0,
        swapWith: other ? other.pos : null,
        issues: tev.issues.length,
      };
    })
    .sort((a, b) => b.output - a.output || b.lowestLevel - a.lowestLevel)
    .slice(0, limit);
}

/** Puts `emp` on station `pos`. If they already hold another station, the two swap. Returns a new plan. */
export function applySwap(p: Plan, pos: number, emp: OperatorId | null): Plan {
  const next = structuredClone(p);
  const to = next.stations.find((x) => x.pos === pos);
  if (!to) return next;
  const from = emp ? next.stations.find((x) => x.emp === emp) : undefined;
  if (from && from !== to) from.emp = to.emp;
  to.emp = emp;
  return next;
}

/* ───────────── Moving an operation between stations ───────────── */

/** Why a move is refused: skill, operations per operator, sharing limit, machine types per operator, machine count. */
export type MoveBlock = 'skill' | 'ops' | 'split' | 'types' | 'machines' | 'other';
export type MoveResult = { ok: true; plan: Plan } | { ok: false; reason: string; code?: MoveBlock };

/**
 * Moves station `from`'s share of operation `no` to station `to` (merging with any share `to` already has). With
 * `amount` (a share, 0–1) only that much moves and `from` keeps the rest, so the operation is shared.
 * Refused, with the reason, when the target station cannot take it under the run's rules: the operator's skill on
 * the operation, operations per operator, machine types per operator, or the line's machine count.
 */
export function moveOperation(s: BalancingState, p: Plan, from: number, to: number, no: string, amount?: number): MoveResult {
  if (from === to) return { ok: false, reason: '' };
  const src = p.stations.find((x) => x.pos === from);
  const dst = p.stations.find((x) => x.pos === to);
  const item = src?.ops.find((o) => o.no === no);
  const op = opsByNo(s)[no];
  if (!src || !dst || !item || !op) return { ok: false, reason: 'That operation is no longer on this station.' };
  const rules = s.settings;
  const machineName = (m: string) => s.machines[m]?.name ?? m;
  const already = dst.ops.some((o) => o.no === no);
  const moved = Math.min(item.share, amount ?? item.share);
  const partial = moved < item.share - 1e-6;

  // The operator on the target station must be qualified for the operation.
  if (dst.emp) {
    const who = operatorById(s, dst.emp)?.name ?? dst.emp;
    if (isInvalid(s, dst.emp, no)) return { ok: false, code: 'skill', reason: `${who}'s skill on op ${no} is unreadable in the skill matrix. Fix it there first.` };
    const lv = level(s, dst.emp, no);
    if (lv < rules.minSkillLevel)
      return {
        ok: false,
        code: 'skill',
        reason: lv
          ? `${who} is level ${lv} on ${machineName(op.machine)} (op ${no}); this run needs level ${rules.minSkillLevel} or more.`
          : `${who} is not trained on ${machineName(op.machine)}, which op ${no} needs.`,
      };
  }

  // Operations per operator.
  if (!already && dst.ops.length + 1 > rules.maxOpsPerOperator)
    return { ok: false, code: 'ops', reason: `Station ${to} already has ${dst.ops.length} operations; the limit is ${rules.maxOpsPerOperator} per operator.` };

  // Operators sharing one operation: a new sharer only when the source keeps part of it.
  if (partial && !already) {
    const sharers = p.stations.filter((x) => x.ops.some((o) => o.no === no)).length;
    if (sharers + 1 > rules.maxOperatorsPerOperation)
      return { ok: false, code: 'split', reason: `Op ${no} is already shared by ${sharers} operators; the limit is ${rules.maxOperatorsPerOperation}.` };
  }

  // Machine types per operator.
  const OPS = opsByNo(s);
  const types = new Set(dst.ops.map((o) => OPS[o.no]?.machine).filter(Boolean) as string[]);
  if (!types.has(op.machine) && types.size + 1 > rules.maxMachineTypesPerOperator)
    return {
      ok: false,
      code: 'types',
      reason: `Station ${to} works on ${[...types].map(machineName).join(' + ')}; adding ${machineName(op.machine)} would exceed ${rules.maxMachineTypesPerOperator} machine type${rules.maxMachineTypesPerOperator > 1 ? 's' : ''} per operator.`,
    };

  const next = structuredClone(p);
  const nSrc = next.stations.find((x) => x.pos === from)!;
  const nDst = next.stations.find((x) => x.pos === to)!;
  const round = (n: number) => Math.round(n * 10_000) / 10_000;
  if (partial) nSrc.ops = nSrc.ops.map((o) => (o.no === no ? { ...o, share: round(o.share - moved) } : o));
  else nSrc.ops = nSrc.ops.filter((o) => o.no !== no);
  const there = nDst.ops.find((o) => o.no === no);
  if (there) there.share = Math.min(1, round(there.share + moved));
  else nDst.ops = [...nDst.ops, { no, share: round(moved) }].sort((a, b) => (OPS[a.no]?.seq ?? 0) - (OPS[b.no]?.seq ?? 0));

  // The line's machines: one machine per station using the type (manual workplaces are not counted).
  if (!s.machines[op.machine]?.manual) {
    const using = (plan: Plan) => plan.stations.filter((st) => st.ops.some((o) => OPS[o.no]?.machine === op.machine)).length;
    const avail = s.machinesAvail[op.machine] ?? 0;
    const after = using(next);
    if (after > avail && after > using(p))
      return { ok: false, code: 'machines', reason: `All ${avail} × ${machineName(op.machine)} machines on ${s.line.name} are already in use. Move the operation to a station that has one.` };
  }
  return { ok: true, plan: next };
}

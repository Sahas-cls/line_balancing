/**
 * Why one station is the bottleneck, and what would relieve it.
 *
 *   parts     what its time is made of (operation by operation)
 *   causes    plain-language reasons: one heavy operation, skill below the top level, the operations limit,
 *             how far above the line average it is, and whether the line is simply closely balanced
 *   fixes     moves of all or part of one of its operations to another station that raise line output,
 *             checked against the run's rules with moveOperation and confirmed with evaluate
 *   blockers  when no move helps: why each of its main operations can't go anywhere else
 */
import { effFor, effOfLevel, evaluate, moveOperation, operatorById, type EvalStation, type MoveBlock } from './engine';
import { fmt, pct, stationLabel } from './format';
import type { BalancingState, Plan } from './types';

export interface InsightPart {
  no: string;
  name: string;
  machine: string;
  min: number;
  /** Fraction of the station's cycle. */
  frac: number;
}

export interface InsightCause {
  tone: 'red' | 'amber' | 'slate';
  title: string;
  text: string;
}

export interface InsightFix {
  no: string;
  name: string;
  to: number;
  toName: string;
  /** Share of the operation that moves (0–1). */
  amount: number;
  /** Whole share of the operation this station has: moving all of it takes the operation off the station. */
  whole: boolean;
  output: number;
  gain: number;
}

export interface InsightBlocker {
  no: string;
  name: string;
  lines: string[];
}

export interface BottleneckInsight {
  isBottleneck: boolean;
  cycle: number;
  output: number;
  next: EvalStation | undefined;
  avg: number;
  parts: InsightPart[];
  causes: InsightCause[];
  fixes: InsightFix[];
  blockers: InsightBlocker[];
}

export function bottleneckInsight(s: BalancingState, p: Plan, pos: number): BottleneckInsight | null {
  const ev = evaluate(s, p);
  const st = ev.stations.find((x) => x.pos === pos);
  if (!st || !st.emp || !st.items.length) return null;
  const cycle = st.cycle;
  const isBottleneck = ev.bottleneck?.pos === pos;
  const others = ev.staffed.filter((x) => x.pos !== pos).sort((a, b) => b.cycle - a.cycle);
  const next = others[0];
  const avg = ev.N ? ev.staffed.reduce((a, x) => a + x.cycle, 0) / ev.N : 0;
  const nameOf = (id: string | null) => operatorById(s, id)?.name ?? id ?? '—';
  const rules = s.settings;
  const topEff = effOfLevel(s, 4);

  const parts: InsightPart[] = [...st.items]
    .sort((a, b) => b.min - a.min)
    .map((i) => ({ no: i.no, name: i.op.name, machine: i.op.machine, min: i.min, frac: cycle ? i.min / cycle : 0 }));

  /* ── causes ── */
  const causes: InsightCause[] = [];
  const heavy = parts[0];
  if (heavy && heavy.frac >= 0.5) {
    const item = st.items.find((i) => i.no === heavy.no)!;
    const sharers = ev.coverage.find((c) => c.op.no === heavy.no)?.who.length ?? 1;
    causes.push({
      tone: 'red',
      title: `One heavy operation: op ${heavy.no}`,
      text:
        `Op ${heavy.no} (${heavy.name}) takes ${fmt(heavy.min, 3)} of the ${fmt(cycle, 3)} min here, ${pct(heavy.frac)} of the station. ` +
        (item.share >= 0.999
          ? sharers > 1
            ? `This station does all of its share alone.`
            : `Nobody else shares it (up to ${rules.maxOperatorsPerOperation} operators may share one operation).`
          : `This station does ${pct(item.share)} of it.`),
    });
  }
  const slowSkill = st.items.filter((i) => p.basis === 'skill' && i.eff < topEff - 1e-6 && i.std > 0);
  if (slowSkill.length) {
    const saved = slowSkill.reduce((a, i) => a + (i.min - i.std / topEff), 0);
    causes.push({
      tone: 'amber',
      title: 'Skill level below the top',
      text:
        slowSkill.map((i) => `op ${i.no} at level ${i.level} (${pct(i.eff)})`).join(', ') +
        `. At level 4 (${pct(topEff)}) this station would need ${fmt(saved, 3)} min less per piece.`,
    });
  }
  if (st.items.length >= rules.maxOpsPerOperator)
    causes.push({
      tone: 'amber',
      title: 'At the operations limit',
      text: `${nameOf(st.emp)} already has ${st.items.length} operations, the most allowed per operator (${rules.maxOpsPerOperator}), so the station can't swap one big job for several smaller ones.`,
    });
  if (avg > 0)
    causes.push({
      tone: 'slate',
      title: 'Compared with the line',
      text:
        `The average station needs ${fmt(avg, 3)} min per piece; this one needs ${fmt(cycle, 3)} (${pct(cycle / avg - 1)} more).` +
        (next && next.cycle < cycle * 0.995 ? ` The next slowest is ${stationLabel(next.pos)} ${nameOf(next.emp)} at ${fmt(next.cycle, 3)} min.` : ''),
    });
  // The optimiser levels loads, so several stations often share the top time exactly.
  const tied = isBottleneck ? others.filter((x) => x.cycle >= cycle * 0.995) : [];
  if (tied.length)
    causes.push({
      tone: 'red',
      title: `Tied with ${tied.length} other station${tied.length > 1 ? 's' : ''}`,
      text: `${tied
        .slice(0, 4)
        .map((x) => `${stationLabel(x.pos)} ${nameOf(x.emp)}`)
        .join(', ')}${tied.length > 4 ? ` and ${tied.length - 4} more` : ''} also ${tied.length > 1 ? "need" : "needs"} ${fmt(cycle, 3)} min per piece. Lightening only this station changes nothing: all of them must get faster before line output rises.`,
    });
  if (isBottleneck && avg >= cycle * 0.9)
    causes.push({
      tone: 'slate',
      title: 'The line is closely balanced',
      text: `The average station is loaded to ${pct(avg / cycle)} of this one, so there is little spare time elsewhere to take its work. Some station always has to be the slowest; more operators present or higher skill levels would raise output.`,
    });

  /* ── fixes: move all or part of one of its operations elsewhere ── */
  const fixes: InsightFix[] = [];
  const blockers: InsightBlocker[] = [];
  if (isBottleneck) {
    const fastest = (exclude: number[]) => Math.max(0, ...ev.staffed.filter((x) => !exclude.includes(x.pos)).map((x) => x.cycle));
    const best = new Map<string, InsightFix>();
    for (const item of st.items) {
      const amounts = [...new Set([1, 0.75, 0.5, 0.25].map((f) => Math.round(item.share * f * 10_000) / 10_000))].filter((a) => a * item.op.smv >= 0.02);
      for (const d of ev.staffed) {
        if (d.pos === pos || !d.emp) continue;
        const effD = effFor(s, d.emp, item.no, p.basis);
        if (effD <= 0) continue;
        const rest = fastest([pos, d.pos]);
        for (const a of amounts) {
          // Quick estimate first; only promising moves are checked against the rules and re-evaluated.
          const est = 60 / Math.max(rest, cycle - (item.min * a) / item.share, d.cycle + (item.op.smv * a) / effD);
          if (est <= ev.output + 0.05) continue;
          const r = moveOperation(s, p, pos, d.pos, item.no, a < item.share - 1e-6 ? a : undefined);
          if (!r.ok) continue;
          const out = evaluate(s, r.plan).output;
          if (out <= ev.output + 0.05) continue;
          const key = `${item.no}>${d.pos}`;
          if ((best.get(key)?.output ?? 0) < out)
            best.set(key, { no: item.no, name: item.op.name, to: d.pos, toName: nameOf(d.emp), amount: a, whole: a >= item.share - 1e-6, output: out, gain: out - ev.output });
        }
      }
    }
    fixes.push(...[...best.values()].sort((a, b) => b.output - a.output).slice(0, 4));

    if (!fixes.length) {
      for (const part of parts.slice(0, 2)) {
        const item = st.items.find((i) => i.no === part.no)!;
        const count: Record<MoveBlock | 'slower', number> = { skill: 0, ops: 0, split: 0, types: 0, machines: 0, other: 0, slower: 0 };
        for (const d of ev.staffed) {
          if (d.pos === pos) continue;
          // Smallest useful piece: a quarter of its share (or all of it when the share is small).
          const a = item.share > 0.3 ? Math.round(item.share * 0.25 * 10_000) / 10_000 : item.share;
          const r = moveOperation(s, p, pos, d.pos, item.no, a < item.share - 1e-6 ? a : undefined);
          if (!r.ok) count[r.code ?? 'other']++;
          else count.slower++;
        }
        const machine = s.machines[item.op.machine]?.name ?? item.op.machine;
        const lines = [
          count.skill && `${count.skill} station${count.skill > 1 ? 's have operators' : ' has an operator'} not qualified on ${item.op.machine}${machine !== item.op.machine ? ` (${machine})` : ''} at level ${rules.minSkillLevel}+`,
          count.ops && `${count.ops} already ${count.ops > 1 ? 'have' : 'has'} ${rules.maxOpsPerOperator} operations (the limit per operator)`,
          count.types && `${count.types} would go over ${rules.maxMachineTypesPerOperator} machine type${rules.maxMachineTypesPerOperator > 1 ? 's' : ''} per operator`,
          count.split && `it is already shared by the most operators allowed (${rules.maxOperatorsPerOperation})`,
          count.machines && `${count.machines} would need another ${item.op.machine} machine, and all of them are in use`,
          count.slower && `${count.slower} could take part of it but would then become slower than this station`,
        ].filter(Boolean) as string[];
        blockers.push({ no: item.no, name: item.op.name, lines });
      }
    }
  }

  return { isBottleneck, cycle, output: ev.output, next, avg, parts, causes, fixes, blockers };
}

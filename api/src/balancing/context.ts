/**
 * Everything balancing needs about one line, read once from the database:
 * the line and the style it runs, the in-line operations (the OBD top table), the line's operators with their skill
 * on each operation, the line's machine counts, the factory's current settings and the line's plans.
 *
 * Keys follow the balancing screens: operations by op no, operators by EPF, machines by code. The maps at the end
 * turn them back into database ids when a plan is saved.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { currentSettings } from '../settings/index.js';
import { headcountOf, lineSmvOf, pitchTime } from '../lib/obd.js';

/** Helper operations listed between sewing operations often have no machine: they sit at a helper table. */
export const HELPER_TABLE = 'HELPER';

export interface CtxMachine {
  code: string;
  name: string;
  iso?: string;
  manual: boolean;
}

export interface CtxOperation {
  id: number;
  no: string;
  name: string;
  section: string;
  machine: string;
  smv: number;
  grade: string;
  seq: number;
  workAid: string | null;
  reqEmployees: number | null;
  reqMachines: number | null;
}

export interface CtxOperator {
  id: string; // EPF
  dbId: number;
  name: string;
  callingName: string;
  grade: string;
  kind: 'ROSTER' | 'FLOATER' | 'TRAINEE';
  /** op no → skill level 0–4 (from the operator's level on the operation's machine type). */
  skills: Record<string, number>;
}

export interface RunSettings {
  hoursPerDay: number;
  breakMinutes: number;
  planEfficiency: number;
  effLevel1: number;
  effLevel2: number;
  effLevel3: number;
  effLevel4: number;
  effConfirmed: boolean;
  effConfirmedBy: string;
  minSkillLevel: number;
  maxOpsPerOperator: number;
  maxMachineTypesPerOperator: number;
  maxOperatorsPerOperation: number;
  minShareMinutes: number;
  rampUp: number[];
}

export type Rules = Pick<RunSettings, 'minSkillLevel' | 'maxOpsPerOperator' | 'maxMachineTypesPerOperator' | 'maxOperatorsPerOperation' | 'minShareMinutes'>;
export const RULE_KEYS = ['minSkillLevel', 'maxOpsPerOperator', 'maxMachineTypesPerOperator', 'maxOperatorsPerOperation', 'minShareMinutes'] as const;

export const planInclude = {
  stations: {
    orderBy: { pos: 'asc' },
    include: { operator: { select: { epf: true } }, tasks: { include: { operation: { select: { opNo: true } } } } },
  },
  events: { orderBy: { at: 'asc' }, include: { user: { select: { username: true } } } },
  settings: { select: { effConfirmedAt: true, version: true } },
} satisfies Prisma.BalancingPlanInclude;
export type PlanRow = Prisma.BalancingPlanGetPayload<{ include: typeof planInclude }>;

export interface LineCtx {
  line: { id: number; code: string; name: string; supervisor: string | null; factoryId: number; factory: string };
  style: { id: number; code: string; product: string; buyer: string; description: string | null; plannedOperators: number | null; plannedHelpers: number | null; sequenceConfirmed: boolean };
  settingsId: number;
  settingsVersion: number;
  settings: RunSettings;
  machines: Record<string, CtxMachine>;
  /** In-line operations in sewing sequence: what the line is balanced on. */
  operations: CtxOperation[];
  /** Off-line rows (iron, QC, finishing): listed on the OBD export only. */
  offline: CtxOperation[];
  /** Sewing / finishing operations still without a machine: the style cannot be balanced until they have one. */
  noMachine: string[];
  operators: CtxOperator[];
  machinesAvail: Record<string, number>;
  obd: { lineSmv: number; heads: number | null; pitch: number | null };
  plans: PlanRow[];
  opIdByNo: Map<string, number>;
  operatorIdByEpf: Map<string, number>;
}

export async function loadLine(lineId: number): Promise<LineCtx> {
  const line = await prisma.line.findFirst({
    where: { id: lineId, deletedAt: null },
    include: { factory: { select: { name: true } }, currentStyle: true },
  });
  if (!line) throw new HttpError(404, 'This line no longer exists', 'NOT_FOUND');
  const style = line.currentStyle && !line.currentStyle.deletedAt ? line.currentStyle : null;
  if (!style) throw new HttpError(409, `${line.name} has no current style. Set one on the Lines page first.`, 'NO_STYLE');

  const [ops, people, counts, settings, plans] = await Promise.all([
    prisma.operation.findMany({
      where: { styleId: style.id, deletedAt: null },
      orderBy: [{ seq: 'asc' }, { id: 'asc' }],
      include: { machineType: { select: { id: true, code: true, name: true, stitchClass: true, isManual: true } } },
    }),
    prisma.operator.findMany({
      where: { lineId, deletedAt: null, isActive: true },
      orderBy: [{ kind: 'asc' }, { epf: 'asc' }],
      include: { machineSkills: { select: { machineTypeId: true, level: true } } },
    }),
    prisma.lineMachine.findMany({ where: { lineId }, include: { machineType: { select: { code: true, isManual: true } } } }),
    currentSettings(prisma, line.factoryId),
    prisma.balancingPlan.findMany({ where: { lineId, styleId: style.id }, orderBy: { number: 'asc' }, include: planInclude }),
  ]);

  const machines: Record<string, CtxMachine> = {};
  const machineIdByCode = new Map<string, number>();
  const toOp = (o: (typeof ops)[number]): CtxOperation => {
    let machine = HELPER_TABLE;
    if (o.machineType) {
      machine = o.machineType.code;
      machineIdByCode.set(machine, o.machineType.id);
      machines[machine] = { code: machine, name: o.machineType.name, iso: o.machineType.stitchClass ?? undefined, manual: o.machineType.isManual };
    } else machines[HELPER_TABLE] = { code: HELPER_TABLE, name: 'Helper table', manual: true };
    return {
      id: o.id,
      no: o.opNo,
      name: o.name,
      section: o.section || o.category.charAt(0) + o.category.slice(1).toLowerCase(),
      machine,
      smv: Number(o.smv),
      grade: o.requiredGrade ?? '',
      seq: o.seq,
      workAid: o.workAid,
      reqEmployees: o.reqEmployees == null ? null : Number(o.reqEmployees),
      reqMachines: o.reqMachines,
    };
  };
  const inLine = ops.filter((o) => o.inLineSmv);
  const operations = inLine.map(toOp);
  const offline = ops.filter((o) => !o.inLineSmv).map(toOp);
  const noMachine = inLine.filter((o) => !o.machineTypeId && o.category !== 'HELPER' && o.category !== 'QC').map((o) => o.opNo);

  const v = settings.values as Record<string, number | number[]>;
  const runSettings: RunSettings = {
    hoursPerDay: Number(v.hoursPerDay),
    breakMinutes: Number(v.breakMinutes),
    planEfficiency: Number(v.planEfficiency),
    effLevel1: Number(v.effLevel1),
    effLevel2: Number(v.effLevel2),
    effLevel3: Number(v.effLevel3),
    effLevel4: Number(v.effLevel4),
    effConfirmed: !!settings.efficiencyConfirmed,
    effConfirmedBy: settings.efficiencyConfirmed?.by ?? '',
    minSkillLevel: Number(v.minSkillLevel),
    maxOpsPerOperator: Number(v.maxOpsPerOperator),
    maxMachineTypesPerOperator: Number(v.maxMachineTypesPerOperator),
    maxOperatorsPerOperation: Number(v.maxOperatorsPerOperation),
    minShareMinutes: Number(v.minShareMinutes),
    rampUp: v.rampUp as number[],
  };

  const operators: CtxOperator[] = people.map((p) => {
    const levelOn = new Map(p.machineSkills.map((s) => [s.machineTypeId, s.level]));
    const skills: Record<string, number> = {};
    for (const o of operations) {
      const mid = machineIdByCode.get(o.machine);
      const lv = mid != null ? levelOn.get(mid) : undefined;
      // Helper work needs no machine skill: anyone on the line can do it unless the skill matrix says otherwise.
      skills[o.no] = lv ?? (machines[o.machine]?.manual ? 4 : 0);
    }
    return { id: p.epf, dbId: p.id, name: p.callingName || p.name, callingName: p.callingName, grade: p.grade, kind: p.kind, skills };
  });

  const machinesAvail: Record<string, number> = {};
  for (const c of counts) if (!c.machineType.isManual) machinesAvail[c.machineType.code] = c.count;
  for (const m of Object.values(machines)) if (!m.manual) machinesAvail[m.code] ??= 0;

  const lineSmv = lineSmvOf(operations.map((o) => ({ smv: o.smv, inLineSmv: true })));
  const heads = headcountOf(style.plannedOperators, style.plannedHelpers);

  return {
    line: { id: line.id, code: line.code, name: line.name, supervisor: line.supervisor, factoryId: line.factoryId, factory: line.factory.name },
    style: {
      id: style.id,
      code: style.code,
      product: style.product ?? '',
      buyer: style.buyer ?? '',
      description: style.description,
      plannedOperators: style.plannedOperators,
      plannedHelpers: style.plannedHelpers,
      sequenceConfirmed: !!style.sequenceConfirmedAt,
    },
    settingsId: settings.id,
    settingsVersion: settings.version,
    settings: runSettings,
    machines,
    operations,
    offline,
    noMachine,
    operators,
    machinesAvail,
    obd: { lineSmv, heads, pitch: pitchTime(lineSmv, heads) },
    plans,
    opIdByNo: new Map(operations.map((o) => [o.no, o.id])),
    operatorIdByEpf: new Map(operators.map((o) => [o.id, o.dbId])),
  };
}

/* ───────────── plans as the screens see them ───────────── */

export interface StationDto {
  pos: number;
  emp: string | null;
  ops: { no: string; share: number }[];
}

const stamp = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');

const EVENT_TEXT: Record<string, string> = {
  CREATED: 'Created',
  EDITED: 'Edited',
  SUBMITTED: 'Submitted for approval',
  APPROVED: 'Approved',
  DRAFT: 'Sent back to draft',
  ACTIVE: 'Activated',
  ARCHIVED: 'Archived',
};

export function planDto(p: PlanRow) {
  return {
    id: String(p.id),
    number: p.number,
    name: p.name,
    short: `Proposal ${p.number}`,
    source: p.source.toLowerCase() as 'optimiser' | 'manual' | 'workbook',
    status: p.status,
    objective: p.objective,
    basis: p.basis as 'skill' | 'standard',
    targetDay: p.targetDay,
    rules: p.rules,
    settingsVersion: p.settings.version,
    effConfirmed: !!p.settings.effConfirmedAt,
    createdAt: stamp(p.createdAt),
    stations: p.stations.map<StationDto>((s) => ({
      pos: s.pos,
      emp: s.operator?.epf ?? null,
      ops: s.tasks.map((t) => ({ no: t.operation.opNo, share: Number(t.share) })),
    })),
    solve: p.solve,
    metrics: p.metrics,
    history: p.events
      .filter((e) => e.action !== 'CREATED' && e.action !== 'EDITED')
      .map((e) => ({ at: stamp(e.at), who: e.user?.username ?? '—', what: EVENT_TEXT[e.action] ?? e.action, comment: e.comment || undefined })),
    comment: p.comment,
  };
}
export type PlanDto = ReturnType<typeof planDto>;

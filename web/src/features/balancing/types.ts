/**
 * Line balancing domain types.
 *
 * What GET /api/balancing/context sends (see api/src/balancing/context.ts) plus the per-run setup kept in the
 * browser. Setting names follow the FactorySettings Prisma model.
 */

export type MachineCode = string;
export type OpNo = string;
/** EPF number. */
export type OperatorId = string;

export interface Machine {
  code: MachineCode;
  name: string;
  iso?: string;
  /** Helper / press / check tables: not limited by machine counts. */
  manual: boolean;
}

/** The bulletin section (free text from the OB GSD, e.g. Neck, Body, Assembly, Hemming). */
export type Section = string;

export interface Operation {
  no: OpNo;
  name: string;
  section: Section;
  machine: MachineCode;
  /** Standard minute value, from the bulletin. */
  smv: number;
  /** Required grade from the OBD. */
  grade: string;
  /** Sewing sequence. */
  seq: number;
  workAid?: string | null;
  /** The OBD's REQ EMP / REQ MC's for this operation, if set. */
  reqEmployees?: number | null;
  reqMachines?: number | null;
}

/** 0 = not trained, 1–4 = skill level. */
export type SkillLevel = 0 | 1 | 2 | 3 | 4;

export type OperatorKind = 'ROSTER' | 'FLOATER' | 'TRAINEE';

export interface Operator {
  id: OperatorId;
  name: string;
  grade: string;
  kind: OperatorKind;
  skills: Record<OpNo, SkillLevel>;
}

export interface LineContext {
  id: string;
  code?: string;
  factoryId?: number;
  name: string;
  styleCode: string;
  item: string;
  buyer: string;
  factory: string;
}

/** Same names and units as FactorySettings (percentages are whole numbers). */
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

export type Objective = 'MAX_OUTPUT' | 'MIN_MANPOWER' | 'MIN_MOVEMENTS' | 'BALANCE';
export type Basis = 'skill' | 'standard';

export type Search = 'quick' | 'standard' | 'thorough';

/** Same seconds as the API (SEARCH_SECONDS). */
export const SEARCH_OPTIONS: Record<Search, { label: string; seconds: number; help: string }> = {
  quick: { label: 'Quick', seconds: 20, help: 'A first look' },
  standard: { label: 'Standard', seconds: 60, help: 'Good for most styles' },
  thorough: { label: 'Thorough', seconds: 180, help: 'Best plan for big styles' },
};

export interface RunSetup {
  targetDay: number;
  objective: Objective;
  basis: Basis;
  /** How long the optimiser may search. */
  search: Search;
}

export interface StationOp {
  no: OpNo;
  /** Share of the operation this station does, 0–1. */
  share: number;
}

export interface Station {
  /** 1-based. Odd = left side, even = right side, like the workbook layout. */
  pos: number;
  emp: OperatorId | null;
  ops: StationOp[];
}

export type PlanStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'ACTIVE' | 'ARCHIVED';
export type PlanSource = 'workbook' | 'optimiser' | 'manual';

export interface SolveInfo {
  /** OPTIMAL = proven best under the rules; FEASIBLE = best found within the time limit. */
  status: 'OPTIMAL' | 'FEASIBLE' | 'TARGET_NOT_MET';
  note: string;
  ms: number;
  binding: string;
  atLimit: MachineCode[];
  output?: number;
  engine?: string;
}

export interface HistoryEntry {
  at: string;
  who: string;
  what: string;
  comment?: string;
}

export interface Plan {
  id: string;
  name: string;
  short: string;
  source: PlanSource;
  status: PlanStatus;
  objective: Objective | null;
  basis: Basis;
  createdAt: string;
  stations: Station[];
  solve?: SolveInfo | null;
  history: HistoryEntry[];
  comment: string;
  number?: number;
  targetDay?: number;
  /** Factory settings version the run used, and whether its skill efficiencies were confirmed then. */
  settingsVersion?: number;
  effConfirmed?: boolean;
}

export interface Activity {
  at: string;
  who: string;
  what: string;
}

/** Everything the balancing screens read. */
export interface BalancingState {
  line: LineContext;
  machines: Record<MachineCode, Machine>;
  operations: Operation[];
  operators: Operator[];
  /** "EPF|opNo" → the unreadable value found in the skill matrix (e.g. "44"). */
  invalid: Record<string, string>;
  machinesAvail: Record<MachineCode, number>;
  present: Record<OperatorId, boolean>;
  settings: RunSettings;
  setup: RunSetup;
  plans: Plan[];
  /** Bulletin source chosen when the OB GSD and OBD sheets disagree; null = not decided yet. */
  obSource: string | null;
  activity: Activity[];
  /** From the API only. */
  offline?: Operation[];
  /** In-line sewing operations without a machine: the style cannot be balanced yet. */
  noMachine?: string[];
  style?: { id: number; code: string; plannedOperators: number | null; plannedHelpers: number | null; sequenceConfirmed: boolean };
  obd?: { lineSmv: number; heads: number | null; pitch: number | null };
  solver?: { ok: boolean; engine?: string };
}

/**
 * Balancing state for one line: the API context (GET /balancing/context) plus the per-run setup kept in the browser
 * (target, goal, basis, who is present, rule overrides). Actions call the API; the screens read `state` as before.
 *
 * Layout edits are shown at once (optimistic) and saved with PUT /plans/:id/stations. Undo / redo replays the
 * previous stations through the same call.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, errorMessage } from '@/lib/api';
import { useToast } from '@/components/toast';
import { balancingApi, balancingKeys, type BalancingContext } from './balancing-api';
import type { BalancingState, Plan, RunSettings, RunSetup, Station } from './types';

const UNDO_LIMIT = 50;

export interface EditResult {
  id: string;
  /** True when the edit made a new draft because the plan was not editable. */
  forked: boolean;
}

export type RunResult = { ok: true; plan: Plan; P: number } | { ok: false; note: string };

interface Store {
  state: BalancingState;
  lineId: number;
  canUndo: boolean;
  canRedo: boolean;
  setSetup: (patch: Partial<RunSetup>) => void;
  setRules: (patch: Partial<RunSettings>) => void;
  togglePresent: (id: string) => void;
  /** POST /balancing/runs → CP-SAT → a new DRAFT. */
  run: () => Promise<RunResult>;
  deletePlan: (id: string) => Promise<void>;
  /** Drafts are deleted; submitted or approved proposals are archived. The active plan is never touched. Returns how many went. */
  discardPlans: (ids: string[]) => Promise<number>;
  /** Never edits an active, submitted or approved plan in place: the first edit makes a draft copy. */
  editPlan: (id: string, change: (p: Plan) => Plan) => Promise<EditResult | null>;
  transition: (id: string, to: 'SUBMITTED' | 'APPROVED' | 'DRAFT' | 'ACTIVE' | 'ARCHIVED', comment: string) => Promise<boolean>;
  confirmEfficiencies: () => Promise<void>;
  undo: () => void;
  redo: () => void;
  refresh: () => void;
}

const Ctx = createContext<Store | null>(null);

interface UndoEntry {
  planId: string;
  before: Station[];
  after: Station[];
}

/** Per line, so switching lines keeps each line's setup. */
const setupKey = (lineId: number) => `lineiq-balancing-setup-${lineId}`;

interface LocalSetup {
  setup: RunSetup;
  present: Record<string, boolean>;
  rules: Partial<RunSettings>;
}

function initialSetup(lineId: number, ctx: BalancingContext): LocalSetup {
  const present = Object.fromEntries(ctx.operators.map((o) => [o.id, true]));
  // A sensible first target: the planned headcount at plan efficiency, else everyone present.
  const heads = ctx.obd?.heads ?? ctx.operators.length;
  const smv = ctx.operations.reduce((t, o) => t + o.smv, 0);
  const minutes = ctx.settings.hoursPerDay * 60 - (ctx.settings.breakMinutes || 0);
  const targetDay = smv ? Math.max(1, Math.round(((heads * minutes) / smv) * (ctx.settings.planEfficiency / 100))) : 1000;
  const fresh: LocalSetup = { setup: { targetDay, objective: 'MAX_OUTPUT', basis: 'skill', search: 'standard' }, present, rules: {} };
  try {
    const raw = localStorage.getItem(setupKey(lineId));
    if (raw) {
      const saved = JSON.parse(raw) as LocalSetup;
      // New operators default to present; people no longer on the line drop out.
      return { setup: { ...fresh.setup, ...saved.setup }, rules: saved.rules ?? {}, present: { ...present, ...pick(saved.present, present) } };
    }
  } catch {
    // Storage blocked or corrupt: start fresh.
  }
  return fresh;
}

const pick = (saved: Record<string, boolean> = {}, known: Record<string, boolean>) => Object.fromEntries(Object.entries(saved).filter(([k]) => k in known));

export function BalancingProvider({ lineId, context, children }: { lineId: number; context: BalancingContext; children: ReactNode }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [local, setLocal] = useState<LocalSetup>(() => initialSetup(lineId, context));
  useEffect(() => {
    try {
      localStorage.setItem(setupKey(lineId), JSON.stringify(local));
    } catch {
      // Storage blocked: keep working in memory.
    }
  }, [lineId, local]);

  const state = useMemo<BalancingState>(
    () => ({
      ...context,
      settings: { ...context.settings, ...local.rules, effConfirmed: context.settings.effConfirmed, effConfirmedBy: context.settings.effConfirmedBy },
      setup: local.setup,
      present: local.present,
      obSource: 'OBD',
    }),
    [context, local],
  );
  const ref = useRef(state);
  ref.current = state;

  const key = balancingKeys.context(lineId);
  const patchPlans = useCallback(
    (fn: (plans: Plan[]) => Plan[]) => qc.setQueryData<BalancingContext>(key, (old) => (old ? { ...old, plans: fn(old.plans) } : old)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, lineId],
  );
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: balancingKeys.all }), [qc]);
  const fail = useCallback((e: unknown) => toast(errorMessage(e), { tone: 'error' }), [toast]);

  // Undo history lives in refs so callbacks kept by toasts always see the current stacks; `stacks` re-renders.
  const past = useRef<UndoEntry[]>([]);
  const future = useRef<UndoEntry[]>([]);
  const [stacks, setStacks] = useState({ undo: 0, redo: 0 });
  const syncStacks = useCallback(() => setStacks({ undo: past.current.length, redo: future.current.length }), []);

  /** Shows the stations at once, saves them, then takes the server's copy (or the new draft it made). */
  const save = useCallback(
    async (plan: Plan, stations: Station[]): Promise<EditResult | null> => {
      if (plan.status === 'DRAFT') patchPlans((ps) => ps.map((p) => (p.id === plan.id ? { ...p, stations } : p)));
      try {
        const { data, forked } = await balancingApi.saveStations(plan.id, stations);
        patchPlans((ps) => (forked ? [...ps, data] : ps.map((p) => (p.id === data.id ? data : p))));
        return { id: data.id, forked };
      } catch (e) {
        if (plan.status === 'DRAFT') patchPlans((ps) => ps.map((p) => (p.id === plan.id ? plan : p)));
        fail(e);
        return null;
      }
    },
    [patchPlans, fail],
  );

  const replay = useCallback(
    async (from: React.MutableRefObject<UndoEntry[]>, to: React.MutableRefObject<UndoEntry[]>, which: 'before' | 'after') => {
      const entry = from.current.pop();
      syncStacks();
      if (!entry) return;
      const plan = ref.current.plans.find((p) => p.id === entry.planId);
      if (!plan || plan.status !== 'DRAFT') {
        toast('That change can no longer be undone: the plan is not a draft any more.', { tone: 'info' });
        return;
      }
      const res = await save(plan, entry[which]);
      if (res) {
        to.current.push(entry);
        syncStacks();
      }
    },
    [save, syncStacks, toast],
  );

  const store = useMemo<Store>(
    () => ({
      state,
      lineId,
      canUndo: stacks.undo > 0,
      canRedo: stacks.redo > 0,

      setSetup: (patch) => setLocal((l) => ({ ...l, setup: { ...l.setup, ...patch } })),
      setRules: (patch) => setLocal((l) => ({ ...l, rules: { ...l.rules, ...patch } })),
      togglePresent: (id) => setLocal((l) => ({ ...l, present: { ...l.present, [id]: !l.present[id] } })),

      run: async () => {
        const s = ref.current;
        try {
          const plan = await balancingApi.run({
            lineId,
            targetDay: s.setup.targetDay,
            objective: s.setup.objective,
            basis: s.setup.basis,
            search: s.setup.search,
            present: s.operators.filter((o) => s.present[o.id]).map((o) => o.id),
            rules: {
              minSkillLevel: s.settings.minSkillLevel,
              maxOpsPerOperator: s.settings.maxOpsPerOperator,
              maxMachineTypesPerOperator: s.settings.maxMachineTypesPerOperator,
              maxOperatorsPerOperation: s.settings.maxOperatorsPerOperation,
              minShareMinutes: s.settings.minShareMinutes,
            },
          });
          patchPlans((ps) => [...ps, plan]);
          refresh();
          return { ok: true, plan, P: plan.solve?.output ?? 0 };
        } catch (e) {
          if (e instanceof ApiError && (e.code === 'INFEASIBLE' || e.status === 409 || e.status === 503 || e.status === 400)) return { ok: false, note: e.message };
          return { ok: false, note: errorMessage(e) };
        }
      },

      deletePlan: async (id) => {
        try {
          await balancingApi.remove(id);
          patchPlans((ps) => ps.filter((p) => p.id !== id));
          past.current = past.current.filter((u) => u.planId !== id);
          future.current = future.current.filter((u) => u.planId !== id);
          syncStacks();
          refresh();
        } catch (e) {
          fail(e);
        }
      },

      discardPlans: async (ids) => {
        const plans = ref.current.plans.filter((p) => ids.includes(p.id) && p.status !== 'ACTIVE' && p.status !== 'ARCHIVED');
        const gone = new Set<string>();
        const archived = new Map<string, Plan>();
        let error: unknown = null;
        for (const p of plans) {
          try {
            if (p.status === 'DRAFT') {
              await balancingApi.remove(p.id);
              gone.add(p.id);
            } else {
              archived.set(p.id, await balancingApi.transition(p.id, 'ARCHIVED', 'Discarded'));
            }
          } catch (e) {
            error ??= e;
          }
        }
        if (gone.size || archived.size) {
          patchPlans((ps) => ps.filter((p) => !gone.has(p.id)).map((p) => archived.get(p.id) ?? p));
          past.current = past.current.filter((u) => !gone.has(u.planId) && !archived.has(u.planId));
          future.current = future.current.filter((u) => !gone.has(u.planId) && !archived.has(u.planId));
          syncStacks();
          refresh();
        }
        if (error) fail(error);
        return gone.size + archived.size;
      },

      editPlan: async (id, change) => {
        const plan = ref.current.plans.find((x) => x.id === id);
        if (!plan) return null;
        const next = change(structuredClone(plan)).stations;
        const res = await save(plan, next);
        if (res) {
          past.current = [...past.current.slice(-(UNDO_LIMIT - 1)), { planId: res.id, before: plan.stations, after: next }];
          future.current = [];
          syncStacks();
        }
        return res;
      },

      transition: async (id, to, comment) => {
        try {
          const data = await balancingApi.transition(id, to, comment);
          patchPlans((ps) => ps.map((p) => (p.id === data.id ? data : to === 'ACTIVE' && p.status === 'ACTIVE' ? { ...p, status: 'ARCHIVED' } : p)));
          refresh();
          return true;
        } catch (e) {
          fail(e);
          return false;
        }
      },

      confirmEfficiencies: async () => {
        const factoryId = ref.current.line.factoryId;
        if (!factoryId) return;
        try {
          await balancingApi.confirmEfficiencies(factoryId);
          toast('Confirmed — new runs are production plans');
          refresh();
        } catch (e) {
          fail(e);
        }
      },

      undo: () => void replay(past, future, 'before'),
      redo: () => void replay(future, past, 'after'),
      refresh,
    }),
    [state, lineId, stacks, patchPlans, refresh, fail, save, replay, syncStacks, toast],
  );

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useBalancing() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useBalancing must be used inside <BalancingProvider>');
  return ctx;
}

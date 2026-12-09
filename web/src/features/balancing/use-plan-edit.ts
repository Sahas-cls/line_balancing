import { useCallback } from 'react';
import { useToast } from '@/components/toast';
import { useBalancing } from './store';
import { applySwap, evaluate, moveOperation, operatorById } from './engine';
import { fmt, pct } from './format';
import type { OperatorId, Plan } from './types';

/**
 * Station edits for the layout and the station drawer. Puts an operator on a station (swapping if they already hold
 * one) or frees a station, then reports the new line output with Undo. An active, submitted or approved plan is never
 * changed in place: the first edit makes a draft copy and selects it.
 */
export function usePlanEdit(plan: Plan, select: (id: string) => void) {
  const store = useBalancing();
  const toast = useToast();

  return useCallback(
    async (pos: number, emp: OperatorId | null) => {
      const { state } = store;
      const before = evaluate(state, plan).output;
      const next = applySwap(plan, pos, emp);
      const after = evaluate(state, next).output;
      const wasOn = emp ? plan.stations.find((x) => x.emp === emp)?.pos : undefined;
      const res = await store.editPlan(plan.id, () => next);
      if (!res) return;
      if (res.forked) {
        select(res.id);
        toast('Created an editable copy — the original is unchanged', { tone: 'info' });
      }
      const change = `${fmt(after, 1)} pcs/h (${after >= before ? '+' : ''}${fmt(after - before, 1)})`;
      const who = operatorById(state, emp)?.name;
      const msg = !emp ? `Station ${pos} is now unstaffed` : wasOn ? `Swapped ${who} to station ${pos} · ${change}` : `Placed ${who} at station ${pos} · ${change}`;
      toast(msg, { onUndo: store.undo, tone: emp ? 'success' : 'info' });
    },
    [store, plan, select, toast],
  );
}

/**
 * Moves an operation from one station to another (drag in the layout). A move the rules do not allow is refused with
 * the reason and nothing changes; an allowed one is saved like any layout edit, with the new output and Undo.
 * Returns false when the move was refused.
 */
export function useOperationMove(plan: Plan, select: (id: string) => void) {
  const store = useBalancing();
  const toast = useToast();

  return useCallback(
    async (from: number, to: number, no: string, amount?: number): Promise<boolean> => {
      const { state } = store;
      const res = moveOperation(state, plan, from, to, no, amount);
      if (!res.ok) {
        if (res.reason) toast(`Op ${no} can't go to station ${to}: ${res.reason}`, { tone: 'error' });
        return !res.reason;
      }
      const before = evaluate(state, plan).output;
      const after = evaluate(state, res.plan).output;
      const saved = await store.editPlan(plan.id, () => res.plan);
      if (!saved) return false;
      if (saved.forked) {
        select(saved.id);
        toast('Created an editable copy — the original is unchanged', { tone: 'info' });
      }
      toast(`Moved ${amount != null ? pct(amount) + ' of ' : ''}op ${no} from station ${from} to ${to} · ${fmt(after, 1)} pcs/h (${after >= before ? '+' : ''}${fmt(after - before, 1)})`, {
        onUndo: store.undo,
      });
      return true;
    },
    [store, plan, select, toast],
  );
}

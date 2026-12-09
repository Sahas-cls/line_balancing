/**
 * OBD (operation breakdown) figures, as the IE workbook's OBD sheet works them out:
 *
 *   100% TGT  = 60 / SMV                                   pieces per hour at 100%
 *   pitch     = line SMV / (planned operators + helpers)   the sheet calls it "TAKT TIME" (OBD!I28)
 *   MAN LVL   = SMV / pitch                                people the operation needs (in-line rows only)
 *   REQ EMP   = people planned on it      stored; suggested by suggestReqEmployees(), the IE may change it
 *   REQ MC's  = machines planned for it   stored; suggested as REQ EMP rounded up
 *   BLS LVL   = REQ EMP / MAN LVL                          1 = balanced, < 1 short of people, > 1 over-staffed
 *
 * Line SMV is the sum of the in-line operations (sewing, and helpers listed between them). Only REQ EMP and REQ MC's
 * are stored: the rest depend on every SMV of the style and on its headcount, so they are worked out when read.
 */

export interface ObdOp {
  smv: number;
  inLineSmv: boolean;
  reqEmployees: number | null;
}

export interface ObdFigures {
  target100: number | null;
  manLevel: number | null;
  balanceLevel: number | null;
}

export const headcountOf = (operators: number | null | undefined, helpers: number | null | undefined) =>
  operators == null && helpers == null ? null : (operators ?? 0) + (helpers ?? 0);

export const lineSmvOf = (ops: Pick<ObdOp, 'smv' | 'inLineSmv'>[]) => round(ops.reduce((t, o) => t + (o.inLineSmv ? o.smv : 0), 0), 4);

/** Minutes of work per person on the line; null without a headcount or SMV. */
export const pitchTime = (lineSmv: number, heads: number | null) => (heads && heads > 0 && lineSmv > 0 ? lineSmv / heads : null);

export function figures(op: ObdOp, pitch: number | null): ObdFigures {
  const manLevel = op.inLineSmv && pitch ? op.smv / pitch : null;
  return {
    target100: op.smv > 0 ? 60 / op.smv : null,
    manLevel,
    balanceLevel: manLevel && op.reqEmployees != null ? op.reqEmployees / manLevel : null,
  };
}

/**
 * REQ EMP for each in-line operation: MAN LVL rounded to half a person, at least half a person each, with the
 * rounding chosen (largest remainders) so the total equals the headcount. On the workbook's style 10356563 with
 * 15 + 1 people this gives 1 1 1.5 2 1 1 1.5 1 2 2 2 = 16.
 */
export function suggestReqEmployees(manLevels: number[], heads: number): number[] {
  const halves = manLevels.map((m) => Math.max(1, Math.floor(m * 2 + 1e-9)));
  const rest = manLevels.map((m, i) => m * 2 - halves[i]!);
  let left = Math.round(heads * 2) - halves.reduce((t, h) => t + h, 0);
  const order = manLevels.map((_, i) => i);
  if (left > 0) {
    order.sort((a, b) => rest[b]! - rest[a]!);
    for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) halves[order[k]!]!++;
  } else if (left < 0) {
    // Raising tiny operations to half a person overshot the headcount: take back from the least deserving.
    order.sort((a, b) => rest[a]! - rest[b]!);
    for (let guard = 0; left < 0 && guard < order.length * 4; guard++) {
      const i = order[guard % order.length]!;
      if (halves[i]! > 1) {
        halves[i]!--;
        left++;
      }
    }
  }
  return halves.map((h) => h / 2);
}

/** REQ MC's: one machine per started person (op 2 of the workbook, 1.5 people on 1 machine, is the IE's call). */
export const suggestReqMachines = (reqEmployees: number | null) => (reqEmployees == null ? null : Math.max(1, Math.ceil(reqEmployees - 1e-9)));

export const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

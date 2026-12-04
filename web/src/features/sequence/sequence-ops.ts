/**
 * Pure re-ordering of an operation id list. A selection of several rows moves as one block and keeps its own
 * order, wherever its rows were. Every function returns a new array (the same one when nothing changes).
 */

const blockOf = (order: number[], selected: ReadonlySet<number>) => order.filter((id) => selected.has(id));
const restOf = (order: number[], selected: ReadonlySet<number>) => order.filter((id) => !selected.has(id));

const same = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const keep = (order: number[], next: number[]) => (same(order, next) ? order : next);

/** Puts the block so its first row is at `position` (1-based). */
export function moveTo(order: number[], selected: ReadonlySet<number>, position: number): number[] {
  const block = blockOf(order, selected);
  if (!block.length) return order;
  const rest = restOf(order, selected);
  const at = Math.min(Math.max(Math.round(position) - 1, 0), rest.length);
  return keep(order, [...rest.slice(0, at), ...block, ...rest.slice(at)]);
}

/** Puts the block right after `targetId` (which must not be selected). */
export function moveAfter(order: number[], selected: ReadonlySet<number>, targetId: number): number[] {
  if (selected.has(targetId)) return order;
  const block = blockOf(order, selected);
  if (!block.length) return order;
  const rest = restOf(order, selected);
  const at = rest.indexOf(targetId);
  if (at < 0) return order;
  return keep(order, [...rest.slice(0, at + 1), ...block, ...rest.slice(at + 1)]);
}

/** Puts the block right before `targetId` (which must not be selected). */
export function moveBefore(order: number[], selected: ReadonlySet<number>, targetId: number): number[] {
  if (selected.has(targetId)) return order;
  const block = blockOf(order, selected);
  if (!block.length) return order;
  const rest = restOf(order, selected);
  const at = rest.indexOf(targetId);
  if (at < 0) return order;
  return keep(order, [...rest.slice(0, at), ...block, ...rest.slice(at)]);
}

/** Moves every selected row one place up (-1) or down (+1); rows already at the edge stay. */
export function moveBy(order: number[], selected: ReadonlySet<number>, delta: -1 | 1): number[] {
  const next = [...order];
  if (delta < 0) {
    for (let i = 1; i < next.length; i++) {
      if (selected.has(next[i]!) && !selected.has(next[i - 1]!)) [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
    }
  } else {
    for (let i = next.length - 2; i >= 0; i--) {
      if (selected.has(next[i]!) && !selected.has(next[i + 1]!)) [next[i + 1], next[i]] = [next[i]!, next[i + 1]!];
    }
  }
  return keep(order, next);
}

export const toTop = (order: number[], selected: ReadonlySet<number>) => moveTo(order, selected, 1);
export const toBottom = (order: number[], selected: ReadonlySet<number>) => moveTo(order, selected, order.length);

/**
 * Drop of a dragged block onto `overId`: dragging down puts it after the row, dragging up before it.
 * `activeId` is the row under the pointer when the drag started.
 */
export function dropOn(order: number[], selected: ReadonlySet<number>, activeId: number, overId: number): number[] {
  if (activeId === overId || selected.has(overId)) return order;
  const down = order.indexOf(activeId) < order.indexOf(overId);
  return down ? moveAfter(order, selected, overId) : moveBefore(order, selected, overId);
}

/** Ids whose position differs between two orders. */
export function movedIds(original: number[], order: number[]): Set<number> {
  const pos = new Map(original.map((id, i) => [id, i]));
  return new Set(order.filter((id, i) => pos.get(id) !== i));
}

/**
 * Operation sequence editor. The OB GSD does not hold the real sewing order, so an IE user arranges it here by hand.
 * Built for long bulletins (300+ operations): type a position, select a block and move it, drag with auto-scroll,
 * find by op number or name. Nothing is saved until Save; Save & confirm marks the sequence as checked.
 */
import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Redo2,
  RotateCcw,
  Search,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import { Badge, EmptyState, PageHeader, Spinner, type Tone } from '@/components/ui';
import { useToast } from '@/components/toast';
import { ApiError, errorMessage } from '@/lib/api';
import { fmt, plural } from '@/lib/format';
import { useOptions } from '@/features/master/master-api';
import { dropOn, moveAfter, moveBy, movedIds, moveTo, toBottom, toTop } from './sequence-ops';
import { sequencePath, useSaveSequence, useSequence, type SeqOperation, type SequenceData } from './sequence-api';
import { useCan } from '@/features/auth/auth-api';

const CATEGORY: Record<SeqOperation['category'], [string, Tone]> = {
  SEWING: ['Sewing', 'brand'],
  HELPER: ['Helper', 'violet'],
  QC: ['QC', 'slate'],
  FINISHING: ['Finishing', 'slate'],
};

const GRID = 'grid grid-cols-[28px_20px_64px_44px_72px_minmax(180px,1fr)_120px_84px_76px_64px_110px] items-center gap-x-2';

export function SequencePage() {
  const { styleId: raw } = useParams();
  const styleId = raw ? Number(raw) || null : null;
  const navigate = useNavigate();
  const styles = useOptions('styles');
  const q = useSequence(styleId);

  useEffect(() => {
    document.title = 'Operation sequence · LineIQ';
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Data"
        title="Operation sequence"
        description="Arrange the sewing order of a style's operations by hand. The bulletin's row order is only a starting point; balancing uses this sequence."
        actions={
          <select
            className="input w-64"
            aria-label="Style"
            value={styleId ?? ''}
            onChange={(e) => {
              if (dirtyRef.current && !window.confirm('You have unsaved changes to this sequence. Leave without saving?')) return;
              navigate(sequencePath(e.target.value || null));
            }}
          >
            <option value="">Pick a style</option>
            {styles.data?.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
          </select>
        }
      />
      {!styleId ? (
        <div className="card">
          <EmptyState title="Pick a style" body="Choose the style whose operation sequence you want to arrange." />
        </div>
      ) : q.isPending ? (
        <div className="card grid place-items-center p-12"><Spinner /></div>
      ) : q.error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{errorMessage(q.error)}</p>
      ) : !q.data.operations.length ? (
        <div className="card">
          <EmptyState title="No operations" body={`Style ${q.data.style.code} has no operations yet. Import its bulletin or add operations first.`} />
        </div>
      ) : (
        <Editor key={`${q.data.style.id}:${q.data.version}`} data={q.data} onReload={() => q.refetch()} />
      )}
    </>
  );
}

interface History {
  order: number[];
  past: number[][];
  future: number[][];
}
type HistoryAction = { type: 'set'; order: number[] } | { type: 'undo' } | { type: 'redo' };

function historyReducer(h: History, a: HistoryAction): History {
  if (a.type === 'set') return a.order === h.order ? h : { order: a.order, past: [...h.past.slice(-99), h.order], future: [] };
  if (a.type === 'undo') return h.past.length ? { order: h.past[h.past.length - 1]!, past: h.past.slice(0, -1), future: [h.order, ...h.future] } : h;
  return h.future.length ? { order: h.future[0]!, past: [...h.past, h.order], future: h.future.slice(1) } : h;
}

/** Lets the style picker (outside the editor) know about unsaved changes. */
const dirtyRef = { current: false };

/* ---------------- editor ---------------- */

function Editor({ data, onReload }: { data: SequenceData; onReload: () => void }) {
  const toast = useToast();
  const save = useSaveSequence(data.style.id);
  const mayEdit = useCan()('sequence', 'edit');
  const original = useMemo(() => data.operations.map((o) => o.id), [data]);
  const byId = useMemo(() => new Map(data.operations.map((o) => [o.id, o])), [data]);
  const originalPos = useMemo(() => new Map(original.map((id, i) => [id, i + 1])), [original]);

  /* order + undo/redo */
  const [hist, dispatch] = useReducer(historyReducer, original, (o) => ({ order: o, past: [], future: [] }));
  const { order, past, future } = hist;
  // Without edit access the list is view-only: every way of moving rows ends here.
  const apply = useCallback((next: number[]) => mayEdit && dispatch({ type: 'set', order: next }), [mayEdit]);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const positionOf = useMemo(() => new Map(order.map((id, i) => [id, i + 1])), [order]);

  const moved = useMemo(() => movedIds(original, order), [original, order]);
  const dirty = moved.size > 0;
  const unplacedCount = data.operations.filter((o) => o.unplaced).length;
  dirtyRef.current = dirty;
  useEffect(() => () => void (dirtyRef.current = false), []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /* selection */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const toggle = useCallback((id: number, shift: boolean, add: boolean) => {
    setSelected((cur) => {
      if (shift && anchor.current != null) {
        const o = orderRef.current;
        const [a, b] = [o.indexOf(anchor.current), o.indexOf(id)].sort((x, y) => x - y);
        const next = new Set(add ? cur : []);
        for (let i = a!; i <= b!; i++) next.add(o[i]!);
        return next;
      }
      anchor.current = id;
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clearSelection = () => setSelected(new Set());

  /* moving: the selection if the row is in it, otherwise just that row */
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const targetOf = useCallback((id: number) => (selectedRef.current.has(id) ? selectedRef.current : new Set([id])), []);
  const moveRowTo = useCallback((id: number, position: number) => apply(moveTo(orderRef.current, targetOf(id), position)), [apply, targetOf]);

  /* find + filters */
  const [find, setFind] = useState('');
  const [matchAt, setMatchAt] = useState(0);
  const [only, setOnly] = useState<'all' | 'unplaced' | 'moved'>('all');
  const needle = find.trim().toLowerCase();
  const matches = useMemo(
    () => (needle ? order.filter((id) => byId.get(id)!.opNo.toLowerCase() === needle || byId.get(id)!.name.toLowerCase().includes(needle) || byId.get(id)!.opNo.toLowerCase().startsWith(needle)) : []),
    [needle, order, byId],
  );
  const matchSet = useMemo(() => new Set(matches), [matches]);
  const current = matches.length ? matches[Math.min(matchAt, matches.length - 1)] : null;
  const jump = (dir: 1 | -1) => {
    if (!matches.length) return;
    const i = (Math.min(matchAt, matches.length - 1) + dir + matches.length) % matches.length;
    setMatchAt(i);
    document.getElementById(`seq-row-${matches[i]}`)?.scrollIntoView({ block: 'center' });
  };
  useEffect(() => {
    setMatchAt(0);
    if (matches[0]) document.getElementById(`seq-row-${matches[0]}`)?.scrollIntoView({ block: 'center' });
    // only when the search text changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle]);

  const visible = only === 'all' ? order : order.filter((id) => (only === 'moved' ? moved.has(id) : byId.get(id)!.unplaced));
  const canDrag = mayEdit && only === 'all';

  /* keyboard: Alt+↑/↓ move the selection, Ctrl+Z / Ctrl+Y undo / redo */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest('input, textarea, select');
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && selectedRef.current.size) {
        e.preventDefault();
        apply(moveBy(orderRef.current, selectedRef.current, e.key === 'ArrowUp' ? -1 : 1));
        const first = orderRef.current.find((id) => selectedRef.current.has(id));
        if (first) document.getElementById(`seq-row-${first}`)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (typing) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (e.key === 'Escape') {
        setSelected(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [apply, undo, redo]);

  /* drag & drop */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [dragging, setDragging] = useState<number | null>(null);
  const onDragStart = (e: DragStartEvent) => setDragging(Number(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    if (!e.over) return;
    const active = Number(e.active.id);
    apply(dropOn(orderRef.current, targetOf(active), active, Number(e.over.id)));
  };
  const dragCount = dragging != null ? targetOf(dragging).size : 0;

  /* save */
  const doSave = (confirm: boolean) =>
    save.mutate(
      { ids: order, version: data.version, confirm },
      {
        onSuccess: (r) => {
          dirtyRef.current = false;
          toast(confirm ? `Sequence of ${data.style.code} saved and confirmed` : `Sequence of ${data.style.code} saved (${plural(r.moved, 'operation')} renumbered)`);
        },
      },
    );
  const stale = save.error instanceof ApiError && save.error.code === 'STALE';

  return (
    <div className="space-y-4">
      {/* status + actions */}
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">
            Style {data.style.code}
            <span className="ml-2 font-normal text-slate-500">{[data.style.product, data.style.buyer].filter(Boolean).join(' · ')}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            {data.style.confirmedAt ? (
              <Badge tone="green">
                <ShieldCheck className="h-3 w-3" aria-hidden /> Confirmed by {data.style.confirmedBy ?? '—'} · {new Date(data.style.confirmedAt).toLocaleDateString()}
              </Badge>
            ) : (
              <Badge tone="amber">Not confirmed</Badge>
            )}
            <Badge>{plural(order.length, 'operation')}</Badge>
            {unplacedCount > 0 && <Badge tone="red">{unplacedCount} to place</Badge>}
            {dirty && <Badge tone="brand">{plural(moved.size, 'position')} changed, not saved</Badge>}
          </div>
        </div>
        {!mayEdit && <Badge>View only</Badge>}
        {mayEdit && <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost btn-sm" onClick={undo} disabled={!past.length || save.isPending} title="Undo (Ctrl+Z)">
            <Undo2 className="h-4 w-4" aria-hidden /> Undo
          </button>
          <button className="btn-ghost btn-sm" onClick={redo} disabled={!future.length || save.isPending} title="Redo (Ctrl+Y)">
            <Redo2 className="h-4 w-4" aria-hidden /> Redo
          </button>
          <button
            className="btn-ghost btn-sm"
            disabled={!dirty || save.isPending}
            onClick={() => {
              apply(original);
              clearSelection();
            }}
          >
            <RotateCcw className="h-4 w-4" aria-hidden /> Discard
          </button>
          <button className="btn-secondary" disabled={(!dirty && !unplacedCount) || save.isPending} onClick={() => doSave(false)}>
            Save
          </button>
          <button className="btn-primary" disabled={save.isPending || (!dirty && !unplacedCount && Boolean(data.style.confirmedAt))} onClick={() => doSave(true)}>
            {save.isPending ? <Spinner className="border-white/40 border-t-white" /> : <Check className="h-4 w-4" aria-hidden />}
            Save &amp; confirm
          </button>
        </div>}
      </div>

      {save.error && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700" role="alert">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{errorMessage(save.error)}</span>
          {stale && (
            <button className="btn-secondary btn-sm" onClick={onReload}>
              Reload (your unsaved order is lost)
            </button>
          )}
        </div>
      )}

      {/* toolbar: find, filter, selection actions */}
      <div className="card sticky top-14 z-20 space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-72">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" aria-hidden />
            <input
              className="input pl-8"
              placeholder="Find op no or name"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  jump(e.shiftKey ? -1 : 1);
                }
              }}
              aria-label="Find operation"
            />
          </div>
          {needle && (
            <span className="flex items-center gap-1 text-xs text-slate-500">
              {matches.length ? `${Math.min(matchAt, matches.length - 1) + 1} of ${matches.length}` : 'No match'}
              <button className="btn-ghost btn-sm px-1.5" onClick={() => jump(-1)} disabled={!matches.length} aria-label="Previous match"><ChevronUp className="h-4 w-4" /></button>
              <button className="btn-ghost btn-sm px-1.5" onClick={() => jump(1)} disabled={!matches.length} aria-label="Next match"><ChevronDown className="h-4 w-4" /></button>
              {current != null && (
                <button className="btn-secondary btn-sm" onClick={() => toggle(current, false, true)}>
                  {selected.has(current) ? 'Unselect' : 'Select'} it
                </button>
              )}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1 text-xs">
            <span className="text-slate-500">Show</span>
            {(['all', 'unplaced', 'moved'] as const).map((k) => (
              <button
                key={k}
                className={clsx('rounded-full px-2.5 py-1 font-medium', only === k ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
                onClick={() => setOnly(k)}
              >
                {k === 'all' ? 'All' : k === 'unplaced' ? `To place (${unplacedCount})` : `Moved (${moved.size})`}
              </button>
            ))}
          </div>
        </div>
        {mayEdit && selected.size > 0 && <SelectionBar order={order} selected={selected} byId={byId} onApply={apply} onClear={clearSelection} />}
      </div>

      {mayEdit && !canDrag && (
        <p className="text-xs text-slate-500">Dragging is off while a filter is on (hidden rows would make the drop place unclear). Type a position or use the selection bar.</p>
      )}

      {/* the list */}
      <div className="card overflow-x-auto">
        <div className="min-w-[900px]">
          <div className={clsx(GRID, 'border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500')}>
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
              aria-label="Select all shown"
              checked={visible.length > 0 && visible.every((id) => selected.has(id))}
              onChange={(e) => setSelected(e.target.checked ? new Set(visible) : new Set())}
            />
            <span />
            <span>Position</span>
            <span title="Position when the page was opened">Was</span>
            <span>Op</span>
            <span>Operation</span>
            <span>Section</span>
            <span>Category</span>
            <span>Machine</span>
            <span className="text-right">SMV</span>
            <span />
          </div>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
            <SortableContext items={visible} strategy={verticalListSortingStrategy} disabled={!canDrag}>
              {visible.map((id) => (
                <Row
                  key={id}
                  op={byId.get(id)!}
                  position={positionOf.get(id)!}
                  total={order.length}
                  was={originalPos.get(id)!}
                  selected={selected.has(id)}
                  moved={moved.has(id)}
                  match={matchSet.has(id)}
                  current={id === current}
                  dimmed={dragging != null && dragging !== id && selected.has(dragging) && selected.has(id)}
                  canDrag={canDrag}
                  canEdit={mayEdit}
                  onToggle={toggle}
                  onMoveTo={moveRowTo}
                />
              ))}
            </SortableContext>
            <DragOverlay>
              {dragging != null && (
                <div className="flex items-center gap-2 rounded-lg border border-brand-300 bg-surface px-3 py-2 text-sm shadow-lg">
                  <GripVertical className="h-4 w-4 text-brand-500" aria-hidden />
                  <span className="font-mono text-xs">{byId.get(dragging)!.opNo}</span>
                  <span className="truncate font-medium text-slate-800">{byId.get(dragging)!.name}</span>
                  {dragCount > 1 && <Badge tone="brand">+{dragCount - 1} more</Badge>}
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Tips: type a number in Position and press Enter to move a row there. Click the checkboxes (Shift-click for a range) to move a block
        together. Alt+↑ / Alt+↓ move the selection, Ctrl+Z / Ctrl+Y undo and redo, Esc clears the selection.
      </p>
    </div>
  );
}

/* ---------------- selection bar ---------------- */

function SelectionBar({
  order,
  selected,
  byId,
  onApply,
  onClear,
}: {
  order: number[];
  selected: Set<number>;
  byId: Map<number, SeqOperation>;
  onApply: (next: number[]) => void;
  onClear: () => void;
}) {
  const [pos, setPos] = useState('');
  const [after, setAfter] = useState('');
  const [afterError, setAfterError] = useState<string | null>(null);

  const goTo = () => {
    const n = Number(pos);
    if (!Number.isFinite(n) || n < 1) return;
    onApply(moveTo(order, selected, n));
    setPos('');
  };
  const goAfter = () => {
    const key = after.trim().toLowerCase();
    if (!key) return;
    const target = order.find((id) => byId.get(id)!.opNo.toLowerCase() === key);
    if (target == null) return setAfterError(`No op ${after.trim()}`);
    if (selected.has(target)) return setAfterError(`Op ${after.trim()} is selected`);
    setAfterError(null);
    onApply(moveAfter(order, selected, target));
    setAfter('');
  };
  const enter = (fn: () => void) => (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fn();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">
      <span className="font-semibold">{plural(selected.size, 'operation')} selected</span>
      <span className="text-brand-300">|</span>
      <label className="flex items-center gap-1">
        Move to position
        <input className="input w-16 py-1 text-xs" inputMode="numeric" value={pos} onChange={(e) => setPos(e.target.value.replace(/\D/g, ''))} onKeyDown={enter(goTo)} aria-label="Target position" />
        <button className="btn-secondary btn-sm" onClick={goTo} disabled={!pos}>Go</button>
      </label>
      <label className="flex items-center gap-1">
        after op
        <input className="input w-20 py-1 font-mono text-xs" value={after} onChange={(e) => { setAfter(e.target.value); setAfterError(null); }} onKeyDown={enter(goAfter)} aria-label="Move after op number" />
        <button className="btn-secondary btn-sm" onClick={goAfter} disabled={!after.trim()}>Go</button>
      </label>
      {afterError && <span className="text-rose-600">{afterError}</span>}
      <span className="text-brand-300">|</span>
      <button className="btn-secondary btn-sm" onClick={() => onApply(moveBy(order, selected, -1))} title="Alt+↑"><ChevronUp className="h-3.5 w-3.5" /> Up</button>
      <button className="btn-secondary btn-sm" onClick={() => onApply(moveBy(order, selected, 1))} title="Alt+↓"><ChevronDown className="h-3.5 w-3.5" /> Down</button>
      <button className="btn-secondary btn-sm" onClick={() => onApply(toTop(order, selected))}><ArrowUpToLine className="h-3.5 w-3.5" /> Top</button>
      <button className="btn-secondary btn-sm" onClick={() => onApply(toBottom(order, selected))}><ArrowDownToLine className="h-3.5 w-3.5" /> Bottom</button>
      <button className="btn-ghost btn-sm ml-auto" onClick={onClear}><X className="h-3.5 w-3.5" /> Clear</button>
    </div>
  );
}

/* ---------------- row ---------------- */

interface RowProps {
  op: SeqOperation;
  position: number;
  total: number;
  was: number;
  selected: boolean;
  moved: boolean;
  match: boolean;
  current: boolean;
  dimmed: boolean;
  canDrag: boolean;
  canEdit: boolean;
  onToggle: (id: number, shift: boolean, add: boolean) => void;
  onMoveTo: (id: number, position: number) => void;
}

const Row = memo(function Row({ op, position, total, was, selected, moved, match, current, dimmed, canDrag, canEdit, onToggle, onMoveTo }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: op.id, disabled: !canDrag });
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft == null) return;
    const n = Number(draft);
    setDraft(null);
    if (Number.isFinite(n) && n >= 1 && n !== position) onMoveTo(op.id, Math.min(n, total));
  };

  return (
    <div
      ref={setNodeRef}
      id={`seq-row-${op.id}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx(
        GRID,
        'border-b border-slate-100 px-3 py-1 text-sm',
        selected ? 'bg-brand-50' : current ? 'bg-amber-100' : match ? 'bg-amber-50' : op.unplaced ? 'bg-rose-50/40' : 'bg-surface',
        (isDragging || dimmed) && 'opacity-40',
      )}
    >
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-slate-300 text-brand-600"
        checked={selected}
        onChange={() => undefined}
        onClick={(e) => onToggle(op.id, e.shiftKey, e.ctrlKey || e.metaKey || e.shiftKey)}
        aria-label={`Select op ${op.opNo}`}
      />
      <button
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className={clsx('grid h-6 w-5 place-items-center rounded text-slate-400', canDrag ? 'cursor-grab hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing' : 'cursor-not-allowed opacity-40')}
        aria-label={`Drag op ${op.opNo}`}
        tabIndex={canDrag ? 0 : -1}
      >
        <GripVertical className="h-4 w-4" aria-hidden />
      </button>
      <input
        className="input h-7 w-14 px-1.5 py-0 text-center font-semibold tabular-nums"
        inputMode="numeric"
        value={draft ?? String(position)}
        readOnly={!canEdit}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
        }}
        aria-label={`Position of op ${op.opNo}`}
        title="Type a position and press Enter"
      />
      <span className={clsx('text-xs tabular-nums', moved ? 'text-slate-400 line-through' : 'text-slate-300')}>{was}</span>
      <span className="truncate font-mono text-xs text-slate-700">{op.opNo}</span>
      <span className="truncate font-medium text-slate-800" title={op.name}>{op.name}</span>
      <span className="truncate text-xs text-slate-500">{op.section ?? '—'}</span>
      <span><Badge tone={CATEGORY[op.category][1]}>{CATEGORY[op.category][0]}</Badge></span>
      <span className="truncate font-mono text-xs text-slate-600">{op.machine ?? '—'}</span>
      <span className="text-right text-xs tabular-nums text-slate-600">{fmt(op.smv, 4)}</span>
      <span className="flex justify-end gap-1">
        {op.unplaced && <Badge tone="red">New · place it</Badge>}
        {moved && <Badge tone="brand">Moved</Badge>}
      </span>
    </div>
  );
});

/**
 * Skill matrix: operators × skills, like the factory's Excel sheet.
 *
 * Columns are not fixed: every active non-manual machine type, then each grade's skill operations.
 * Add a machine type or a skill operation in Master setup and it appears here as a new column.
 * Each cell saves on change (with history); the ability counts and totals are calculated, never typed.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  FileSpreadsheet,
  History,
  RotateCw,
  Search,
  Settings2,
} from "lucide-react";
import clsx from "clsx";
import { EmptyState, PageHeader, Spinner } from "@/components/ui";
import { Pagination } from "@/components/Pagination";
import { api, errorMessage, qs } from "@/lib/api";
import { plural } from "@/lib/format";
import { MasterTabs } from "@/features/master/MasterTabs";
import { masterKeys, useOptions } from "@/features/master/master-api";
import { masterPath } from "@/features/master/nav";
import { useListState } from "@/features/master/list-state";
import type { Option } from "@/features/master/types";
import { HistoryDialog } from "./HistoryDialog";
import { ImportDialog } from "./ImportDialog";
import { LEVELS, LevelLegend, SkillBall, levelText } from "./levels";
import {
  useMatrix,
  useSetRating,
  type Cell,
  type Level,
  type MatrixRow,
} from "./skill-matrix-api";
import { useCan } from "@/features/auth/auth-api";

export const SKILL_MATRIX_RESOURCE = "skill-matrix";
const PAGE_SIZE = 50;

/** Lines of one factory (or all), for the Line filter. */
function useLineOptions(factoryId: string) {
  return useQuery({
    queryKey: [...masterKeys.options("lines"), factoryId],
    queryFn: () =>
      api
        .get<{ data: Option[] }>(`/master/lines/options${qs({ factoryId })}`)
        .then((r) => r.data),
    staleTime: 30_000,
  });
}

/** One matrix cell: the Excel-style ball, with a transparent native <select> on top for editing (mouse and keyboard). */
function LevelSelect({
  value,
  label,
  onChange,
  readOnly,
}: {
  value: Level | undefined;
  label: string;
  onChange: (l: Level | null) => void;
  readOnly?: boolean;
}) {
  if (readOnly) {
    return (
      <div className="mx-auto grid h-7 w-8 place-items-center" title={`${label}: ${value ? `${value} · ${levelText(value)}` : "no skill"}`}>
        <SkillBall level={value} />
      </div>
    );
  }
  return (
    <div
      className="relative mx-auto grid h-7 w-8 place-items-center rounded hover:bg-slate-100 focus-within:ring-2 focus-within:ring-brand-500"
      title={`${label}: ${value ? `${value} · ${levelText(value)}` : "no skill"}`}
    >
      <SkillBall level={value} />
      <select
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
        value={value ?? ""}
        aria-label={label}
        onChange={(e) =>
          onChange(e.target.value ? (Number(e.target.value) as Level) : null)
        }
      >
        <option value="">No skill</option>
        {LEVELS.map((l) => (
          <option key={l.level} value={String(l.level)}>
            {l.level} · {l.text}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SkillMatrixPage() {
  const { q, page, pageSize, filters, patch } = useListState(
    ["factoryId", "lineId"],
    PAGE_SIZE,
  );
  const { factoryId, lineId } = filters;
  const params = { factoryId, lineId, q, page, pageSize };

  const factories = useOptions("factories");
  const lines = useLineOptions(factoryId);
  const matrix = useMatrix(params);
  const setRating = useSetRating(params);
  const can = useCan();
  const mayImport = can("skill-matrix", "add");
  const mayRate = can("skill-matrix", "edit");

  /* search box, debounced into ?q= */
  const [search, setSearch] = useState(q);
  const pushed = useRef(q);
  useEffect(() => {
    if (q !== pushed.current) {
      pushed.current = q;
      setSearch(q);
    }
  }, [q]);
  useEffect(() => {
    const next = search.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      pushed.current = next;
      patch({ q: next });
    }, 250);
    return () => clearTimeout(t);
  }, [search, q, patch]);

  const meta = matrix.data?.meta;
  useEffect(() => {
    if (meta && page > meta.pageCount) patch({ page: meta.pageCount });
  }, [meta, page, patch]);

  const [historyOf, setHistoryOf] = useState<MatrixRow | null>(null);
  const [importing, setImporting] = useState(false);

  const columns = matrix.data?.columns;
  const grades = columns?.grades.filter((g) => g.operations.length) ?? [];
  const machines = columns?.machines ?? [];
  const rows = matrix.data?.data ?? [];
  const totals = matrix.data?.totals;
  const showLine = !lineId;
  const skillCount =
    machines.length + grades.reduce((n, g) => n + g.operations.length, 0);

  const set =
    (row: MatrixRow, cell: Cell, column: string) => (level: Level | null) =>
      setRating.mutate({
        cell,
        level,
        label: `${row.callingName || row.epf} · ${column}`,
      });

  // Every column has a fixed width (table-layout: fixed + <colgroup>), so the sticky
  // offsets always match the real column edges and nothing can overlap.
  const W = { epf: 72, name: 136, grade: 44, line: 56, machine: 60, operation: 76, ability: 40 };
  const left = { epf: 0, name: W.epf, grade: W.epf + W.name };
  const operationCount = skillCount - machines.length;
  const tableWidth =
    W.epf +
    W.name +
    W.grade +
    (showLine ? W.line : 0) +
    machines.length * W.machine +
    operationCount * W.operation +
    (1 + grades.length) * W.ability;
  const stickyCls = "sticky z-10 overflow-hidden bg-surface group-hover:bg-slate-50";
  // Shadow on the last sticky column, so it is clear the rest scrolls underneath.
  const stickyEdge = "shadow-[4px_0_6px_-4px_rgba(15,23,42,0.18)]";

  const actions = (
    <>
      {mayImport && (
        <button className="btn-secondary" onClick={() => setImporting(true)}>
          <FileSpreadsheet className="h-4 w-4" /> Import Excel
        </button>
      )}
      {can("skill-operations") && (
        <Link className="btn-secondary" to={masterPath("skill-operations")}>
          <Settings2 className="h-4 w-4" /> Manage columns
        </Link>
      )}
    </>
  );

  return (
    <>
      <PageHeader
        eyebrow="Master setup"
        title="Skill matrix"
        description="Each operator's level on every machine and skill operation. Columns follow the Machines and Skill operations masters; ability counts are calculated."
        actions={actions}
      />
      <MasterTabs active={SKILL_MATRIX_RESOURCE} />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-56">
          <label className="label" htmlFor="sm-factory">
            Factory
          </label>
          <select
            id="sm-factory"
            className="input"
            value={factoryId}
            onChange={(e) => patch({ factoryId: e.target.value, lineId: null })}
          >
            <option value="">All factories</option>
            {factories.data?.map((o) => (
              <option key={o.value} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-56">
          <label className="label" htmlFor="sm-line">
            Line
          </label>
          <select
            id="sm-line"
            className="input"
            value={lineId}
            onChange={(e) => patch({ lineId: e.target.value })}
          >
            <option value="">
              {factoryId ? "All lines of this factory" : "All lines"}
            </option>
            {lines.data?.map((o) => (
              <option key={o.value} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden
          />
          <input
            className="input pl-9"
            type="search"
            placeholder="Search EPF, name, calling name"
            aria-label="Search operators"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
          />
        </div>
        <span className="flex items-center gap-2 pb-2 text-sm text-slate-500">
          {meta && plural(meta.total, "operator")}
          {matrix.isFetching && !matrix.isLoading && (
            <Spinner className="h-3.5 w-3.5" />
          )}
        </span>
      </div>

      <div className="mb-3">
        <LevelLegend />
      </div>

      <section className="card overflow-hidden">
        {matrix.isLoading ? (
          <div className="p-10 text-center">
            <Spinner />
          </div>
        ) : matrix.isError && !matrix.data ? (
          <div className="p-8 text-center">
            <p className="text-sm text-rose-700">
              {errorMessage(matrix.error)}
            </p>
            <button
              className="btn-secondary btn-sm mt-3"
              onClick={() => matrix.refetch()}
            >
              <RotateCw className="h-3.5 w-3.5" /> Try again
            </button>
          </div>
        ) : skillCount === 0 ? (
          <EmptyState
            title="No skill columns yet"
            body="Columns come from active machine types (not manual workplaces) and skill operations. Add them, or import an Excel matrix to create them."
            action={
              <Link className="btn-primary" to={masterPath("skill-operations")}>
                Go to skill operations
              </Link>
            }
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title={q ? `No operators match “${q}”` : "No operators here yet"}
            body="Add operators on the Operators page, or import an Excel skill matrix."
            action={
              mayImport ? (
                <button
                  className="btn-primary"
                  onClick={() => setImporting(true)}
                >
                  <FileSpreadsheet className="h-4 w-4" /> Import Excel
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto scroll-thin">
            <table
              className={clsx(
                "table-fixed border-separate border-spacing-0 text-sm",
                matrix.isPlaceholderData && "opacity-60 transition-opacity",
              )}
              style={{ width: tableWidth }}
            >
              <colgroup>
                <col style={{ width: W.epf }} />
                <col style={{ width: W.name }} />
                <col style={{ width: W.grade }} />
                {showLine && <col style={{ width: W.line }} />}
                {machines.map((m) => (
                  <col key={`m${m.id}`} style={{ width: W.machine }} />
                ))}
                {grades.map((g) =>
                  g.operations.map((o) => (
                    <col key={`o${o.id}`} style={{ width: W.operation }} />
                  )),
                )}
                <col style={{ width: W.ability }} />
                {grades.map((g) => (
                  <col key={`a${g.id}`} style={{ width: W.ability }} />
                ))}
              </colgroup>
              <thead className="bg-slate-50">
                <tr>
                  <th
                    rowSpan={2}
                    className="th sticky z-20 border-b border-slate-200 bg-slate-50 px-2 align-bottom"
                    style={{ left: left.epf }}
                  >
                    EPF
                  </th>
                  <th
                    rowSpan={2}
                    className="th sticky z-20 border-b border-slate-200 bg-slate-50 px-2 align-bottom"
                    style={{ left: left.name }}
                  >
                    Operator
                  </th>
                  <th
                    rowSpan={2}
                    className={clsx(
                      "th sticky z-20 border-b border-r border-slate-200 bg-slate-50 px-1 text-center align-bottom",
                      stickyEdge,
                    )}
                    style={{ left: left.grade }}
                    title="MO's grade"
                  >
                    Gr
                  </th>
                  {showLine && (
                    <th
                      rowSpan={2}
                      className="th border-b border-slate-200 px-2 align-bottom"
                    >
                      Line
                    </th>
                  )}
                  {machines.length > 0 && (
                    <th
                      colSpan={machines.length}
                      className="th truncate border-b border-l border-slate-200 px-1 text-center text-brand-700"
                      title="Machine skill assessment"
                    >
                      Machines
                    </th>
                  )}
                  {grades.map((g) => (
                    <th
                      key={g.id}
                      colSpan={g.operations.length}
                      className="th truncate border-b border-l border-slate-200 px-1 text-center text-brand-700"
                      title={`${g.code} grade operations`}
                    >
                      {g.operations.length > 1 ? `${g.code} grade operations` : `${g.code} grade`}
                    </th>
                  ))}
                  <th
                    colSpan={1 + grades.length}
                    className="th truncate border-b border-l border-slate-200 px-1 text-center"
                    title="Calculated: number of skills rated"
                  >
                    Ability
                  </th>
                </tr>
                <tr>
                  {machines.map((m, i) => (
                    <th
                      key={m.id}
                      title={m.name}
                      className={clsx(
                        "border-b border-slate-200 px-0.5 py-2 text-center align-bottom text-[10px] font-semibold leading-tight text-slate-600 [overflow-wrap:break-word]",
                        i === 0 && "border-l",
                      )}
                    >
                      {m.code}
                    </th>
                  ))}
                  {grades.map((g) =>
                    g.operations.map((o, i) => (
                      <th
                        key={o.id}
                        title={o.name}
                        className={clsx(
                          "border-b border-slate-200 px-1 py-2 align-bottom text-[10px] font-medium leading-tight text-slate-600",
                          i === 0 && "border-l",
                        )}
                      >
                        <div className="line-clamp-4 text-center [overflow-wrap:anywhere]">
                          {o.name}
                        </div>
                      </th>
                    )),
                  )}
                  <th
                    className="th border-b border-l border-slate-200 px-0 text-center"
                    title="Machines rated"
                  >
                    M
                  </th>
                  {grades.map((g) => (
                    <th
                      key={g.id}
                      className="th border-b border-slate-200 px-0 text-center"
                      title={`${g.code} grade operations rated`}
                    >
                      {g.code}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="group">
                    <td
                      className={clsx(
                        "td truncate border-b border-slate-100 px-2 py-1 font-mono text-xs",
                        stickyCls,
                      )}
                      style={{ left: left.epf }}
                      title={r.epf}
                    >
                      {r.epf}
                    </td>
                    <td
                      className={clsx(
                        "td border-b border-slate-100 px-2 py-1",
                        stickyCls,
                      )}
                      style={{ left: left.name }}
                    >
                      <button
                        className="group/name flex w-full min-w-0 items-center gap-1 text-left"
                        onClick={() => setHistoryOf(r)}
                        title={`${r.name} · show history`}
                      >
                        <span className="min-w-0 truncate font-medium text-slate-800">
                          {r.callingName || r.name}
                        </span>
                        <History
                          className="h-3 w-3 shrink-0 text-slate-300 group-hover/name:text-brand-600"
                          aria-hidden
                        />
                      </button>
                      <div className="truncate text-[11px] text-slate-400">
                        {r.name}
                      </div>
                    </td>
                    <td
                      className={clsx(
                        "td border-b border-r border-slate-100 px-1 py-1 text-center text-xs font-semibold",
                        stickyCls,
                        stickyEdge,
                      )}
                      style={{ left: left.grade }}
                    >
                      {r.kind === "TRAINEE" ? (
                        <span title="Trainee">TMO</span>
                      ) : (
                        r.grade
                      )}
                    </td>
                    {showLine && (
                      <td
                        className="td truncate border-b border-slate-100 px-2 py-1 text-xs group-hover:bg-slate-50"
                        title={r.line.name}
                      >
                        {r.line.code}
                      </td>
                    )}
                    {machines.map((m, i) => (
                      <td
                        key={m.id}
                        className={clsx(
                          "border-b border-slate-100 px-0.5 py-0.5 text-center group-hover:bg-slate-50",
                          i === 0 && "border-l",
                        )}
                      >
                        <LevelSelect
                          value={r.machines[m.id]}
                          label={`${r.epf} · ${m.code}`}
                          readOnly={!mayRate}
                          onChange={set(
                            r,
                            { operatorId: r.id, machineTypeId: m.id },
                            m.code,
                          )}
                        />
                      </td>
                    ))}
                    {grades.map((g) =>
                      g.operations.map((o, i) => (
                        <td
                          key={o.id}
                          className={clsx(
                            "border-b border-slate-100 px-0.5 py-0.5 text-center group-hover:bg-slate-50",
                            i === 0 && "border-l",
                          )}
                        >
                          <LevelSelect
                            value={r.operations[o.id]}
                            label={`${r.epf} · ${g.code} · ${o.name}`}
                            readOnly={!mayRate}
                            onChange={set(
                              r,
                              { operatorId: r.id, skillOperationId: o.id },
                              `${g.code} · ${o.name}`,
                            )}
                          />
                        </td>
                      )),
                    )}
                    <td className="td border-b border-l border-slate-100 px-0 py-1 text-center font-semibold tabular-nums group-hover:bg-slate-50">
                      {r.counts.machines}
                    </td>
                    {grades.map((g) => (
                      <td
                        key={g.id}
                        className="td border-b border-slate-100 px-0 py-1 text-center font-semibold tabular-nums group-hover:bg-slate-50"
                      >
                        {r.counts.byGrade[g.code] ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              {totals && (
                <tfoot className="bg-slate-50">
                  <tr>
                    <td
                      colSpan={3}
                      className={clsx(
                        "td sticky left-0 z-10 truncate border-r border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-600",
                        stickyEdge,
                      )}
                    >
                      Operators skilled{" "}
                      {meta && meta.pageCount > 1 && (
                        <span className="font-normal text-slate-400">
                          (all pages)
                        </span>
                      )}
                    </td>
                    {showLine && <td />}
                    {machines.map((m, i) => (
                      <td
                        key={m.id}
                        className={clsx(
                          "px-1 py-2 text-center text-xs font-semibold tabular-nums",
                          i === 0 && "border-l border-slate-200",
                        )}
                      >
                        {totals.machines[m.id] ?? 0}
                      </td>
                    ))}
                    {grades.map((g) =>
                      g.operations.map((o, i) => (
                        <td
                          key={o.id}
                          className={clsx(
                            "px-1 py-2 text-center text-xs font-semibold tabular-nums",
                            i === 0 && "border-l border-slate-200",
                          )}
                        >
                          {totals.operations[o.id] ?? 0}
                        </td>
                      )),
                    )}
                    <td
                      colSpan={1 + grades.length}
                      className="border-l border-slate-200"
                    />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
        {meta && meta.total > 0 && (
          <Pagination
            page={meta.page}
            pageSize={meta.pageSize}
            total={meta.total}
            pageCount={meta.pageCount}
            onPage={(p) => patch({ page: p })}
            onPageSize={(s) => patch({ size: s === PAGE_SIZE ? null : s })}
          />
        )}
      </section>

      {totals && totals.operators > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
          <span className="font-semibold text-slate-800">Grade mix</span>
          {totals.gradeMix.map((g) => (
            <Fragment key={g.grade}>
              <span>
                <b>{g.grade}</b> {g.count}{" "}
                <span className="text-slate-400">
                  ({Math.round((g.count / totals.operators) * 100)}%)
                </span>
              </span>
            </Fragment>
          ))}
          {totals.trainees > 0 && (
            <span className="text-slate-500">
              · of which {plural(totals.trainees, "trainee")}
            </span>
          )}
          <span className="text-slate-500">· total {totals.operators}</span>
        </div>
      )}

      {historyOf && (
        <HistoryDialog
          operator={historyOf}
          onClose={() => setHistoryOf(null)}
        />
      )}
      {importing && (
        <ImportDialog
          defaultLineId={lineId}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  );
}

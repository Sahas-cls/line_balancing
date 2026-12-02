import { Users } from "lucide-react";
import { ActiveBadge } from "@/components/ui";
import { CODE_PATTERN } from "../form-values";
import type { MasterConfig } from "../types";

export const GRADES = ["A+", "A", "B", "C", "D"] as const;
export const KINDS = {
  ROSTER: "Line operator",
  FLOATER: "Floater",
  TRAINEE: "Trainee",
} as const;
type Kind = keyof typeof KINDS;

export interface OperatorRow {
  id: number;
  epf: string;
  name: string;
  callingName: string;
  grade: string;
  kind: Kind;
  /** Calculated from the skill matrix: machines rated. */
  machineAbility: number;
  /** Calculated from the skill matrix: operations rated, per grade code. */
  opAbility: Record<string, number>;
  lineId: number;
  line: { code: string; name: string };
  isActive: boolean;
}

export const operatorsConfig: MasterConfig<OperatorRow> = {
  resource: "operators",
  title: "Operators",
  single: "operator",
  addLabel: "Add operator",
  icon: Users,
  description:
    "Everyone who can be planned on a line. Type EPF numbers exactly as HR issues them. The app never makes one up from a name.",
  keyField: "epf",
  label: (r) => `operator ${r.epf} · ${r.name}`,
  searchPlaceholder: "Search EPF, name, calling name, grade, line",
  filters: [
    {
      param: "lineId",
      label: "Line",
      optionsFrom: "lines",
      allLabel: "All lines",
    },
  ],

  columns: [
    {
      header: "EPF",
      sortKey: "epf",
      cell: (r) => <span className="font-mono text-xs">{r.epf}</span>,
    },
    {
      header: "Name",
      sortKey: "name",
      cell: (r) => <span className="font-medium text-slate-800">{r.name}</span>,
    },
    {
      header: "Calling name",
      sortKey: "callingName",
      cell: (r) => r.callingName,
    },
    {
      header: "Grade",
      sortKey: "grade",
      cell: (r) => (
        <span className="grid h-6 w-7 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold">
          {r.grade}
        </span>
      ),
    },
    { header: "Type", cell: (r) => KINDS[r.kind] ?? r.kind },
    {
      header: "Machine ability",
      className: "text-center",
      cell: (r) => <span className="tabular-nums">{r.machineAbility}</span>,
    },
    {
      header: "Operation ability",
      cell: (r) => {
        const grades = Object.entries(r.opAbility).sort(([a], [b]) => a.localeCompare(b));
        return grades.length ? (
          <span className="tabular-nums whitespace-nowrap text-xs">
            {grades.map(([g, n]) => `${g} ${n}`).join(" · ")}
          </span>
        ) : (
          <span className="text-slate-400">none</span>
        );
      },
    },
    {
      header: "Line",
      sortKey: "line",
      cell: (r) => `${r.line.code} · ${r.line.name}`,
    },
    { header: "Status", cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    {
      name: "epf",
      label: "EPF number",
      type: "text",
      required: true,
      lockOnEdit: true,
      mono: true,
      maxLength: 20,
      pattern: CODE_PATTERN,
      placeholder: "212104",
      hint: "From HR. Must be unique.",
    },
    {
      name: "name",
      label: "Name",
      type: "text",
      required: true,
      maxLength: 120,
      placeholder: "Initials and surname",
    },
    {
      name: "callingName",
      label: "Calling name",
      type: "text",
      required: true,
      maxLength: 70,
      placeholder: "Name used on the floor",
    },
    {
      name: "grade",
      label: "Grade",
      type: "select",
      required: true,
      options: GRADES.map((g) => ({ value: g, label: g })),
    },
    {
      name: "kind",
      label: "Type",
      type: "select",
      required: true,
      options: Object.entries(KINDS).map(([value, label]) => ({
        value,
        label,
      })),
    },
    {
      name: "lineId",
      label: "Line",
      type: "select",
      required: true,
      optionsFrom: "lines",
      wide: true,
    },
    {
      name: "isActive",
      label: "Active: the optimiser may plan this operator",
      type: "checkbox",
      wide: true,
    },
  ],
  blank: (f) => ({
    epf: "",
    name: "",
    callingName: "",
    grade: "B",
    kind: "ROSTER",
    lineId: f.lineId ?? "",
    isActive: true,
  }),
  toForm: (r) => ({
    epf: r.epf,
    name: r.name,
    callingName: r.callingName,
    grade: r.grade,
    kind: r.kind,
    lineId: String(r.lineId),
    isActive: r.isActive,
  }),
};

import { Factory } from "lucide-react";
import { ActiveBadge } from "@/components/ui";
import { CODE_PATTERN } from "../form-values";
import type { MasterConfig } from "../types";

export interface FactoryRow {
  id: number;
  code: string;
  name: string;
  location: string | null;
  isActive: boolean;
  lineCount: number;
  createdAt: string;
}

export const factoriesConfig: MasterConfig<FactoryRow> = {
  resource: "factories",
  title: "Factories",
  single: "factory",
  addLabel: "Add factory",
  icon: Factory,
  description: "Plants that own production lines.",
  keyField: "code",
  label: (r) => `factory ${r.code} · ${r.name}`,
  searchPlaceholder: "Search code, name, location",

  columns: [
    {
      header: "Code",
      sortKey: "code",
      cell: (r) => <span className="font-mono font-semibold">{r.code}</span>,
    },
    {
      header: "Name",
      sortKey: "name",
      cell: (r) => <span className="font-medium text-slate-800">{r.name}</span>,
    },
    { header: "Location", sortKey: "location", cell: (r) => r.location || "—" },
    {
      header: "Lines",
      className: "text-right tabular-nums",
      cell: (r) => r.lineCount,
    },
    { header: "Status", cell: (r) => <ActiveBadge active={r.isActive} /> },
  ],

  fields: [
    {
      name: "code",
      label: "Factory code",
      type: "text",
      required: true,
      lockOnEdit: true,
      mono: true,
      maxLength: 20,
      pattern: CODE_PATTERN,
      placeholder: "AVS",
      hint: "Short unique code, e.g. AVS",
    },
    {
      name: "name",
      label: "Factory name",
      type: "text",
      required: true,
      maxLength: 120,
      placeholder: "Avissawella plant",
    },
    {
      name: "location",
      label: "Location",
      type: "text",
      maxLength: 120,
      placeholder: "Avissawella",
    },
    {
      name: "isActive",
      label: "Active: lines in this factory can be balanced",
      type: "checkbox",
      wide: true,
    },
  ],
  blank: () => ({
    code: "",
    name: "",
    location: "",
    isActive: true,
  }),
  toForm: (r) => ({
    code: r.code,
    name: r.name,
    location: r.location ?? "",
    isActive: r.isActive,
  }),

  blockHint: (
    <>
      Move its lines to another factory (Master setup → Lines → Edit) or delete
      them first. To stop using a factory but keep its history, edit it and
      untick <b>Active</b>.
    </>
  ),
};

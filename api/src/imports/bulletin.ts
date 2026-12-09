/**
 * Operation bulletin import: the "OB GSD" sheet of the IE layout workbook (New Layout Format.xlsx).
 *
 *   A6 STYLE NO - 10356563     A7 ITEM - TOP     A8 CUSTOMER - VS
 *   header row: GSD | NO | OPERATION | GSD OP CODE | M/C TYPE | SMV | MC SMV | … | HLP SMV | … | MP
 *   data rows:  one operation each; rows with text only in OPERATION are headings
 *               ("Neck rib *1" = a section, FINISHING / HELPER / PACKING… = a category); TOTAL rows are skipped.
 *   footer:     "MACHINE SMV", "TACK TIME"… ends the bulletin.
 *
 * Machine: "CAL 4OL Machine [514]" -> the factory code (CAL) is dropped and the next word (4OL) must be a machine
 * type code. Unknown codes are never guessed: the user skips the row or imports it without a machine.
 *
 * planBulletin() works everything out without writing; applyBulletin() writes it in one transaction.
 */
import type ExcelJS from 'exceljs';
import type { OperationCategory, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { cellRef, loadWorkbook, norm, num, text } from '../lib/excel.js';
import { figures, headcountOf, lineSmvOf, pitchTime, round, suggestReqEmployees, suggestReqMachines } from '../lib/obd.js';
import { KEY_RE } from '../master/fields.js';
import { withDecision, type Decisions, type Issue } from './issues.js';

const SHEET = 'OBGSD';

interface SheetRow {
  rowNo: number;
  opNo: string | null;
  rawName: string;
  name: string;
  section: string | null;
  headingCategory: OperationCategory | null;
  machineText: string;
  machineCol: number;
  opNoCol: number;
  smvCol: number;
  smv: number | null;
  /** WORK AIDS column (FOLDER, HELPER TABLE…); undefined when the sheet has no such column. */
  workAid?: string | null;
}

export interface Headcount {
  operators: number | null;
  helpers: number | null;
}

export interface BulletinSheet {
  sheetName: string;
  style: { code: string; product: string | null; buyer: string | null };
  rows: SheetRow[];
  /** The footer's "MO + HLP" cells (machine operators, helpers), when the sheet has them. */
  headcount: (Headcount & { where: string }) | null;
}

/* ---------------- parse ---------------- */

export const findBulletinSheet = (wb: ExcelJS.Workbook) => wb.worksheets.find((s) => norm(s.name) === SHEET) ?? null;

const CATEGORY_HEADINGS: Record<string, OperationCategory> = {
  FINISHING: 'FINISHING',
  SEAMSEAL: 'FINISHING',
  HEATSEAL: 'FINISHING',
  PACKING: 'FINISHING',
  HELPER: 'HELPER',
  HELPERS: 'HELPER',
  QC: 'QC',
  QUALITY: 'QC',
  QUALITYCHECK: 'QC',
};

/** "Sholder join *2  - 278 T, shirt" -> "Sholder join ×2" (the GSD reference after " - " is dropped; "*1" too). */
export const cleanName = (s: string) =>
  s
    .split(/\s+-\s+/)[0]!
    .replace(/\s*\*\s*1(?!\d)/g, '')
    .replace(/\*\s*(\d+)/g, '×$1')
    .replace(/\s+/g, ' ')
    .trim();

/** Machine code from the workbook spelling: "CAL 4OL Machine [514]" -> "4OL", "HL" -> "HL". */
export function machineCodeOf(spelling: string, factoryCodes: Set<string>) {
  const tokens = spelling.trim().split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && factoryCodes.has(codeKey(tokens[0]!))) tokens.shift();
  return tokens.length ? codeKey(tokens[0]!) || null : null;
}
/** Letters and digits only, upper case: how machine codes are compared. */
export const codeKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function parseBulletin(buffer: Buffer): Promise<BulletinSheet> {
  const wb = await loadWorkbook(buffer);
  const ws = findBulletinSheet(wb);
  if (!ws) throw new HttpError(400, 'This workbook has no "OB GSD" sheet.', 'VALIDATION');

  /* header row: the one with OPERATION and M/C TYPE */
  let hr = 0;
  const col: Record<string, number> = {};
  for (let r = 1; r <= Math.min(ws.rowCount, 40) && !hr; r++) {
    const found: Record<string, number> = {};
    for (let c = 1; c <= Math.min(ws.columnCount, 40); c++) {
      const h = norm(text(ws, r, c));
      if (h && !(h in found)) found[h] = c;
    }
    if (found.OPERATION && found.MCTYPE) {
      hr = r;
      Object.assign(col, found);
    }
  }
  if (!hr) throw new HttpError(400, 'The OB GSD sheet has no header row with "OPERATION" and "M/C TYPE".', 'VALIDATION');
  const opCol = col.NO ?? col.OPNO ?? col.OPERATIONNO;
  const mcSmvCol = col.MCSMV ?? col.SMV;
  if (!opCol || !mcSmvCol) throw new HttpError(400, 'The OB GSD header has no "NO" or "MC SMV" column.', 'VALIDATION');
  const hlpSmvCol = col.HLPSMV ?? 0;
  const workAidCol = col.WORKAIDS ?? col.WORKAID ?? 0;

  /* style block above the header: label in one cell, value further right (after a "-") */
  const headerValue = (labels: string[]) => {
    for (let r = 1; r < hr; r++) {
      for (let c = 1; c <= 6; c++) {
        if (!labels.includes(norm(text(ws, r, c)))) continue;
        for (let k = c + 1; k <= c + 4; k++) {
          const v = text(ws, r, k);
          if (v && v !== '-' && v !== ':') return v;
        }
      }
    }
    return '';
  };
  const code = headerValue(['STYLENO', 'STYLE', 'STYLENUMBER']);
  if (!code) throw new HttpError(400, 'The OB GSD sheet has no style number (STYLE NO).', 'VALIDATION');
  if (code.length > 30 || !KEY_RE.test(code)) throw new HttpError(400, `Style number "${code}" is not valid.`, 'VALIDATION');
  const style = { code, product: headerValue(['ITEM', 'PRODUCT']) || null, buyer: headerValue(['CUSTOMER', 'BUYER']) || null };

  /* rows: the header may span two rows (merged cells), so start after any repeat of it */
  let start = hr + 1;
  while (start <= ws.rowCount && norm(text(ws, start, col.OPERATION!)) === 'OPERATION') start++;

  const rows: SheetRow[] = [];
  let section: string | null = null;
  let headingCategory: OperationCategory | null = null;
  for (let r = start; r <= ws.rowCount; r++) {
    const rawName = text(ws, r, col.OPERATION!);
    const key = norm(rawName);
    if (key === 'MACHINESMV' || key === 'TOTALSMV') break;
    const opNo = text(ws, r, opCol) || null;
    const machineText = text(ws, r, col.MCTYPE!);
    const mc = num(ws, r, mcSmvCol);
    const hl = hlpSmvCol ? num(ws, r, hlpSmvCol) : null;
    const smv = mc == null && hl == null ? null : Math.round(((mc ?? 0) + (hl ?? 0)) * 10_000) / 10_000;

    if (!rawName && !opNo && !machineText) continue;
    if (key.startsWith('TOTAL')) continue;
    if (!opNo && !machineText && smv == null) {
      // a heading
      if (key in CATEGORY_HEADINGS) {
        headingCategory = CATEGORY_HEADINGS[key]!;
        section = null;
      } else {
        section = cleanName(rawName).replace(/×\d+$/, '').trim().slice(0, 40) || null;
      }
      continue;
    }
    rows.push({
      rowNo: r,
      opNo,
      rawName,
      name: cleanName(rawName).slice(0, 160),
      section,
      headingCategory,
      machineText,
      machineCol: col.MCTYPE!,
      opNoCol: opCol,
      smvCol: mcSmvCol,
      smv,
      ...(workAidCol ? { workAid: text(ws, r, workAidCol).slice(0, 120) || null } : {}),
    });
  }
  if (!rows.length) throw new HttpError(400, 'No operations found under the OB GSD header.', 'VALIDATION');
  return { sheetName: ws.name, style, rows, headcount: findHeadcount(ws, hr) };
}

/** "MO + HLP | 11 | 1" in the footer: the first two numbers right of the label are operators and helpers. */
const HEADCOUNT_LABEL = /^MOS?\+HE?LP?(ER)?S?$/;
function findHeadcount(ws: ExcelJS.Worksheet, headerRow: number): BulletinSheet['headcount'] {
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    for (let c = 1; c <= Math.min(ws.columnCount, 40); c++) {
      if (!HEADCOUNT_LABEL.test(norm(text(ws, r, c)))) continue;
      const found: number[] = [];
      for (let k = c + 1; k <= c + 6 && found.length < 2; k++) {
        const n = num(ws, r, k);
        if (n != null) found.push(n);
      }
      const whole = (n: number | undefined) => (n != null && Number.isInteger(n) && n >= 0 && n <= 999 ? n : null);
      const operators = whole(found[0]);
      const helpers = whole(found[1]);
      if (operators == null && helpers == null) return null;
      return { operators, helpers, where: `Sheet '${ws.name}' · ${cellRef(r, c)}` };
    }
  }
  return null;
}

/* ---------------- plan ---------------- */

function categoryOf(opNo: string | null, machineCode: string | null, heading: OperationCategory | null): OperationCategory {
  const op = (opNo ?? '').toUpperCase();
  if (/^Q/.test(op) || machineCode === 'QC') return 'QC';
  if (/^H/.test(op) || machineCode === 'HL') return 'HELPER';
  return heading ?? 'SEWING';
}

/** pending: waits for a decision (no op number yet). */
/** Helper and QC work is done at a table, not a machine. */
export const needsMachine = (c: OperationCategory) => c !== 'HELPER' && c !== 'QC';

export type RowAction = 'create' | 'update' | 'same' | 'skip' | 'pending';

export interface PlanRow {
  rowNo: number;
  seq: number | null;
  /** Added at the end of an arranged sequence: the user places it in the sequence editor. */
  unplaced: boolean;
  opNo: string | null;
  name: string;
  category: OperationCategory;
  section: string | null;
  machineText: string;
  machineCode: string | null;
  machine: { id: number; code: string } | null;
  smv: number | null;
  /** Undefined when the sheet has no WORK AIDS column: the operation keeps its work aid. */
  workAid?: string | null;
  action: RowAction;
  changes: string[];
  /** OBD: counts in the line SMV and MAN LVL. */
  inLineSmv: boolean;
  reqEmployees: number | null;
  reqMachines: number | null;
  target100: number | null;
  manLevel: number | null;
  balanceLevel: number | null;
}

export type BulletinPlan = Awaited<ReturnType<typeof planBulletin>>;

/**
 * Sewing operations, and helper operations listed between them (H2 "Neck edge piping cut" in the workbook), count
 * in the line SMV. Rows under a HELPER / QC / FINISHING heading (iron, QC tables, packing) do not.
 */
const inLine = (category: OperationCategory, heading: OperationCategory | null) => heading == null && (category === 'SEWING' || category === 'HELPER');

/** Headcount typed on the import page; overrides the workbook's "MO + HLP". */
export type HeadcountOverride = Partial<Headcount>;

export async function planBulletin(sheet: BulletinSheet, decisions: Decisions, typed: HeadcountOverride = {}) {
  const where = (r: number, c: number) => `Sheet '${sheet.sheetName}' · ${cellRef(r, c)}`;
  const [factories, machines, style] = await Promise.all([
    prisma.factory.findMany({ where: { deletedAt: null }, select: { code: true } }),
    prisma.machineType.findMany({ where: { deletedAt: null }, select: { id: true, code: true, isActive: true } }),
    prisma.style.findUnique({
      where: { code: sheet.style.code },
      select: {
        id: true,
        product: true,
        buyer: true,
        deletedAt: true,
        sequenceConfirmedAt: true,
        sequenceConfirmedBy: { select: { username: true } },
        plannedOperators: true,
        plannedHelpers: true,
        operations: {
          select: {
            id: true,
            opNo: true,
            seq: true,
            unplaced: true,
            name: true,
            section: true,
            category: true,
            machineTypeId: true,
            smv: true,
            deletedAt: true,
            inLineSmv: true,
            reqEmployees: true,
            reqMachines: true,
            workAid: true,
          },
        },
      },
    }),
  ]);
  const factoryCodes = new Set(factories.map((f) => codeKey(f.code)));
  const machineByKey = new Map(machines.filter((m) => m.isActive).map((m) => [codeKey(m.code), m]));
  const existing = new Map((style?.operations ?? []).map((o) => [o.opNo.toUpperCase(), o]));

  const issues: Issue[] = [];
  /** fresh: ignore any stored decision (it is no longer acceptable). */
  const raise = (i: Omit<Issue, 'decision'>, fresh = false) => {
    const issue = fresh ? { ...i, decision: null } : withDecision(i, decisions);
    issues.push(issue);
    return issue;
  };

  const sheetOps = new Map<string, number>();
  for (const r of sheet.rows) if (r.opNo && !sheetOps.has(r.opNo.toUpperCase())) sheetOps.set(r.opNo.toUpperCase(), r.rowNo);

  const rows: PlanRow[] = [];
  const used = new Set<string>();
  let seq = 0;
  // Once a person has arranged the sequence, the workbook's row order no longer sets it: existing operations keep
  // their position and new ones are added at the end, waiting to be placed.
  const keepOrder = Boolean(style && !style.deletedAt && style.sequenceConfirmedAt);
  let nextNew = Math.max(0, ...(style?.operations ?? []).filter((o) => !o.deletedAt).map((o) => o.seq));
  let newCount = 0;
  for (const r of sheet.rows) {
    let skip = false;
    let opNo = r.opNo;

    /* op number: missing or invalid -> the user types one, which must not clash with another row's number */
    if (!opNo || opNo.length > 20 || !KEY_RE.test(opNo)) {
      const base = {
        id: `r${r.rowNo}:opno`,
        kind: 'NO_OP_NO' as const,
        severity: 'error' as const,
        where: where(r.rowNo, r.opNoCol),
        text: opNo
          ? `Op number "${opNo}" of "${r.name}" is not valid (letters, numbers and . _ + - only, up to 20). Type a valid one.`
          : `"${r.name}" has no op number. Type one to import it.`,
        options: ['value', 'skip', 'fix'] as Issue['options'],
      };
      const typed = withDecision(base, decisions);
      const clash = typed.decision === 'value' && typed.value ? sheetOps.get(typed.value.toUpperCase()) : undefined;
      const i = clash
        ? raise({ ...base, text: `${base.text} Op number ${typed.value} is already used in row ${clash}: type another.` }, true)
        : raise(base);
      opNo = i.decision === 'value' && i.value ? i.value : null;
      if (i.decision === 'skip') skip = true;
    }
    if (!skip && opNo && used.has(opNo.toUpperCase())) {
      const i = raise({
        id: `r${r.rowNo}:dup`,
        kind: 'DUP_OP_NO',
        severity: 'error',
        where: where(r.rowNo, r.opNoCol),
        text: `Op number ${opNo} ("${r.name}") is used by an earlier row.`,
        options: ['skip', 'fix'],
      });
      if (i.decision === 'skip') skip = true;
    }

    /* machine: helper and QC operations have none, so an empty or unknown one is not a problem for them */
    const machineCode = r.machineText ? machineCodeOf(r.machineText, factoryCodes) : null;
    const category = categoryOf(opNo, machineCode, r.headingCategory);
    const known = machineCode ? machineByKey.get(machineCode) : undefined;
    const current = opNo ? existing.get(opNo.toUpperCase()) : undefined;
    let machine = known ? { id: known.id, code: known.code } : null;
    if (!known && needsMachine(category)) {
      const keepsOld = current && !current.deletedAt && current.machineTypeId != null;
      const i = raise({
        id: `r${r.rowNo}:machine`,
        kind: 'UNKNOWN_MACHINE',
        severity: 'error',
        where: where(r.rowNo, r.machineCol),
        text: r.machineText
          ? `"${r.machineText}" → machine "${machineCode}" is not in Machine types (op ${opNo ?? '?'} · ${r.name}).` +
            (keepsOld ? ' Leaving it blank keeps the machine the operation has now.' : '')
          : `Op ${opNo ?? '?'} · ${r.name} has no machine type.`,
        options: ['blank', 'skip', 'fix'],
      });
      if (i.decision === 'skip') skip = true;
      if (keepsOld) {
        const m = machines.find((x) => x.id === current!.machineTypeId);
        machine = m ? { id: m.id, code: m.code } : null;
      }
    }

    /* SMV */
    if (r.smv == null || r.smv <= 0 || r.smv > 60) {
      const i = raise({
        id: `r${r.rowNo}:smv`,
        kind: 'NO_SMV',
        severity: 'error',
        where: where(r.rowNo, r.smvCol),
        text: r.smv == null || r.smv <= 0 ? `Op ${opNo ?? '?'} · ${r.name} has no SMV.` : `Op ${opNo ?? '?'} · ${r.name}: SMV ${r.smv} is more than 60 minutes.`,
        options: ['skip', 'fix'],
      });
      if (i.decision === 'skip') skip = true;
    }

    const base = {
      rowNo: r.rowNo,
      opNo,
      name: r.name,
      category,
      section: r.section,
      machineText: r.machineText,
      machineCode,
      machine,
      smv: r.smv,
      ...('workAid' in r ? { workAid: r.workAid ?? null } : {}),
      inLineSmv: inLine(category, r.headingCategory),
      reqEmployees: null,
      reqMachines: null,
      target100: null,
      manLevel: null,
      balanceLevel: null,
    };
    if (skip || !opNo) {
      rows.push({ ...base, seq: null, unplaced: false, action: skip ? 'skip' : 'pending', changes: [] });
      continue;
    }
    used.add(opNo.toUpperCase());
    seq++;
    const live = current && !current.deletedAt ? current : null;
    let position = seq;
    let unplaced = false;
    if (keepOrder) {
      if (live) {
        position = live.seq;
        unplaced = live.unplaced;
      } else {
        position = ++nextNew;
        unplaced = true;
        newCount++;
      }
    }

    let action: RowAction = 'create';
    const changes: string[] = [];
    if (current && !current.deletedAt) {
      if (current.name !== r.name) changes.push('name');
      if (current.seq !== position) changes.push('sequence');
      if ((current.section ?? null) !== r.section) changes.push('section');
      if (current.category !== category) changes.push('category');
      if ((current.machineTypeId ?? null) !== (machine?.id ?? null)) changes.push('machine');
      if ('workAid' in r && (current.workAid ?? null) !== (r.workAid ?? null)) changes.push('work aid');
      if (r.smv != null && Number(current.smv) !== r.smv) changes.push(`SMV ${Number(current.smv)} → ${r.smv}`);
      if (current.inLineSmv !== base.inLineSmv) changes.push(base.inLineSmv ? 'now counts in line SMV' : 'no longer counts in line SMV');
      action = changes.length ? 'update' : 'same';
    }
    rows.push({ ...base, seq: position, unplaced, action, changes });
  }

  /* OBD: headcount, MAN LVL, and the suggested REQ EMP / REQ MC's */
  const obd = planObd(rows, sheet, typed, style, raise);
  for (const r of rows) if (r.action === 'same' && r.changes.length) r.action = 'update';

  /* operations in the app that the workbook no longer has */
  const missing = (style?.operations ?? []).filter((o) => !o.deletedAt && !used.has(o.opNo.toUpperCase()));
  const toRemove: number[] = [];
  for (const o of missing) {
    const i = raise({
      id: `op:${o.opNo}:missing`,
      kind: 'MISSING_IN_SHEET',
      severity: 'warning',
      where: `Style ${sheet.style.code} · op ${o.opNo}`,
      text: `Op ${o.opNo} · ${o.name} is in the app but not in this workbook.`,
      options: ['remove', 'keep'],
    });
    if (i.decision === 'remove') toRemove.push(o.id);
  }

  const notes: string[] = [];
  if (!style) notes.push(`Style ${sheet.style.code} is new: it will be created${sheet.style.product ? ` (${sheet.style.product}${sheet.style.buyer ? `, ${sheet.style.buyer}` : ''})` : ''}.`);
  else if (style.deletedAt) notes.push(`Style ${sheet.style.code} was deleted in the app: it will be restored.`);
  if (keepOrder) {
    notes.push(
      `The sequence of style ${sheet.style.code} was arranged by ${style!.sequenceConfirmedBy?.username ?? 'an IE user'}: it is kept.` +
        (newCount ? ` ${newCount} new operation${newCount === 1 ? ' is' : 's are'} added at the end; place ${newCount === 1 ? 'it' : 'them'} in the sequence editor.` : ''),
    );
  } else if (style && !style.deletedAt && (style.operations ?? []).some((o) => !o.deletedAt)) {
    notes.push('The sequence follows the workbook row order. Arrange and confirm it in the sequence editor once saved.');
  }
  const nameChanged = sheet.rows.filter((r) => r.name !== r.rawName.replace(/\s+/g, ' ').trim()).length;
  if (nameChanged) notes.push(`${nameChanged} operation names had a GSD reference after " - "; only the part before it is stored.`);
  const nonSewing = rows.filter((r) => r.action !== 'skip' && r.action !== 'pending' && r.category !== 'SEWING');
  if (nonSewing.length) notes.push(`${nonSewing.length} helper / QC / finishing operations are stored but not used for balancing.`);
  notes.push(...obd.notes);

  const kept = rows.filter((r) => r.action !== 'skip' && r.action !== 'pending');
  const summary = {
    label: `Style ${sheet.style.code}`,
    sheet: sheet.sheetName,
    style: { ...sheet.style, exists: Boolean(style && !style.deletedAt) },
    rows: rows.length,
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    counts: {
      create: kept.filter((r) => r.action === 'create').length,
      update: kept.filter((r) => r.action === 'update').length,
      same: kept.filter((r) => r.action === 'same').length,
      skip: rows.filter((r) => r.action === 'skip').length,
      pending: rows.filter((r) => r.action === 'pending').length,
      remove: toRemove.length,
      noMachine: kept.filter((r) => !r.machine && needsMachine(r.category)).length,
      sewingSmv: Math.round(kept.filter((r) => r.category === 'SEWING').reduce((t, r) => t + (r.smv ?? 0), 0) * 10_000) / 10_000,
    },
    obd: obd.summary,
    notes,
    preview: rows,
  };
  return { summary, issues, rows, toRemove, style: sheet.style, existingStyle: style, keepOrder, newCount, headcount: obd.headcount };
}

type ExistingStyle = {
  plannedOperators: number | null;
  plannedHelpers: number | null;
  operations: { opNo: string; smv: Prisma.Decimal; deletedAt: Date | null; inLineSmv: boolean; reqEmployees: Prisma.Decimal | null; reqMachines: number | null }[];
} | null;

/**
 * Fills the OBD figures of the rows to be saved.
 *
 * Headcount: typed on the import page, else the OB GSD "MO + HLP" cells, else what the style already has.
 * REQ EMP / REQ MC's: suggested from MAN LVL. On a re-import with the same headcount and the same in-line SMVs the
 * values already in the app are kept, so the IE's own changes survive; otherwise every row gets the new suggestion.
 */
function planObd(rows: PlanRow[], sheet: BulletinSheet, typed: HeadcountOverride, style: ExistingStyle, raise: (i: Omit<Issue, 'decision'>) => Issue) {
  const notes: string[] = [];
  const stored = style && (style.plannedOperators != null || style.plannedHelpers != null) ? { operators: style.plannedOperators, helpers: style.plannedHelpers } : null;
  const isTyped = typed.operators != null || typed.helpers != null;
  const headcount: Headcount | null = isTyped
    ? { operators: typed.operators ?? null, helpers: typed.helpers ?? null }
    : sheet.headcount
      ? { operators: sheet.headcount.operators, helpers: sheet.headcount.helpers }
      : stored;
  const source = isTyped ? 'typed' : sheet.headcount ? 'sheet' : stored ? 'style' : null;
  const heads = headcount ? headcountOf(headcount.operators, headcount.helpers) : null;

  const kept = rows.filter((r) => r.action !== 'skip' && r.action !== 'pending' && r.smv != null);
  const line = kept.filter((r) => r.inLineSmv);
  const lineSmv = lineSmvOf(line.map((r) => ({ smv: r.smv!, inLineSmv: true })));
  const pitch = pitchTime(lineSmv, heads);

  if (!heads) {
    raise({
      id: 'headcount',
      kind: 'NO_HEADCOUNT',
      severity: 'error',
      where: 'Import settings',
      text:
        `Enter the planned headcount (machine operators and helpers) above. MAN LVL, REQ EMP and REQ MC's are worked out from it` +
        (sheet.headcount ? '.' : ', and the OB GSD has no "MO + HLP" cells.'),
      options: [],
    });
  }

  const live = new Map((style?.operations ?? []).filter((o) => !o.deletedAt).map((o) => [o.opNo.toUpperCase(), o]));
  const oldLine = [...live.values()].filter((o) => o.inLineSmv);
  const sameInputs =
    style != null &&
    heads === headcountOf(style.plannedOperators, style.plannedHelpers) &&
    oldLine.length === line.length &&
    line.every((r) => {
      const o = live.get(r.opNo!.toUpperCase());
      return o?.inLineSmv && Number(o.smv) === r.smv && o.reqEmployees != null;
    });

  const suggested = pitch ? suggestReqEmployees(line.map((r) => r.smv! / pitch), heads!) : [];
  const fmtN = (n: number | null) => (n == null ? '—' : String(n));
  for (const r of kept) {
    const o = live.get(r.opNo!.toUpperCase());
    const oldEmp = o?.reqEmployees == null ? null : Number(o.reqEmployees);
    const oldMc = o?.reqMachines ?? null;
    const i = line.indexOf(r);
    if (i >= 0 && pitch && !sameInputs) {
      r.reqEmployees = suggested[i]!;
      r.reqMachines = suggestReqMachines(r.reqEmployees);
    } else {
      // Off-line rows (iron, QC tables) and unchanged bulletins keep what the IE entered.
      r.reqEmployees = oldEmp;
      r.reqMachines = oldMc;
    }
    Object.assign(r, figures({ smv: r.smv!, inLineSmv: r.inLineSmv, reqEmployees: r.reqEmployees }, pitch));
    if (o && oldEmp !== r.reqEmployees) r.changes.push(`REQ EMP ${fmtN(oldEmp)} → ${fmtN(r.reqEmployees)}`);
    if (o && oldMc !== r.reqMachines) r.changes.push(`REQ MC's ${fmtN(oldMc)} → ${fmtN(r.reqMachines)}`);
  }

  if (heads && pitch) {
    const from = { typed: 'typed on this page', sheet: `from ${sheet.headcount?.where ?? 'the OB GSD'}`, style: 'already set on the style' }[source!];
    notes.push(
      `Planned headcount ${headcount!.operators ?? 0} operators + ${headcount!.helpers ?? 0} helpers (${from}): pitch time ${round(pitch, 4)} min ` +
        `= line SMV ${lineSmv} ÷ ${heads}.`,
    );
    notes.push(
      sameInputs
        ? "Headcount and line SMVs are unchanged, so the REQ EMP and REQ MC's already in the app are kept."
        : `REQ EMP is suggested from MAN LVL in half-person steps adding up to ${heads}, and REQ MC's as REQ EMP rounded up. Change them on the Operations page if needed.`,
    );
  }
  const offLine = kept.filter((r) => !r.inLineSmv && r.reqEmployees == null).length;
  if (offLine) notes.push(`${offLine} helper / QC / finishing row${offLine === 1 ? ' has' : 's have'} no REQ EMP: enter ${offLine === 1 ? 'it' : 'them'} on the Operations page.`);

  return {
    headcount: heads ? headcount : null,
    notes,
    summary: {
      operators: headcount?.operators ?? null,
      helpers: headcount?.helpers ?? null,
      source,
      sheetHeadcount: sheet.headcount ? { operators: sheet.headcount.operators, helpers: sheet.headcount.helpers } : null,
      lineSmv,
      pitch: pitch == null ? null : round(pitch, 6),
      reqEmployees: round(kept.reduce((t, r) => t + (r.reqEmployees ?? 0), 0), 2),
      reqMachines: kept.reduce((t, r) => t + (r.reqMachines ?? 0), 0),
    },
  };
}

/* ---------------- apply ---------------- */

export async function applyBulletin(plan: BulletinPlan) {
  return prisma.$transaction(async (tx) => {
    const s = plan.existingStyle;
    const heads = plan.headcount ? { plannedOperators: plan.headcount.operators, plannedHelpers: plan.headcount.helpers } : {};
    const style = s
      ? await tx.style.update({
          where: { id: s.id },
          data: { deletedAt: null, product: s.product ?? plan.style.product, buyer: s.buyer ?? plan.style.buyer, ...heads },
        })
      : await tx.style.create({ data: { code: plan.style.code, product: plan.style.product, buyer: plan.style.buyer, ...heads } });

    const current = new Map((s?.operations ?? []).map((o) => [o.opNo.toUpperCase(), o]));
    let created = 0;
    let updated = 0;
    for (const r of plan.rows) {
      if (r.action === 'skip' || r.action === 'pending' || r.action === 'same' || !r.opNo || r.seq == null || r.smv == null) continue;
      const data = {
        seq: r.seq,
        unplaced: r.unplaced,
        name: r.name,
        section: r.section,
        category: r.category,
        machineTypeId: r.machine?.id ?? null,
        smv: r.smv,
        ...(r.workAid !== undefined ? { workAid: r.workAid } : {}),
        inLineSmv: r.inLineSmv,
        reqEmployees: r.reqEmployees,
        reqMachines: r.reqMachines,
        deletedAt: null,
      };
      const old = current.get(r.opNo.toUpperCase());
      if (old) {
        await tx.operation.update({ where: { id: old.id }, data });
        if (old.deletedAt) created++;
        else updated++;
      } else {
        await tx.operation.create({ data: { ...data, styleId: style.id, opNo: r.opNo } });
        created++;
      }
    }
    // New operations in an arranged sequence must be placed by hand, so it is no longer confirmed.
    if (plan.keepOrder && created > 0) {
      await tx.style.update({ where: { id: style.id }, data: { sequenceConfirmedAt: null, sequenceConfirmedById: null } });
    }
    if (plan.toRemove.length) {
      await tx.operation.updateMany({ where: { id: { in: plan.toRemove } }, data: { deletedAt: new Date() } });
    }
    return {
      styleId: style.id,
      styleCode: style.code,
      styleCreated: !s,
      created,
      updated,
      removed: plan.toRemove.length,
      skipped: plan.rows.filter((r) => r.action === 'skip').length,
      noMachine: plan.rows.filter((r) => r.action !== 'skip' && r.action !== 'pending' && !r.machine && needsMachine(r.category)).length,
    };
  }, { timeout: 30_000 });
}

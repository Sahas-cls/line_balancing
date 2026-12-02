/**
 * Skill-matrix Excel import (the factory's "SKILL MATRIX - LINE xx" sheet).
 *
 * The layout is found from header text, not fixed cells:
 *   header row:  "EMP No" | "Name" | "Calling Name" | … | "Machine's Skill Assessment" | "A GRADE OPERATIONS" | …
 *   +1 row:      "MO's Grade" … and, for operation columns, the machine (SNLS, OL…)
 *   +2 row:      the column label: machine (SNLS) or operation ("Zipper att/Collor att close")
 *   data rows:   until a row that says TOTAL
 * The count columns ("Machines Handling Ability"…) are ignored: the app calculates them.
 *
 * planImport() works out everything without writing (the preview); applyImport() writes it.
 */
import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/errors.js';
import { KEY_RE } from '../master/fields.js';
import { GRADES } from '../master/resources/operators.js';
import { machineColumnWhere, operationColumnWhere } from './columns.js';

type Level = 1 | 2 | 3 | 4;
export type Resolution = number | 'create' | 'ignore';

interface SheetColumn {
  key: string;
  kind: 'machine' | 'operation';
  gradeCode: string | null;
  label: string;
  machineHint: string | null;
  col: number;
}

interface SheetRow {
  rowNo: number;
  epf: string;
  name: string;
  callingName: string;
  grade: string | null;
  trainee: boolean;
  levels: Map<string, Level | null>;
}

interface Change {
  epf: string;
  operatorName: string;
  key: string;
  column: string;
  from: number | null;
  to: number | null;
}

/* ---------------- cell helpers ---------------- */

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9+]/g, '');

function plain(v: ExcelJS.CellValue): string | number | null {
  if (v == null) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return plain((v.result ?? null) as ExcelJS.CellValue);
    if ('text' in v) return String(v.text);
    if ('error' in v) return null;
  }
  return String(v);
}

const text = (ws: ExcelJS.Worksheet, row: number, col: number) => {
  const v = plain(ws.getCell(row, col).value);
  return v == null ? '' : String(v).replace(/\s+/g, ' ').trim();
};

function colLetter(n: number) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/* ---------------- parse ---------------- */

async function parseSheet(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new HttpError(400, 'This file could not be read. Save it as an Excel workbook (.xlsx) and try again.', 'VALIDATION');
  }

  const warnings: string[] = [];
  let ws: ExcelJS.Worksheet | undefined;
  let hr = 0;
  let epfCol = 0;
  find: for (const sheet of wb.worksheets) {
    for (let r = 1; r <= Math.min(sheet.rowCount, 40); r++) {
      for (let c = 1; c <= Math.min(sheet.columnCount, 30); c++) {
        if (['EMPNO', 'EPF', 'EPFNO', 'EMPNUMBER'].includes(norm(text(sheet, r, c)))) {
          ws = sheet;
          hr = r;
          epfCol = c;
          break find;
        }
      }
    }
  }
  if (!ws) throw new HttpError(400, 'No "EMP No" header found. Is this a skill-matrix sheet?', 'VALIDATION');

  const lastCol = ws.columnCount;
  const findCol = (rows: number[], names: string[]) => {
    for (const r of rows) for (let c = 1; c <= lastCol; c++) if (names.includes(norm(text(ws!, r, c)))) return c;
    return 0;
  };
  const nameCol = findCol([hr], ['NAME', 'OPERATORNAME', 'EMPNAME']);
  const callCol = findCol([hr], ['CALLINGNAME', 'CALLNAME']);
  const gradeCol = findCol([hr, hr + 1, hr + 2], ['MOSGRADE', 'MOGRADE', 'GRADE', 'OPERATORGRADE']);
  if (!nameCol) warnings.push('No "Name" column found. New operators will get their EPF as name.');

  const columns: SheetColumn[] = [];
  const seen = new Set<string>();
  for (let c = 1; c <= lastCol; c++) {
    const group = norm(text(ws, hr, c));
    const gradeMatch = /^([A-Z0-9+]{1,5})GRADEOPERATIONS?$/.exec(group);
    const isMachine = group.includes('MACHINE') && group.includes('SKILL');
    if (!gradeMatch && !isMachine) continue;
    const label = text(ws, hr + 2, c);
    if (!label) continue;
    const kind = isMachine ? 'machine' : 'operation';
    const gradeCode = gradeMatch ? gradeMatch[1]! : null;
    const key = kind === 'machine' ? `m:${norm(label)}` : `o:${gradeCode}:${norm(label)}`;
    if (seen.has(key)) {
      warnings.push(`Column ${colLetter(c)} "${label}" appears twice; only the first one is imported.`);
      continue;
    }
    seen.add(key);
    columns.push({ key, kind, gradeCode, label, machineHint: kind === 'operation' ? text(ws, hr + 1, c) || null : null, col: c });
  }
  if (!columns.length) throw new HttpError(400, 'No skill columns found (expected "Machine\'s Skill Assessment" and "A GRADE OPERATIONS" headers).', 'VALIDATION');

  const rows: SheetRow[] = [];
  const epfs = new Set<string>();
  for (let r = hr + 3; r <= ws.rowCount; r++) {
    const head = [1, 2, 3, epfCol].map((c) => norm(text(ws, r, c))).join(' ');
    if (head.includes('TOTAL')) break;
    const rawEpf = plain(ws.getCell(r, epfCol).value);
    if (rawEpf == null || rawEpf === '') continue;
    const epf = typeof rawEpf === 'number' ? String(Math.trunc(rawEpf)) : String(rawEpf).trim();
    if (!epf) continue;
    if (epf.length > 20 || !KEY_RE.test(epf)) {
      warnings.push(`Row ${r}: EPF "${epf}" is not valid; row skipped.`);
      continue;
    }
    if (epfs.has(epf)) {
      warnings.push(`Row ${r}: EPF ${epf} appears twice; the later row is skipped.`);
      continue;
    }
    epfs.add(epf);

    const name = (nameCol ? text(ws, r, nameCol) : '') || epf;
    const rawGrade = gradeCol ? norm(text(ws, r, gradeCol)) : '';
    let grade: string | null = null;
    let trainee = false;
    if (rawGrade === 'TMO' || rawGrade === 'TRAINEE') {
      trainee = true;
      grade = 'D';
    } else if ((GRADES as readonly string[]).includes(rawGrade)) grade = rawGrade;
    else if (rawGrade) warnings.push(`Row ${r} (EPF ${epf}): grade "${text(ws, r, gradeCol)}" is not A+, A, B, C, D or TMO; grade left unchanged.`);

    const levels = new Map<string, Level | null>();
    for (const col of columns) {
      const v = plain(ws.getCell(r, col.col).value);
      if (v == null || String(v).trim() === '') {
        levels.set(col.key, null);
        continue;
      }
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= 4) levels.set(col.key, n as Level);
      else {
        levels.set(col.key, null);
        warnings.push(`Row ${r} (EPF ${epf}), ${colLetter(col.col)} "${col.label}": "${v}" is not 1–4; left blank.`);
      }
    }
    rows.push({ rowNo: r, epf, name, callingName: callCol ? text(ws, r, callCol) : '', grade, trainee, levels });
  }
  if (!rows.length) throw new HttpError(400, 'No operator rows found under the header.', 'VALIDATION');

  return { sheetName: ws.name, columns, rows, warnings };
}

/* ---------------- plan ---------------- */

const machineCode = (label: string) => label.toUpperCase().replace(/[^A-Z0-9._+-]/g, '').slice(0, 20);
/** Calling name for a new operator when the sheet has none: the surname ("MS. B.P.D.H. DAYARATHNA" -> "DAYARATHNA"). */
const fallbackCallingName = (name: string) => (name.split(/[\s.]+/).filter(Boolean).pop() ?? name).slice(0, 70);

export type ImportPlan = Awaited<ReturnType<typeof planImport>>;

export async function planImport(buffer: Buffer, line: { id: number; code: string }, columnMap: Record<string, Resolution>) {
  const sheet = await parseSheet(buffer);
  const warnings = [...sheet.warnings];

  const [machines, operations, grades, existing] = await Promise.all([
    prisma.machineType.findMany({ where: machineColumnWhere, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    prisma.skillOperation.findMany({
      where: operationColumnWhere,
      select: { id: true, name: true, grade: { select: { code: true } } },
      orderBy: [{ grade: { sortOrder: 'asc' } }, { sortOrder: 'asc' }],
    }),
    prisma.operationGrade.findMany({ where: { deletedAt: null }, select: { id: true, code: true } }),
    prisma.operator.findMany({
      where: { epf: { in: sheet.rows.map((r) => r.epf) } },
      select: { id: true, epf: true, name: true, grade: true, kind: true, lineId: true, deletedAt: true, line: { select: { code: true } } },
    }),
  ]);

  /* columns: match by normalised code/name, then apply the user's mapping */
  const columns = sheet.columns.map((c) => {
    const match =
      c.kind === 'machine'
        ? machines.find((m) => norm(m.code) === norm(c.label) || norm(m.name) === norm(c.label))
        : operations.find((o) => o.grade.code === c.gradeCode && norm(o.name) === norm(c.label));
    const matchLabel = match ? ('code' in match ? `${match.code} · ${match.name}` : `${match.grade.code} · ${match.name}`) : null;
    let resolution: Resolution = columnMap[c.key] ?? (match ? match.id : 'create');
    if (typeof resolution === 'number') {
      const valid = c.kind === 'machine' ? machines.some((m) => m.id === resolution) : operations.some((o) => o.id === resolution);
      if (!valid) {
        warnings.push(`Column "${c.label}" was mapped to a record that is no longer a skill column; it will be skipped.`);
        resolution = 'ignore';
      }
    }
    return { ...c, match: match ? { id: match.id, label: matchLabel! } : null, resolution };
  });

  /* operators */
  const byEpf = new Map(existing.map((o) => [o.epf, o]));
  const newOperators: { epf: string; name: string; callingName: string; grade: string; kind: 'ROSTER' | 'TRAINEE' }[] = [];
  const operatorUpdates: { id: number; epf: string; name: string; grade: string; kind: 'ROSTER' | 'TRAINEE' | 'FLOATER'; from: string; to: string }[] = [];
  const skipped = new Set<string>();
  for (const r of sheet.rows) {
    const o = byEpf.get(r.epf);
    if (o?.deletedAt) {
      warnings.push(`EPF ${r.epf} (${o.name}) was deleted in the app; restore the operator first. Row skipped.`);
      skipped.add(r.epf);
      continue;
    }
    if (!o) {
      let callingName = r.callingName.slice(0, 70);
      if (!callingName) {
        callingName = fallbackCallingName(r.name);
        warnings.push(`EPF ${r.epf}: no calling name in the sheet; "${callingName}" is used. You can change it on the Operators page.`);
      }
      newOperators.push({ epf: r.epf, name: r.name.slice(0, 120), callingName, grade: r.grade ?? 'D', kind: r.trainee ? 'TRAINEE' : 'ROSTER' });
      continue;
    }
    if (o.lineId !== line.id) warnings.push(`EPF ${r.epf} (${o.name}) is on line ${o.line.code}, not ${line.code}. Ratings are imported; the line is not changed.`);
    const grade = r.grade ?? o.grade;
    const kind = r.trainee ? 'TRAINEE' : o.kind;
    if (grade !== o.grade || kind !== o.kind) {
      const show = (g: string, k: string) => (k === 'TRAINEE' ? `${g} (trainee)` : g);
      operatorUpdates.push({ id: o.id, epf: o.epf, name: o.name, grade, kind, from: show(o.grade, o.kind), to: show(grade, kind) });
    }
  }

  /* rating changes against what is stored now */
  const rows = sheet.rows.filter((r) => !skipped.has(r.epf));
  const changes = await diffRatings(rows, columns, (epf) => byEpf.get(epf)?.id ?? null);

  const preview = {
    sheet: sheet.sheetName,
    line: line.code,
    operatorCount: rows.length,
    columns: columns.map(({ key, kind, gradeCode, label, machineHint, match, resolution }) => ({ key, kind, gradeCode, label, machineHint, match, resolution })),
    targets: {
      machines: machines.map((m) => ({ id: m.id, label: `${m.code} · ${m.name}` })),
      operations: operations.map((o) => ({ id: o.id, gradeCode: o.grade.code, label: o.name })),
    },
    newOperators,
    operatorUpdates: operatorUpdates.map(({ epf, name, from, to }) => ({ epf, name, from, to })),
    changes: {
      total: changes.length,
      added: changes.filter((c) => c.from == null).length,
      updated: changes.filter((c) => c.from != null && c.to != null).length,
      removed: changes.filter((c) => c.to == null).length,
      sample: changes.slice(0, 300),
    },
    warnings,
  };
  return { preview, rows, columns, newOperators, operatorUpdates, grades };
}

/**
 * Cell-by-cell difference between the sheet and the database for the columns being imported.
 * `idOf` gives the column's record id (null for a column that does not exist yet: everything in it is new).
 */
async function diffRatings(
  rows: SheetRow[],
  columns: { key: string; kind: 'machine' | 'operation'; label: string; gradeCode: string | null; resolution: Resolution }[],
  operatorIdOf: (epf: string) => number | null,
  idOf: (key: string) => number | null = (key) => {
    const r = columns.find((c) => c.key === key)?.resolution;
    return typeof r === 'number' ? r : null;
  },
): Promise<Change[]> {
  const active = columns.filter((c) => c.resolution !== 'ignore');
  const operatorIds = rows.map((r) => operatorIdOf(r.epf)).filter((id): id is number => id != null);
  const machineIds = active.filter((c) => c.kind === 'machine').map((c) => idOf(c.key)).filter((id): id is number => id != null);
  const operationIds = active.filter((c) => c.kind === 'operation').map((c) => idOf(c.key)).filter((id): id is number => id != null);

  const [ms, os] = await Promise.all([
    operatorIds.length && machineIds.length
      ? prisma.operatorMachineSkill.findMany({ where: { operatorId: { in: operatorIds }, machineTypeId: { in: machineIds } } })
      : [],
    operatorIds.length && operationIds.length
      ? prisma.operatorOperationSkill.findMany({ where: { operatorId: { in: operatorIds }, skillOperationId: { in: operationIds } } })
      : [],
  ]);
  const current = new Map<string, number>();
  for (const s of ms) current.set(`m${s.operatorId}:${s.machineTypeId}`, s.level);
  for (const s of os) current.set(`o${s.operatorId}:${s.skillOperationId}`, s.level);

  const out: Change[] = [];
  for (const r of rows) {
    const opId = operatorIdOf(r.epf);
    for (const c of active) {
      const id = idOf(c.key);
      const to = r.levels.get(c.key) ?? null;
      const from = opId != null && id != null ? (current.get(`${c.kind === 'machine' ? 'm' : 'o'}${opId}:${id}`) ?? null) : null;
      if (from !== to) {
        out.push({ epf: r.epf, operatorName: r.name, key: c.key, column: c.kind === 'machine' ? `Machine · ${c.label}` : `${c.gradeCode} grade · ${c.label}`, from, to });
      }
    }
  }
  return out;
}

/* ---------------- apply ---------------- */

export async function applyImport(plan: ImportPlan, line: { id: number }) {
  const columnIds = new Map<string, number>();
  let columnsCreated = 0;

  /* 1. columns marked "create" */
  const gradeId = new Map(plan.grades.map((g) => [g.code, g.id]));
  for (const c of plan.columns) {
    if (typeof c.resolution === 'number') {
      columnIds.set(c.key, c.resolution);
      continue;
    }
    if (c.resolution === 'ignore') continue;
    if (c.kind === 'machine') {
      const code = machineCode(c.label);
      if (!code) continue;
      const found = await prisma.machineType.findUnique({ where: { code } });
      const m = found
        ? await prisma.machineType.update({ where: { id: found.id }, data: { deletedAt: null, isActive: true, isManual: false } })
        : await prisma.machineType.create({ data: { code, name: c.label.slice(0, 120) } });
      columnIds.set(c.key, m.id);
    } else {
      const code = c.gradeCode!;
      let gid = gradeId.get(code);
      if (gid == null) {
        const g = await prisma.operationGrade.upsert({
          where: { code },
          create: { code, name: `${code} grade operations`, sortOrder: gradeId.size + 1 },
          update: { deletedAt: null, isActive: true },
        });
        gid = g.id;
        gradeId.set(code, gid);
      }
      const name = c.label.slice(0, 160);
      const order = plan.columns.filter((x) => x.kind === 'operation' && x.gradeCode === code).findIndex((x) => x.key === c.key) + 1;
      const s = await prisma.skillOperation.upsert({
        where: { gradeId_name: { gradeId: gid, name } },
        create: { gradeId: gid, name, sortOrder: order },
        update: { deletedAt: null, isActive: true },
      });
      columnIds.set(c.key, s.id);
    }
    columnsCreated++;
  }

  /* 2. operators */
  const operatorIds = new Map<string, number>();
  const known = await prisma.operator.findMany({
    where: { epf: { in: plan.rows.map((r) => r.epf) }, deletedAt: null },
    select: { id: true, epf: true },
  });
  for (const o of known) operatorIds.set(o.epf, o.id);
  for (const n of plan.newOperators) {
    if (operatorIds.has(n.epf)) continue;
    const o = await prisma.operator.create({ data: { ...n, lineId: line.id } });
    operatorIds.set(n.epf, o.id);
  }
  for (const u of plan.operatorUpdates) await prisma.operator.update({ where: { id: u.id }, data: { grade: u.grade, kind: u.kind } });

  /* 3. ratings + history */
  const changes = await diffRatings(
    plan.rows,
    plan.columns,
    (epf) => operatorIds.get(epf) ?? null,
    (key) => columnIds.get(key) ?? null,
  );
  const writes = [];
  const history = [];
  for (const ch of changes) {
    const operatorId = operatorIds.get(ch.epf)!;
    const id = columnIds.get(ch.key)!;
    const isMachine = ch.key.startsWith('m:');
    if (isMachine) {
      const key = { operatorId, machineTypeId: id };
      writes.push(
        ch.to == null
          ? prisma.operatorMachineSkill.delete({ where: { operatorId_machineTypeId: key } })
          : prisma.operatorMachineSkill.upsert({ where: { operatorId_machineTypeId: key }, create: { ...key, level: ch.to }, update: { level: ch.to } }),
      );
      history.push({ ...key, oldLevel: ch.from, newLevel: ch.to, source: 'IMPORT' as const });
    } else {
      const key = { operatorId, skillOperationId: id };
      writes.push(
        ch.to == null
          ? prisma.operatorOperationSkill.delete({ where: { operatorId_skillOperationId: key } })
          : prisma.operatorOperationSkill.upsert({ where: { operatorId_skillOperationId: key }, create: { ...key, level: ch.to }, update: { level: ch.to } }),
      );
      history.push({ ...key, oldLevel: ch.from, newLevel: ch.to, source: 'IMPORT' as const });
    }
  }
  for (let i = 0; i < writes.length; i += 200) await prisma.$transaction(writes.slice(i, i + 200));
  if (history.length) await prisma.skillRatingHistory.createMany({ data: history });

  return {
    columnsCreated,
    operatorsCreated: plan.newOperators.length,
    operatorsUpdated: plan.operatorUpdates.length,
    ratingsChanged: changes.length,
  };
}

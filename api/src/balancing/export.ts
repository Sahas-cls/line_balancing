/**
 * The IE workbook for one plan, laid out like "New Layout Format.xlsx":
 *
 *   OBD      operation breakdown: SMV, 100% TGT, MAN LVL, REQ EMP, REQ MC's, BLS LVL (formulas, as in the workbook)
 *   Summary  style summary: SMV, headcount, 100% and plan targets, ramp-up ladder, balancing level
 *   Layout   the two-sided line: station boxes in pairs (odd left, even right), the highest number at the top so
 *            work flows up the sheet, each box with machine, operator, op no, operation, SMV, ΣSMV, pcs/h, BLS LVL
 *
 * REQ EMP and REQ MC's on the OBD are what the plan allocates (people as a share of their time, stations doing the
 * operation), so BLS LVL shows how well the plan staffs each operation.
 */
import ExcelJS from 'exceljs';
import type { LineCtx, PlanDto } from './context.js';
import type { PlanEvaluation } from './evaluate.js';

const FONT = 'Calibri';
const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF94A3B8' } };
const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
const HEAD_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
const BRAND_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
const LANE_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
const RED_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

interface Opts {
  availMinutes: number;
  preparedBy: string;
}

export async function buildWorkbook(ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, opts: Opts) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LineIQ';
  wb.created = new Date();
  const people = splitPeople(ctx, ev);
  obdSheet(wb, ctx, plan, ev, people);
  summarySheet(wb, ctx, plan, ev, people, opts);
  layoutSheet(wb, ctx, plan, ev, people);
  return wb;
}

/** Machine operators and helpers in the plan: a station counts as a helper when all its work is at manual tables. */
function splitPeople(ctx: LineCtx, ev: PlanEvaluation) {
  const staffed = ev.stations.filter((s) => s.items.length);
  const helpers = staffed.filter((s) => s.machines.every((m) => ctx.machines[m]?.manual)).length;
  return { operators: staffed.length - helpers, helpers };
}

function title(ws: ExcelJS.Worksheet, range: string, text: string, size = 14, fill?: ExcelJS.Fill) {
  ws.mergeCells(range);
  const c = ws.getCell(range.split(':')[0]!);
  c.value = text;
  c.font = { name: FONT, size, bold: true, color: fill ? { argb: 'FFFFFFFF' } : undefined };
  c.alignment = { horizontal: 'center', vertical: 'middle' };
  if (fill) c.fill = fill;
}

function label(ws: ExcelJS.Worksheet, range: string, text: string) {
  ws.mergeCells(range);
  const c = ws.getCell(range.split(':')[0]!);
  c.value = text;
  c.font = { name: FONT, bold: true, size: 10 };
  c.fill = HEAD_FILL;
  c.border = box;
  c.alignment = { vertical: 'middle' };
}

function value(ws: ExcelJS.Worksheet, range: string, v: ExcelJS.CellValue, numFmt?: string) {
  ws.mergeCells(range);
  const c = ws.getCell(range.split(':')[0]!);
  c.value = v;
  c.font = { name: FONT, size: 10 };
  c.border = box;
  c.alignment = { horizontal: 'left', vertical: 'middle' };
  if (numFmt) c.numFmt = numFmt;
}

const f = (formula: string, result: number | string | null | undefined) => ({ formula, result: result ?? undefined }) as ExcelJS.CellFormulaValue;

/* ───────────── OBD ───────────── */

function obdSheet(wb: ExcelJS.Workbook, ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, people: { operators: number; helpers: number }) {
  const ws = wb.addWorksheet('OBD', { views: [{ showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 2 }, { width: 6 }, { width: 46 }, { width: 8 }, { width: 30 }, { width: 9 }, { width: 16 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 10 }];
  title(ws, 'B1:L1', ctx.line.factory);
  title(ws, 'B2:L2', 'OPERATION  BREAK-DOWN', 12, BRAND_FILL);
  const info: [string, ExcelJS.CellValue, string, ExcelJS.CellValue][] = [
    ['CUSTOMER', ctx.style.buyer, 'LAST UPDATE :-', new Date().toISOString().slice(0, 10)],
    ['STYLE NO', ctx.style.code, 'PREPARED BY  :-', plan.name],
    ['ITEM', ctx.style.product, "MO's", people.operators],
    ['LINE NO.', ctx.line.name, "HEL's", people.helpers],
  ];
  info.forEach(([a, av, b, bv], k) => {
    const r = 3 + k;
    ws.getCell(r, 2).value = a;
    ws.getCell(r, 2).font = { name: FONT, bold: true, size: 10 };
    ws.getCell(r, 3).value = av;
    ws.getCell(r, 9).value = b;
    ws.getCell(r, 9).font = { name: FONT, bold: true, size: 10 };
    ws.getCell(r, 10).value = bv;
  });

  const head = ['NO', 'OPERATION', 'SKILL LEVEL', 'M/C TYPE', 'SMV', 'WORK AIDS', '100% TGT', 'MAN LVL', 'REQ EMP', "REQ MC's", 'BLS LVL'];
  const H = 8;
  head.forEach((h, k) => {
    const c = ws.getCell(H, 2 + k);
    c.value = h;
    c.font = { name: FONT, bold: true, size: 10 };
    c.fill = HEAD_FILL;
    c.border = box;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  ws.getRow(H).height = 28;

  // Per operation: people = share of each operator's time spent on it; machines = stations doing it.
  const alloc = new Map<string, { people: number; stations: number }>();
  for (const s of ev.stations) {
    for (const i of s.items) {
      const a = alloc.get(i.no) ?? { people: 0, stations: 0 };
      a.people += s.emp && s.cycle ? i.min / s.cycle : 0;
      a.stations += 1;
      alloc.set(i.no, a);
    }
  }
  const first = H + 1;
  const last = first + ctx.operations.length - 1;
  const total = last + 2;
  const takt = total + 6;
  ctx.operations.forEach((o, k) => {
    const r = first + k;
    const a = alloc.get(o.no) ?? { people: 0, stations: 0 };
    const pitch = ev.metrics.N ? ev.metrics.smv / ev.metrics.N : 0;
    const manLvl = pitch ? o.smv / pitch : 0;
    const cells: ExcelJS.CellValue[] = [
      isNaN(Number(o.no)) ? o.no : Number(o.no),
      o.name,
      o.grade,
      ctx.machines[o.machine]?.name ?? o.machine,
      o.smv,
      o.workAid ?? '',
      f(`IFERROR(60/F${r},"")`, o.smv ? 60 / o.smv : null),
      f(`IFERROR(F${r}/$I$${takt},"")`, manLvl),
      round(a.people, 2),
      a.stations,
      f(`IFERROR(J${r}/I${r},"")`, manLvl ? a.people / manLvl : null),
    ];
    cells.forEach((v, c) => {
      const cell = ws.getCell(r, 2 + c);
      cell.value = v;
      cell.font = { name: FONT, size: 10 };
      cell.border = box;
      if (c >= 6) cell.numFmt = c === 6 ? '0.0' : '0.00';
      if (c === 4) cell.numFmt = '0.0000';
      if (c === 1) cell.alignment = { wrapText: true, vertical: 'middle' };
    });
    const bls = manLvl ? a.people / manLvl : 1;
    if (bls < 0.9 || bls > 1.1) ws.getCell(r, 12).fill = RED_FILL;
  });
  ws.getCell(total, 3).value = 'TOTAL SMV';
  ws.getCell(total, 3).font = { name: FONT, bold: true };
  ws.getCell(total, 6).value = f(`SUM(F${first}:F${last})`, ev.metrics.smv);
  ws.getCell(total, 6).numFmt = '0.0000';
  ws.getCell(total, 9).value = f(`SUM(I${first}:I${last})`, ev.metrics.N);
  ws.getCell(total, 10).value = f(`SUM(J${first}:J${last})`, ev.metrics.N);
  ws.getCell(total, 11).value = f(`SUM(K${first}:K${last})`, ev.stations.reduce((t, s) => t + s.items.length, 0));
  for (const c of [6, 9, 10, 11]) ws.getCell(total, c).font = { name: FONT, bold: true };
  ws.getCell(total, 9).numFmt = '0.00';
  ws.getCell(total, 10).numFmt = '0.00';

  // Off-line rows (iron, QC): as the IE planned them on the OBD.
  ctx.offline.forEach((o, k) => {
    const r = total + 2 + k;
    if (r >= takt) return;
    [o.no, o.name, o.grade, ctx.machines[o.machine]?.name ?? o.machine, o.smv, o.workAid ?? '', null, null, o.reqEmployees, o.reqMachines].forEach((v, c) => {
      if (v == null || v === '') return;
      ws.getCell(r, 2 + c).value = v;
      ws.getCell(r, 2 + c).font = { name: FONT, size: 10, color: { argb: 'FF64748B' } };
    });
  });
  ws.getCell(takt, 7).value = 'TAKT TIME';
  ws.getCell(takt, 7).font = { name: FONT, bold: true };
  ws.getCell(takt, 9).value = f(`+F${total}/(J5+J6)`, ev.metrics.N ? ev.metrics.smv / ev.metrics.N : null);
  ws.getCell(takt, 9).numFmt = '0.0000';
  ws.getCell(takt, 9).font = { name: FONT, bold: true };
}

/* ───────────── Summary ───────────── */

function summarySheet(wb: ExcelJS.Workbook, ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, people: { operators: number; helpers: number }, opts: Opts) {
  const ws = wb.addWorksheet('Summary', { views: [{ showGridLines: false }], pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 2 }, { width: 36 }, { width: 16 }, { width: 8 }, { width: 14 }, { width: 10 }, { width: 12 }];
  title(ws, 'B2:G2', ctx.line.factory);
  title(ws, 'B3:G3', 'Industrial Engineering Dept.', 11);
  title(ws, 'B4:G4', 'STYLE SUMMARY', 12, BRAND_FILL);
  const hours = ctx.settings.hoursPerDay;
  const manualSmv = ctx.operations.filter((o) => ctx.machines[o.machine]?.manual).reduce((t, o) => t + o.smv, 0);
  const rows: [number, string, ExcelJS.CellValue, string?][] = [
    [6, 'CUSTOMER', ctx.style.buyer],
    [7, 'STYLE NO.', ctx.style.code],
    [8, 'DESCRIPTION', ctx.style.product],
    [9, 'PLAN', `${plan.name} (${plan.status})`],
    [11, 'ORDER QTY', null, 'Pcs.'],
    [12, 'LINE ALLOCATION', null, 'Pcs.'],
    [14, 'M/C SMV', round(ev.metrics.smv - manualSmv, 4)],
    [15, 'HEL SMV', round(manualSmv, 4)],
    [16, 'TTL S.M.V', f('SUM(C14:C15)', ev.metrics.smv)],
    [18, 'LINE NO', ctx.line.name],
    [19, "TTL MO's", people.operators],
    [20, 'TTL HEL', people.helpers],
    [21, 'TTL EMPLOYEES', f('SUM(C19:C20)', ev.metrics.N)],
    [23, '100% TARGET PER HOUR', f(`C24/${hours}`, ev.metrics.smv ? (60 * ev.metrics.N) / ev.metrics.smv : 0)],
    [24, `100% TARGET PER DAY ( ${hours} HOURS )`, f(`${opts.availMinutes}*C21/C16`, ev.metrics.smv ? (opts.availMinutes * ev.metrics.N) / ev.metrics.smv : 0)],
    [26, 'PLAN EFFICIENCY', ctx.settings.planEfficiency / 100],
    [27, 'PLAN TARGET PER HOUR', f(`C28/${hours}`, null)],
    [28, `PLAN TARGET PER DAY ( ${hours} HOURS )`, f('C24*C26', null)],
    [30, 'BALANCED OUTPUT PER HOUR (THIS PLAN)', ev.metrics.output],
    [31, 'LINE BALANCING EFFICIENCY (LBE)', ev.metrics.lbe],
    [32, 'OPTIMUM LINE BALANCING LEVEL', f(`MIN(OBD!L9:L${8 + ctx.operations.length})`, null)],
    [33, 'BOTTLENECK STATION', ev.metrics.bottleneck ? `#${ev.metrics.bottleneck} · ${round(ev.metrics.maxCycle, 4)} min/pc` : '—'],
  ];
  for (const [r, l, v, unit] of rows) {
    ws.getCell(r, 2).value = l;
    ws.getCell(r, 2).font = { name: FONT, bold: true, size: 10 };
    ws.getCell(r, 2).border = box;
    const c = ws.getCell(r, 3);
    c.value = v;
    c.border = box;
    c.font = { name: FONT, size: 10 };
    if (r === 26 || r === 31 || r === 32) c.numFmt = '0%';
    else if ([14, 15, 16].includes(r)) c.numFmt = '0.0000';
    else if ([23, 24, 27, 28, 30].includes(r)) c.numFmt = '0';
    if (unit) ws.getCell(r, 4).value = unit;
  }
  // Ramp-up ladder.
  ws.getCell(23, 5).value = 'RAMP-UP LADDER';
  ws.mergeCells(23, 5, 23, 7);
  ws.getCell(23, 5).font = { name: FONT, bold: true, size: 10 };
  ws.getCell(23, 5).fill = HEAD_FILL;
  const ladder = ctx.settings.rampUp;
  ladder.forEach((p, k) => {
    const r = 24 + k;
    const ord = k + 1;
    ws.getCell(r, 5).value = `${ord}${ord === 1 ? 'st' : ord === 2 ? 'nd' : ord === 3 ? 'rd' : 'th'} Day`;
    ws.getCell(r, 6).value = p / 100;
    ws.getCell(r, 6).numFmt = '0%';
    ws.getCell(r, 7).value = f(`$C$24*F${r}`, null);
    ws.getCell(r, 7).numFmt = '0';
    for (const c of [5, 6, 7]) ws.getCell(r, c).border = box;
  });
  const sign = 36 + Math.max(0, ladder.length - 8);
  [['PREPARED BY', opts.preparedBy, 'LINE IE'], ['CHECK BY', '', 'EXECUTIVE IE'], ['', '', 'PRODUCTION MANAGER'], ['APPROVED BY', '', 'IE MANAGER']].forEach(([a, who, role], k) => {
    const r = sign + k * 2;
    ws.getCell(r, 2).value = a;
    ws.getCell(r, 2).font = { name: FONT, bold: true, size: 10 };
    ws.getCell(r, 3).value = who || '_____________________';
    ws.getCell(r + 1, 3).value = role;
    ws.getCell(r + 1, 3).font = { name: FONT, size: 9, color: { argb: 'FF64748B' } };
  });
}

/* ───────────── Layout ───────────── */

// Left box: A station no, B machine/operator, C op no, D:E operation, F SMV, G ΣSMV · pcs/h · BLS.
// Right box mirrors it: Q machine/operator, R op no, S:T operation, U SMV, V ΣSMV · pcs/h · BLS, W station no.
const LEFT = { no: 1, who: 2, op: 3, name: [4, 5], smv: 6, sum: 7 };
const RIGHT = { no: 23, who: 17, op: 18, name: [19, 20], smv: 21, sum: 22 };
const BLOCK = 6;
const GAP = 1;

function layoutSheet(wb: ExcelJS.Workbook, ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, people: { operators: number; helpers: number }) {
  const ws = wb.addWorksheet('Layout', {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
  });
  const widths: Record<number, number> = { 1: 5, 2: 18, 3: 5, 4: 18, 5: 14, 6: 8, 7: 9, 17: 18, 18: 5, 19: 18, 20: 14, 21: 8, 22: 9, 23: 5 };
  for (let c = 1; c <= 23; c++) ws.getColumn(c).width = widths[c] ?? 2.6;

  title(ws, 'B1:V1', ctx.line.factory);
  title(ws, 'B2:V2', 'WORK-STATION LAYOUT', 12, BRAND_FILL);
  ws.mergeCells('B3:V3');
  ws.getCell('B3').value = `${plan.name} · ${plan.status} · ${plan.basis === 'standard' ? '100% standard' : 'skill-based'} · output ${round(ev.metrics.output, 1)} pcs/h`;
  ws.getCell('B3').alignment = { horizontal: 'center' };
  ws.getCell('B3').font = { name: FONT, size: 9, italic: true, color: { argb: 'FF475569' } };

  const hours = ctx.settings.hoursPerDay;
  const eff = ctx.settings.planEfficiency / 100;
  label(ws, 'B4:D4', 'STYLE');
  value(ws, 'E4:G4', ctx.style.code);
  label(ws, 'B5:D5', 'ITEM');
  value(ws, 'E5:G5', ctx.style.product);
  label(ws, 'B6:D6', 'LINE');
  value(ws, 'E6:G6', ctx.line.name);
  label(ws, 'B7:D7', 'MACHINE OPERATORS');
  value(ws, 'E7:G7', people.operators);
  label(ws, 'B8:D8', 'HELPERS');
  value(ws, 'E8:G8', people.helpers);
  label(ws, 'Q4:S4', 'TTL SMV');
  value(ws, 'T4:V4', ev.metrics.smv, '0.0000');
  label(ws, 'Q5:S5', 'PLANNED EFF%');
  value(ws, 'T5:V5', eff, '0%');
  label(ws, 'Q6:S6', 'PLANNED HOURS');
  value(ws, 'T6:V6', hours);
  label(ws, 'Q7:S7', 'PLANNED TARGET PER DAY');
  value(ws, 'T7:V7', f('(((E7+E8)*T6*60)/T4)*T5', ev.metrics.smv ? ((ev.metrics.N * hours * 60) / ev.metrics.smv) * eff : 0), '0');
  label(ws, 'Q8:S8', 'TAKT TIME');
  value(ws, 'T8:V8', f('T4/(E7+E8)', ev.metrics.N ? ev.metrics.smv / ev.metrics.N : 0), '0.0000');

  // Pairs from the top: the highest numbers first, so garments flow up the sheet from station 1 at the bottom.
  const byPos = new Map(ev.stations.map((s) => [s.pos, s]));
  const maxPos = Math.max(0, ...ev.stations.map((s) => s.pos));
  const pairs = Math.ceil(maxPos / 2);
  const start = 11;
  ws.mergeCells(start - 1, 8, start - 1, 16);
  ws.getCell(start - 1, 8).value = '▲ END LINE CHECK TABLE';
  ws.getCell(start - 1, 8).alignment = { horizontal: 'center' };
  ws.getCell(start - 1, 8).font = { name: FONT, bold: true, size: 9, color: { argb: 'FF475569' } };
  const pitch = ev.metrics.N ? ev.metrics.smv / ev.metrics.N : 0;
  for (let k = 0; k < pairs; k++) {
    const top = start + k * (BLOCK + GAP);
    const pairNo = pairs - k;
    stationBox(ws, ctx, top, LEFT, byPos.get(pairNo * 2 - 1), pairNo * 2 - 1, pitch, ev.metrics.bottleneck);
    stationBox(ws, ctx, top, RIGHT, byPos.get(pairNo * 2), pairNo * 2, pitch, ev.metrics.bottleneck);
    // The table / conveyor between the two rows of machines.
    ws.mergeCells(top, 9, top + BLOCK - 1, 15);
    const lane = ws.getCell(top, 9);
    lane.value = k === pairs - 1 ? '▲\nBUNDLE FEED' : '▲';
    lane.fill = LANE_FILL;
    lane.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    lane.font = { name: FONT, size: 9, color: { argb: 'FF94A3B8' } };
  }
}

function stationBox(
  ws: ExcelJS.Worksheet,
  ctx: LineCtx,
  top: number,
  col: typeof LEFT,
  st: PlanEvaluation['stations'][number] | undefined,
  pos: number,
  pitch: number,
  bottleneck: number | null,
) {
  const end = top + BLOCK - 1;
  ws.mergeCells(top, col.no, end, col.no);
  const no = ws.getCell(top, col.no);
  no.value = pos;
  no.font = { name: FONT, bold: true, size: 14 };
  no.alignment = { horizontal: 'center', vertical: 'middle' };
  no.border = box;
  for (let r = top; r <= end; r++) for (const c of [col.who, col.op, col.name[0]!, col.name[1]!, col.smv, col.sum]) ws.getCell(r, c).border = box;
  if (!st || (!st.items.length && !st.emp)) {
    ws.mergeCells(top, col.who, end, col.who);
    ws.getCell(top, col.who).value = 'Spare';
    ws.getCell(top, col.who).font = { name: FONT, italic: true, color: { argb: 'FF94A3B8' } };
    ws.getCell(top, col.who).alignment = { horizontal: 'center', vertical: 'middle' };
    return;
  }

  // Machine (rows 1–2), operator (rows 3–4), EPF and grade (rows 5–6).
  const machine = st.machines.map((m) => ctx.machines[m]?.name ?? m).join(' + ');
  const person = ctx.operators.find((o) => o.id === st.emp);
  const cells: [number, number, ExcelJS.CellValue, Partial<ExcelJS.Font>][] = [
    [top, top + 1, machine, { size: 9 }],
    [top + 2, top + 3, person ? person.name.toUpperCase() : 'UNSTAFFED', { bold: true, size: 11, color: person ? undefined : { argb: 'FFDC2626' } }],
    [top + 4, end, person ? `${person.id} · ${person.grade}` : '', { size: 8, color: { argb: 'FF64748B' } }],
  ];
  for (const [a, b, v, font] of cells) {
    ws.mergeCells(a, col.who, b, col.who);
    const c = ws.getCell(a, col.who);
    c.value = v;
    c.font = { name: FONT, ...font };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }

  // One row per operation (a station holds at most six here; more are summed into the last row).
  st.items.slice(0, BLOCK).forEach((i, k) => {
    const r = top + k;
    ws.getCell(r, col.op).value = isNaN(Number(i.no)) ? i.no : Number(i.no);
    ws.getCell(r, col.op).alignment = { horizontal: 'center' };
    ws.mergeCells(r, col.name[0]!, r, col.name[1]!);
    ws.getCell(r, col.name[0]!).value = i.share < 0.999 ? `${i.op.name} (${Math.round(i.share * 100)}%)` : i.op.name;
    ws.getCell(r, col.smv).value = round(i.std, 4);
    ws.getCell(r, col.smv).numFmt = '0.0000';
    for (const c of [col.op, col.name[0]!, col.smv]) ws.getCell(r, c).font = { name: FONT, size: 9 };
  });
  for (let r = top + Math.min(st.items.length, BLOCK); r <= end; r++) ws.mergeCells(r, col.name[0]!, r, col.name[1]!);

  // ΣSMV, pieces per hour at 100%, and BLS LVL (pitch ÷ station SMV: 1 = balanced, below 1 = overloaded).
  const smvCol = ws.getColumn(col.smv).letter;
  const sum = ws.getCell(top, col.sum);
  sum.value = f(`SUM(${smvCol}${top}:${smvCol}${end})`, round(st.std, 4));
  sum.numFmt = '0.0000';
  sum.font = { name: FONT, bold: true, size: 10 };
  ws.mergeCells(top + 1, col.sum, top + 2, col.sum);
  const sumRef = `${ws.getColumn(col.sum).letter}${top}`;
  const pcs = ws.getCell(top + 1, col.sum);
  pcs.value = f(`IFERROR(60/${sumRef},"")`, st.std ? 60 / st.std : null);
  pcs.numFmt = '0.0';
  pcs.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.mergeCells(top + 4, col.sum, end, col.sum);
  const bls = ws.getCell(top + 4, col.sum);
  const level = st.std ? pitch / st.std : null;
  bls.value = level == null ? '' : round(level, 2);
  bls.numFmt = '0%';
  bls.alignment = { vertical: 'middle', horizontal: 'center' };
  bls.font = { name: FONT, bold: true, size: 10, color: level != null && level < 0.9 ? { argb: 'FFDC2626' } : { argb: 'FF047857' } };
  ws.getCell(top + 3, col.sum).value = 'BLS LVL';
  ws.getCell(top + 3, col.sum).font = { name: FONT, size: 7, color: { argb: 'FF64748B' } };
  ws.getCell(top + 3, col.sum).alignment = { horizontal: 'center' };
  if (pos === bottleneck) {
    no.fill = RED_FILL;
    no.note = 'Bottleneck: the slowest station sets the line output.';
  }
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

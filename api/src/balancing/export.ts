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
import { LAYOUT_LOGO_JPEG } from './layout-logo.js';
import { Grid, LaneDrawing, addSheetShapes } from './layout-drawing.js';

const FONT = 'Calibri';
const thin: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF94A3B8' } };
const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
const HEAD_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
const BRAND_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
const RED_FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };

interface Opts {
  availMinutes: number;
  preparedBy: string;
}

/** The workbook as .xlsx bytes, with the Layout sheet's centre-lane shapes. */
export async function buildWorkbook(ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, opts: Opts): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'LineIQ';
  wb.created = new Date();
  // Excel recalculates every formula on open, so the IE's edits and our cached results never disagree.
  wb.calcProperties = { fullCalcOnLoad: true };
  const people = splitPeople(ctx, ev);
  const obd = obdSheet(wb, ctx, plan, ev, people);
  summarySheet(wb, ctx, plan, ev, people, opts, obd);
  const lane = layoutSheet(wb, ctx, plan, ev, obd, people);
  const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
  return addSheetShapes(xlsx, 'Layout', lane);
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

const f = (formula: string, result: number | string | null | undefined) => ({ formula, result: result ?? undefined }) as ExcelJS.CellFormulaValue;

/* ───────────── OBD ───────────── */

/** Where things are on the OBD sheet, for the Summary and Layout formulas, and each operation's BLS LVL. */
interface ObdRefs {
  first: number;
  last: number;
  total: number;
  takt: number;
  bls: Map<string, number | null>;
}

function obdSheet(wb: ExcelJS.Workbook, ctx: LineCtx, plan: PlanDto, ev: PlanEvaluation, people: { operators: number; helpers: number }): ObdRefs {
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
  // Row 9 stays empty and operations start on row 10, as in the workbook.
  const first = H + 2;
  const blsByOp = new Map<string, number | null>();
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
    blsByOp.set(o.no, manLvl ? a.people / manLvl : null);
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
  return { first, last, total, takt, bls: blsByOp };
}

/* ───────────── Summary ───────────── */

function summarySheet(
  wb: ExcelJS.Workbook,
  ctx: LineCtx,
  plan: PlanDto,
  ev: PlanEvaluation,
  people: { operators: number; helpers: number },
  opts: Opts,
  obd: ObdRefs,
) {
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
    [32, 'OPTIMUM LINE BALANCING LEVEL', f(`MIN(OBD!L${obd.first}:L${obd.last})`, null)],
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
//
// A copy of the workbook's Layout sheet. Station boxes are 6 rows each with one blank row between pairs, the
// highest numbers at the top so work flows up the sheet. Every box value is a live VLOOKUP into the OBD by the op
// number in column C, as in the workbook: the IE can change an op number in Excel and the box follows.
//   B  machine (rows 1–2), operator (row 3), a second machine type if a later op needs one (rows 4–6)
//   C  op no, one per row      D:E  operation      F  SMV of the operation (in full, as the workbook shows it)
//   G  ΣSMV (row 1), pcs/h at 100% (rows 2–3), BLS LVL of the first operation from the OBD (rows 5–6)
// The right box mirrors it: Q machine/operator, R op no, S:T operation, U SMV, V totals, W station no.

const TNR = 'Times New Roman';
const LEFT = { no: 1, who: 2, op: 3, name: [4, 5], smv: 6, sum: 7 };
const RIGHT = { no: 23, who: 17, op: 18, name: [19, 20], smv: 21, sum: 22 };
const BLOCK = 6;
const GAP = 1;
const FIRST_BLOCK = 10;
const medium: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF000000' } };
const hair: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
const BLUE = { argb: 'FF0070C0' };
/** The workbook's column widths, A–W. */
const LAYOUT_WIDTHS = [5.44, 27.66, 4.89, 24, 24, 8.44, 9.55, 0.89, 5.66, 5.66, 5.66, 5.66, 5.66, 5.66, 2.44, 0.89, 28.11, 5, 24, 24, 8.78, 9.66, 4.66];

const opKey = (no: string) => (isNaN(Number(no)) ? no : Number(no));

/** A medium box around rows a..b, columns c1..c2, thin lines inside. */
function frame(ws: ExcelJS.Worksheet, a: number, b: number, c1: number, c2: number) {
  for (let r = a; r <= b; r++)
    for (let c = c1; c <= c2; c++)
      ws.getCell(r, c).border = { top: r === a ? medium : hair, bottom: r === b ? medium : hair, left: c === c1 ? medium : hair, right: c === c2 ? medium : hair };
}

/** Builds the Layout sheet; returns the centre-lane shapes (DrawingML) to add once the workbook is written. */
function layoutSheet(
  wb: ExcelJS.Workbook,
  ctx: LineCtx,
  plan: PlanDto,
  ev: PlanEvaluation,
  obd: ObdRefs,
  people: { operators: number; helpers: number },
): string {
  const byPos = new Map(ev.stations.map((s) => [s.pos, s]));
  const maxPos = Math.max(0, ...ev.stations.map((s) => s.pos));
  const pairs = Math.ceil(maxPos / 2);
  const lastRow = FIRST_BLOCK + pairs * (BLOCK + GAP) + 1;

  const ws = wb.addWorksheet('Layout', {
    views: [{ style: 'pageBreakPreview', zoomScale: 70, zoomScaleNormal: 85, showGridLines: false }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.2, right: 0.2, top: 0.3, bottom: 0.3, header: 0, footer: 0 },
      printArea: `A1:W${lastRow}`,
    },
  });
  LAYOUT_WIDTHS.forEach((w, k) => (ws.getColumn(k + 1).width = w));
  // The workbook's op-number columns fit two digits; widen them for longer op numbers (102, A16) at 16 pt.
  const opChars = Math.max(2, ...ctx.operations.map((o) => o.no.length));
  for (const c of [LEFT.op, RIGHT.op]) ws.getColumn(c).width = Math.max(LAYOUT_WIDTHS[c - 1]!, 1.5 + 2.2 * opChars);
  for (let r = 1; r <= lastRow; r++) ws.getRow(r).height = r <= 2 ? 25.05 : 20.25;

  // Title.
  for (const [r, text] of [
    [1, ctx.line.factory],
    [2, 'WORK-STATION LAYOUT'],
  ] as const) {
    ws.mergeCells(r, 2, r, 22);
    const c = ws.getCell(r, 2);
    c.value = text;
    c.font = { name: FONT, size: 18, bold: true, underline: true };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  }
  ws.mergeCells('B3:V3');
  ws.getCell('B3').value = `${plan.name} · ${plan.status} · ${plan.basis === 'standard' ? '100% standard' : 'skill-based'}`;
  ws.getCell('B3').font = { name: FONT, size: 9, italic: true, color: { argb: 'FF7F7F7F' } };
  ws.getCell('B3').alignment = { horizontal: 'center', vertical: 'top' };

  // Header block, linked to the OBD as in the workbook.
  const hours = ctx.settings.hoursPerDay;
  const eff = ctx.settings.planEfficiency / 100;
  const N = obdPeople(ev);
  const target = ev.metrics.smv ? ((N * hours * 60) / ev.metrics.smv) * eff : 0;
  const head: [number, string, ExcelJS.CellValue, string, ExcelJS.CellValue, string?, boolean?][] = [
    [4, 'STYLE', f('OBD!C4', ctx.style.code), 'TTL SMV', f(`OBD!F${obd.total}`, ev.metrics.smv), '0.00'],
    [5, 'ITEM', f('OBD!C5', ctx.style.product), 'PLANNED EFF%', eff, '0%', true],
    [6, 'LINE ', f('OBD!C6', ctx.line.name), 'PLANNED HOURS', hours, '0', true],
    [7, 'MACHINE OPERATORS', f('OBD!J5', people.operators), 'PLANNED TARGET PER DAY', f('(((E7+E8)*T6*60)/T4)*T5', target), '#,##0'],
    [8, 'HELPERS', f('OBD!J6', people.helpers), 'TAKT TIME', f(`OBD!I${obd.takt}`, N ? ev.metrics.smv / N : null), '0.00'],
  ];
  for (const [r, l1, v1, l2, v2, fmt, input] of head) {
    for (const [c1, c2, v, numFmt, blue] of [
      [2, 4, l1, undefined, false],
      [5, 7, v1, undefined, false],
      [17, 19, l2, undefined, false],
      [20, 22, v2, fmt, input],
    ] as const) {
      ws.mergeCells(r, c1, r, c2);
      frame(ws, r, r, c1, c2);
      const c = ws.getCell(r, c1);
      c.value = v as ExcelJS.CellValue;
      c.font = { name: FONT, size: 14, bold: true, color: blue ? BLUE : undefined };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      if (numFmt) c.numFmt = numFmt;
    }
  }
  const logo = wb.addImage({ base64: LAYOUT_LOGO_JPEG, extension: 'jpeg' });
  ws.addImage(logo, { tl: { col: 10.1, row: 3.1 }, ext: { width: 78, height: 78 } });

  // End of the line (top) and its start (bottom), in the centre lane.
  for (const [r, text] of [
    [FIRST_BLOCK - 1, 'END LINE CHECK TABLE'],
    [lastRow - 1, 'INPUT TABLE'],
  ] as const) {
    ws.mergeCells(r, 9, r, 15);
    const c = ws.getCell(r, 9);
    c.value = text;
    c.font = { name: TNR, size: 11, bold: true };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    frame(ws, r, r, 9, 15);
  }

  const table = `OBD!$B$1:$L$${obd.takt}`;
  for (let k = 0; k < pairs; k++) {
    const top = FIRST_BLOCK + k * (BLOCK + GAP);
    const pairNo = pairs - k;
    stationBox(ws, ctx, top, LEFT, byPos.get(pairNo * 2 - 1), pairNo * 2 - 1, table, obd, ev.metrics.bottleneck);
    stationBox(ws, ctx, top, RIGHT, byPos.get(pairNo * 2), pairNo * 2, table, obd, ev.metrics.bottleneck);
    // Page breaks between pairs, so no station box is split over two pages: 12 pairs under the header on page
    // 1, 14 on later pages (A4 portrait at the fit-to-width scale holds a little more than that).
    const done = k + 1;
    if (done < pairs && (done === 12 || (done > 12 && (done - 12) % 14 === 0))) ws.getRow(top + BLOCK).addPageBreak();
  }
  return laneShapes(ws, ctx, byPos, pairs, lastRow);
}

/**
 * The centre lane (columns I–O) as in the workbook: per pair, the two machines facing their operators and
 * labelled with the machine type; a TABLE between pairs; rails down both sides; blue arrows for the flow up the line.
 */
function laneShapes(ws: ExcelJS.Worksheet, ctx: LineCtx, byPos: Map<number, PlanEvaluation['stations'][number]>, pairs: number, lastRow: number) {
  const g = new Grid(
    Array.from({ length: 23 }, (_, k) => ws.getColumn(k + 1).width ?? 9.14),
    Array.from({ length: lastRow + 2 }, (_, k) => ws.getRow(k + 1).height ?? 15),
  );
  const d = new LaneDrawing(g);
  const x0 = g.x(9);
  const x1 = g.x(16);
  const mid = (x0 + x1) / 2;
  const RAIL = 160_000;
  const M = 1000; // EMU per thousandth: offsets below are in thousandths of a million EMU (≈ 0.1 mm)
  const blockTop = (k: number) => FIRST_BLOCK + k * (BLOCK + GAP);

  // Rails from the end-line table down to the input table.
  const railTop = g.y(FIRST_BLOCK);
  const railBottom = g.y(lastRow - 1);
  d.rail(x0 + 20 * M, railTop, x0 + 20 * M + RAIL, railBottom);
  d.rail(x1 - 20 * M - RAIL, railTop, x1 - 20 * M, railBottom);

  const label = (st: PlanEvaluation['stations'][number] | undefined) =>
    st?.items.length ? [...new Set(st.machines.map((m) => (ctx.machines[m]?.manual ? 'TABLE' : m)))].join(' + ') : null;
  const depth = 844_780;
  for (let k = 0; k < pairs; k++) {
    const top = blockTop(k);
    const pairNo = pairs - k;
    const cy = (g.y(top) + g.y(top + BLOCK)) / 2;
    const left = label(byPos.get(pairNo * 2 - 1));
    const right = label(byPos.get(pairNo * 2));
    if (left) d.machine(mid - depth / 2 - 30 * M, cy, true, left);
    if (right) d.machine(mid + depth / 2 + 30 * M, cy, false, right);
    // TABLE between this pair and the one below.
    if (k < pairs - 1) d.box(x0 + 250 * M, g.y(top + BLOCK) + 30 * M, x1 - 250 * M, g.y(top + BLOCK + 1) - 30 * M, 'TABLE');
  }
  // Flow arrows: from the input table into pair 1, between pairs, and from the last pair to the end-line table.
  for (let k = 0; k <= pairs; k++) {
    const below = k < pairs ? g.y(blockTop(k)) + 200 * M : g.y(lastRow - 1); // bottom of the arrow
    const above = k > 0 ? g.y(blockTop(k - 1) + BLOCK) - 170 * M : g.y(FIRST_BLOCK); // its tip
    if (k === 0) d.arrowUp(mid, below, above + 10 * M);
    else d.arrowUp(mid, below, above);
  }
  return d.xml;
}

/** Machine operators + helpers in the plan: what the OBD's MO's and HEL's add up to. */
function obdPeople(ev: PlanEvaluation) {
  return ev.stations.filter((s) => s.items.length).length;
}

function stationBox(
  ws: ExcelJS.Worksheet,
  ctx: LineCtx,
  top: number,
  col: typeof LEFT,
  st: PlanEvaluation['stations'][number] | undefined,
  pos: number,
  table: string,
  obd: ObdRefs,
  bottleneck: number | null,
) {
  const end = top + BLOCK - 1;
  const [n1, n2] = col.name as [number, number];
  const L = (c: number) => ws.getColumn(c).letter;
  const look = (r: number, k: number) => `IFERROR(VLOOKUP(${L(col.op)}${r},${table},${k},FALSE),"")`;
  const font = (bold = false): Partial<ExcelJS.Font> => ({ name: TNR, size: 16, bold });

  // Station number beside the box.
  ws.mergeCells(top, col.no, end, col.no);
  const no = ws.getCell(top, col.no);
  no.value = pos;
  no.font = font(true);
  no.alignment = { horizontal: 'center', vertical: 'middle' };
  if (pos === bottleneck) {
    no.fill = RED_FILL;
    no.note = 'Bottleneck: the slowest station sets the line output.';
  }

  const left = Math.min(col.who, col.op, n1, col.smv, col.sum);
  const right = Math.max(col.who, col.op, n2, col.smv, col.sum);
  frame(ws, top, end, left, right);

  ws.mergeCells(top, col.who, top + 1, col.who);
  for (let r = top; r <= end; r++) ws.mergeCells(r, n1, r, n2);
  ws.mergeCells(top + 1, col.sum, top + 2, col.sum);
  ws.mergeCells(top + 4, col.sum, end, col.sum);

  const items = st?.items.slice(0, BLOCK) ?? [];
  const machineName = (m: string) => ctx.machines[m]?.name ?? m;
  const firstMachine = items[0] ? machineName(items[0].op.machine) : '';

  // Machine of the first operation.
  const who = ws.getCell(top, col.who);
  who.value = items.length ? f(look(top, 4), firstMachine) : '';
  who.font = font();
  who.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

  // Operator.
  const person = st?.emp ? ctx.operators.find((o) => o.id === st.emp) : undefined;
  const name = ws.getCell(top + 2, col.who);
  name.value = person ? person.name.toUpperCase() : items.length ? 'UNSTAFFED' : '';
  name.font = { ...font(), color: person ? undefined : { argb: 'FFDC2626' } };
  name.alignment = { horizontal: 'center', vertical: 'middle' };
  if (person) name.note = `${person.id} · grade ${person.grade}`;

  // A different machine type later in the box (rows 4–6), as the workbook shows op 8's machine at station 11.
  for (let r = top + 3; r <= end; r++) {
    const it = items[r - top];
    const c = ws.getCell(r, col.who);
    const mine = it ? machineName(it.op.machine) : '';
    const v = `${L(col.who)}${top}`;
    c.value = it ? f(`IFERROR(IF(VLOOKUP(${L(col.op)}${r},${table},4,FALSE)=${v},"",VLOOKUP(${L(col.op)}${r},${table},4,FALSE)),"")`, mine === firstMachine ? '' : mine) : '';
    c.font = font();
    c.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
  }

  // One operation per row: op no, name and SMV looked up on the OBD.
  for (let r = top; r <= end; r++) {
    const it = items[r - top];
    const op = ws.getCell(r, col.op);
    op.value = it ? opKey(it.no) : null;
    op.font = font();
    op.alignment = { horizontal: 'center', vertical: 'middle' };
    if (it && it.share < 0.999) op.note = `Shared operation: this station does ${Math.round(it.share * 100)}% of op ${it.no}.`;
    const nm = ws.getCell(r, n1);
    nm.value = f(look(r, 2), it ? it.op.name : '');
    nm.font = font();
    nm.alignment = { horizontal: 'left', vertical: 'middle' };
    const smv = ws.getCell(r, col.smv);
    smv.value = f(look(r, 5), it ? it.op.smv : '');
    smv.font = font(true);
    smv.numFmt = '0.0##';
    smv.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  // ΣSMV, pieces per hour at 100%, and the first operation's BLS LVL from the OBD.
  const sumSmv = items.reduce((t, i) => t + i.op.smv, 0);
  const S = `${L(col.sum)}${top}`;
  const cells: [number, ExcelJS.CellValue, string][] = [
    [top, f(`SUM(${L(col.smv)}${top}:${L(col.smv)}${end})`, round(sumSmv, 4)), '0.0##'],
    [top + 1, f(`IFERROR(60/${S},"")`, sumSmv ? 60 / sumSmv : ''), '0'],
    [top + 4, f(look(top, 11), items[0] ? (obd.bls.get(items[0].no) ?? '') : ''), '0%'],
  ];
  for (const [r, v, numFmt] of cells) {
    const c = ws.getCell(r, col.sum);
    c.value = v;
    c.numFmt = numFmt;
    c.font = font(true);
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  }
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

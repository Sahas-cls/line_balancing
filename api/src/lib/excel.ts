/** Small helpers for reading IE workbooks with exceljs. */
import ExcelJS from 'exceljs';
import { HttpError } from './errors.js';

/** Upper-case letters, digits and "+" only: "M/C TYPE" -> "MCTYPE", "A+ GRADE" -> "A+GRADE". */
export const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9+]/g, '');

/** A cell's value as a string or number: formulas give their cached result, rich text its plain text. */
export function plain(v: ExcelJS.CellValue): string | number | null {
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

/** A cell as trimmed text with runs of whitespace collapsed. */
export const text = (ws: ExcelJS.Worksheet, row: number, col: number) => {
  const v = plain(ws.getCell(row, col).value);
  return v == null ? '' : String(v).replace(/\s+/g, ' ').trim();
};

/** A cell as a number, or null when it is blank or not numeric. */
export const num = (ws: ExcelJS.Worksheet, row: number, col: number) => {
  const v = plain(ws.getCell(row, col).value);
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
};

export function colLetter(n: number) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export const cellRef = (row: number, col: number) => `${colLetter(col)}${row}`;

export async function loadWorkbook(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new HttpError(400, 'This file could not be read. Save it as an Excel workbook (.xlsx) and try again.', 'VALIDATION');
  }
  return wb;
}

import { fmt } from '@/lib/format';

export { fmt };

/** 0.823 → "82%". */
export const pct = (n: number, digits = 0) => fmt(n * 100, digits) + '%';

/** "L3 · #5": side and row of a station, as numbered on the workbook layout. */
export const stationLabel = (pos: number) => `${pos % 2 ? 'L' : 'R'}${Math.ceil(pos / 2)} · #${pos}`;

export const nowStamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

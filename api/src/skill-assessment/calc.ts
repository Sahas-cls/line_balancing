/**
 * Time-study figures. Pure, so the API, tests and (mirrored in Dart) the mobile app agree.
 *
 *   standard seconds = SMV × 60
 *   performance %    = standard seconds ÷ average cycle seconds × 100   (excluded readings left out)
 *   level            = the highest Lx whose cut-off (factory settings effLevel1..4) is ≤ performance; 0 below L1
 */

export interface Reading {
  seconds: number;
  excluded?: boolean;
}

/** effLevel1..4 of a factory settings version, ascending. */
export type Cutoffs = [number, number, number, number];

export interface StudyFigures {
  standardSeconds: number;
  readingCount: number;
  avgSeconds: number | null;
  minSeconds: number | null;
  maxSeconds: number | null;
  performance: number | null;
  level: number;
}

const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

export function levelFor(performance: number, cutoffs: Cutoffs): number {
  let level = 0;
  cutoffs.forEach((c, i) => {
    if (performance >= c) level = i + 1;
  });
  return level;
}

export function studyFigures(readings: Reading[], smv: number, cutoffs: Cutoffs): StudyFigures {
  const standardSeconds = round(smv * 60, 2);
  const used = readings.filter((r) => !r.excluded).map((r) => r.seconds);
  if (!used.length) {
    return { standardSeconds, readingCount: 0, avgSeconds: null, minSeconds: null, maxSeconds: null, performance: null, level: 0 };
  }
  const avg = used.reduce((a, b) => a + b, 0) / used.length;
  const performance = round((standardSeconds / avg) * 100, 2);
  return {
    standardSeconds,
    readingCount: used.length,
    avgSeconds: round(avg, 2),
    minSeconds: round(Math.min(...used), 2),
    maxSeconds: round(Math.max(...used), 2),
    performance,
    level: levelFor(performance, cutoffs),
  };
}

export const cutoffsOf = (s: { effLevel1: number; effLevel2: number; effLevel3: number; effLevel4: number }): Cutoffs => [
  s.effLevel1,
  s.effLevel2,
  s.effLevel3,
  s.effLevel4,
];

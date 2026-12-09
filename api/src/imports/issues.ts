/** Issues raised while checking an import, and the decisions a user can take on them. */

/**
 *  value  — use the value the user typed (an op number)
 *  blank  — import the row, leave the bad value blank (machine left empty for later)
 *  skip   — do not import this row
 *  fix    — the user will fix the workbook and upload again: blocks saving
 *  remove — remove the app's record that is missing from the workbook
 *  keep   — keep the app's record that is missing from the workbook
 */
export const DECISIONS = ['value', 'blank', 'skip', 'fix', 'remove', 'keep'] as const;
export type Decision = (typeof DECISIONS)[number];

export type IssueKind = 'NO_OP_NO' | 'DUP_OP_NO' | 'UNKNOWN_MACHINE' | 'NO_SMV' | 'MISSING_IN_SHEET' | 'PICK_LINE' | 'NO_HEADCOUNT';

export interface Issue {
  id: string;
  kind: IssueKind;
  severity: 'error' | 'warning';
  where: string;
  text: string;
  options: Decision[];
  decision: Decision | null;
  value?: string | null;
}

export type Decisions = Record<string, { decision: Decision | null; value?: string | null }>;

export const decisionsOf = (issues: Issue[]): Decisions =>
  Object.fromEntries(issues.filter((i) => i.decision).map((i) => [i.id, { decision: i.decision, value: i.value ?? null }]));

/** Copies a stored decision onto a freshly raised issue, if it is still one of the issue's options. */
export function withDecision(issue: Omit<Issue, 'decision'>, decisions: Decisions): Issue {
  const d = decisions[issue.id];
  if (d?.decision && issue.options.includes(d.decision)) return { ...issue, decision: d.decision, value: d.value ?? null };
  return { ...issue, decision: null };
}

export const undecided = (issues: Issue[]) => issues.filter((i) => !i.decision).length;
export const blocked = (issues: Issue[]) => issues.some((i) => i.decision === 'fix');

/** Step 4: sign-off (draft → submitted → approved → active) and the six IE documents. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, Download, Eye, FileSpreadsheet, Play, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { Modal } from '@/components/Modal';
import { useToast } from '@/components/toast';
import { useBalancing } from '../store';
import { evaluate, isEstimate, targetHour } from '../engine';
import { fmt } from '../format';
import { SectionTitle, STATUS } from '../parts';
import { DOCS, docRows, downloadCsv, type DocId } from '../documents';
import { balancingApi } from '../balancing-api';
import { ConfirmEfficiencyButton } from '../ConfirmEfficiency';
import type { StepProps } from '../BalancingPage';
import type { PlanStatus } from '../types';

const FLOW: PlanStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'ACTIVE'];

export function ApproveStep({ plan, who, goStep }: StepProps) {
  const { state, transition } = useBalancing();
  const toast = useToast();
  const [comment, setComment] = useState(plan.comment);
  const [preview, setPreview] = useState<DocId | null>(null);
  useEffect(() => setComment(plan.comment), [plan.id, plan.comment]);

  const ev = evaluate(state, plan);
  const est = isEstimate(state, plan);
  const hasError = ev.issues.some((i) => i.sev === 'error');
  const checks = [
    { ok: !hasError, text: 'No blocking issues (every operation allocated, machines within count, skill data readable)', fix: 'layout' as const },
    { ok: !est, text: 'Based on confirmed efficiencies (not an estimate)', fix: 'eff' as const },
    { ok: ev.meetsTarget, text: `Meets the target of ${fmt(targetHour(state), 1)} pcs/h`, soft: true },
    { ok: !ev.issues.some((i) => i.sev === 'warning'), text: 'No skill-level or machine-mix warnings', soft: true },
  ];
  const blocked = checks.some((c) => !c.ok && !c.soft);
  const at = FLOW.indexOf(plan.status);

  const [busy, setBusy] = useState(false);
  const go = async (to: 'SUBMITTED' | 'APPROVED' | 'DRAFT' | 'ACTIVE', msg: string) => {
    setBusy(true);
    const ok = await transition(plan.id, to, comment);
    setBusy(false);
    if (ok) toast(msg, { tone: to === 'DRAFT' ? 'info' : 'success' });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
      <section className="card p-5">
        <SectionTitle title="Sign-off" sub="IE Officer submits · IE Manager approves · Production activates. Every step is recorded in the audit log." />

        {plan.status === 'ARCHIVED' ? (
          <p className="mb-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">This plan was replaced on the line and is archived.</p>
        ) : (
          <ol className="mb-5 flex items-center gap-2">
            {FLOW.map((f, i) => (
              <li key={f} className={clsx('flex items-center gap-2', i > 0 && 'flex-1')}>
                {i > 0 && <span className={clsx('h-px flex-1', i <= at ? 'bg-brand-400' : 'bg-slate-200')} />}
                <span className={clsx('flex items-center gap-1.5 whitespace-nowrap text-xs', i <= at ? 'font-semibold text-brand-700' : 'text-slate-400')}>
                  <span
                    className={clsx(
                      'grid h-5 w-5 place-items-center rounded-full',
                      i < at ? 'bg-brand-600 text-white' : i === at ? 'bg-brand-100 text-brand-700 ring-2 ring-brand-400' : 'bg-slate-100',
                    )}
                  >
                    {i < at ? <Check className="h-3 w-3" aria-hidden /> : i + 1}
                  </span>
                  <span className="hidden sm:inline">{STATUS[f][0]}</span>
                </span>
              </li>
            ))}
          </ol>
        )}

        <ul className="mb-5 space-y-2">
          {checks.map((c) => (
            <li
              key={c.text}
              className={clsx(
                'flex items-start gap-3 rounded-lg border p-3 text-sm',
                c.ok ? 'border-emerald-100 bg-emerald-50/50' : c.soft ? 'border-amber-100 bg-amber-50/50' : 'border-rose-100 bg-rose-50/50',
              )}
            >
              <span className={clsx('mt-0.5', c.ok ? 'text-emerald-600' : c.soft ? 'text-amber-500' : 'text-rose-600')}>
                {c.ok ? <Check className="h-4 w-4" aria-hidden /> : <AlertTriangle className="h-4 w-4" aria-hidden />}
              </span>
              <span className="flex-1">
                {c.text}
                {!c.ok && c.soft && <span className="text-xs text-amber-700"> (warning — can still be approved)</span>}
              </span>
              {!c.ok && c.fix === 'layout' && (
                <button className="btn-ghost btn-sm text-brand-700" onClick={() => goStep(3)}>
                  Fix
                </button>
              )}
              {!c.ok && c.fix === 'eff' && (
                <ConfirmEfficiencyButton who={who} className="btn-ghost btn-sm text-brand-700">
                  Fix
                </ConfirmEfficiencyButton>
              )}
            </li>
          ))}
        </ul>

        {blocked && plan.status === 'DRAFT' && (
          <p className="mb-4 rounded-lg bg-lavender-50 p-3 text-xs text-violet-800">
            {est
              ? 'Estimates are for exploring. Confirm the skill-level efficiencies (or switch the run to 100% standard), then run again.'
              : 'Resolve the blocking items above, then submit.'}
          </p>
        )}

        {plan.status !== 'ACTIVE' && plan.status !== 'ARCHIVED' && (
          <>
            <label className="label" htmlFor="plan-comment">
              Comment for the reviewer
            </label>
            <textarea
              id="plan-comment"
              className="input mb-4"
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Moves 3 operators; adds B. Samarasinghe on hemming to clear the bottleneck"
            />
          </>
        )}

        <div className="flex flex-wrap gap-2">
          {plan.status === 'DRAFT' && (
            <button className="btn-primary" disabled={blocked || busy} onClick={() => go('SUBMITTED', 'Sent to the IE manager for approval')}>
              <ShieldCheck className="h-4 w-4" aria-hidden /> Submit for approval
            </button>
          )}
          {plan.status === 'SUBMITTED' && (
            <>
              <button className="btn-primary" disabled={busy} onClick={() => go('APPROVED', 'Plan approved')}>
                <Check className="h-4 w-4" aria-hidden /> Approve
              </button>
              <button className="btn-secondary" disabled={busy} onClick={() => go('DRAFT', 'Sent back to draft')}>
                Send back to draft
              </button>
            </>
          )}
          {plan.status === 'APPROVED' && (
            <button className="btn-primary" disabled={busy} onClick={() => go('ACTIVE', `Activated — this is now the plan running on ${state.line.name}`)}>
              <Play className="h-4 w-4" aria-hidden /> Activate on {state.line.name}
            </button>
          )}
          {plan.status === 'ACTIVE' && <span className="text-sm text-slate-500">This plan is running on the line. Run the optimiser to propose a change.</span>}
        </div>

        {plan.history.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">History</div>
            <ol className="space-y-1.5 text-xs text-slate-600">
              {plan.history.map((h, i) => (
                <li key={i}>
                  {h.at} · <b>{h.who}</b> · {h.what}
                  {h.comment && <> — “{h.comment}”</>}
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      <section className="card self-start p-5">
        <SectionTitle
          title="IE documents"
          sub="The workbook has the OBD, Summary and Layout sheets laid out like your IE workbook, with live formulas."
        />
        <a className="btn-primary mb-4 w-full justify-center" href={balancingApi.exportUrl(plan.id)} download onClick={() => toast(`Workbook for ${plan.short} downloading`)}>
          <FileSpreadsheet className="h-4 w-4" aria-hidden /> Download workbook (.xlsx)
        </a>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Quick previews</span>
          <button className="btn-ghost btn-sm" onClick={() => DOCS.forEach((d, i) => setTimeout(() => downloadCsv(state, plan, d.id), i * 250))}>
            <Download className="h-3.5 w-3.5" aria-hidden /> All as CSV
          </button>
        </div>
        <ul className="divide-y divide-slate-100">
          {DOCS.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600">
                <FileSpreadsheet className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-slate-800">{d.title}</div>
                <div className="truncate text-xs text-slate-500">{d.desc}</div>
              </div>
              <button className="btn-ghost btn-sm" onClick={() => setPreview(d.id)} aria-label={`Preview ${d.title}`}>
                <Eye className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button
                className="btn-secondary btn-sm"
                onClick={() => {
                  downloadCsv(state, plan, d.id);
                  toast(`${d.title} downloaded`);
                }}
              >
                <Download className="h-3.5 w-3.5" aria-hidden /> CSV
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-slate-400">
          Exports use <b>{plan.short}</b>. Choose another plan above to export it. <Link to="/settings" className="underline">Plan efficiency and ramp-up</Link> come from Factory settings.
        </p>
      </section>

      {preview && (
        <Modal
          title={DOCS.find((d) => d.id === preview)!.title}
          wide
          onClose={() => setPreview(null)}
          footer={
            <button className="btn-primary" onClick={() => downloadCsv(state, plan, preview)}>
              <Download className="h-4 w-4" aria-hidden /> Download CSV
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {docRows(state, plan, preview).map((r, i) => (
                  <tr key={i} className={i ? 'border-t border-slate-100' : 'bg-slate-50'}>
                    {r.map((c, j) =>
                      i ? (
                        <td key={j} className="px-2 py-1.5 text-slate-700">
                          {c}
                        </td>
                      ) : (
                        <th key={j} className="px-2 py-1.5 text-left text-xs font-semibold text-slate-600">
                          {c}
                        </th>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
    </div>
  );
}

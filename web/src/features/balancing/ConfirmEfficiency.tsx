/**
 * Confirms the factory's skill-level efficiencies (POST /settings/:factoryId/confirm, the same as on Factory
 * settings). New skill-based runs then make production plans instead of estimates.
 */
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '@/components/Modal';
import { SkillBall } from '@/features/skill-matrix/levels';
import { useBalancing } from './store';

export function ConfirmEfficiencyButton({ className, children }: { who?: string; className?: string; children: ReactNode }) {
  const { state, confirmEfficiencies } = useBalancing();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = state.settings;

  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <Modal
          title="Confirm skill-level efficiencies"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn-secondary" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await confirmEfficiencies();
                  setBusy(false);
                  setOpen(false);
                }}
              >
                Confirm as IE manager
              </button>
            </>
          }
        >
          <p className="mb-3 text-sm text-slate-600">
            These are the planning efficiencies per skill level in Factory settings. Confirm them only if the IE team has checked them against the floor.
          </p>
          <div className="mb-4 grid grid-cols-4 gap-2 text-center">
            {[1, 2, 3, 4].map((l) => (
              <div key={l} className="rounded-lg bg-slate-50 p-2">
                <div className="flex items-center justify-center gap-1 text-[11px] text-slate-500">
                  <SkillBall level={l} size={14} /> Level {l}
                </div>
                <div className="text-base font-semibold">{s[`effLevel${l}` as 'effLevel1']}%</div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">
            Your name and the time are recorded. Plans already made stay estimates: run again after confirming. To change the values, open{' '}
            <Link to="/settings" className="underline">
              Factory settings
            </Link>
            .
          </p>
        </Modal>
      )}
    </>
  );
}

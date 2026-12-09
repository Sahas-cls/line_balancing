/**
 * Small motion helpers shared by every page.
 *
 *   useCountUp     eases a number from its previous value to the new one
 *   AnimatedValue  counts up the number at the start of a value ("1,312", "96%", "175.1 pcs/h") and keeps its
 *                  format: decimals, thousands separators and any text around it. Anything else is shown as is.
 *   Skeleton       a shimmering placeholder while data loads
 *
 * All of them respect the system's "reduce motion" setting.
 */
import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

export function useCountUp(target: number, duration = 700) {
  const [value, setValue] = useState(() => (reduced() ? target : 0));
  const from = useRef(value);
  useEffect(() => {
    if (!Number.isFinite(target) || reduced()) {
      setValue(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const v = a + (target - a) * ease(t);
      setValue(v);
      from.current = v;
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

/** "−1,312.50 pcs" → prefix "−", number 1312.5, 2 decimals, grouped, suffix " pcs". */
const NUMBER = /^(\D*?)(-?\d{1,3}(?:,\d{3})+|-?\d+)(\.\d+)?(.*)$/s;

export function AnimatedValue({ value }: { value: ReactNode }) {
  if (typeof value === 'number') return <CountUp prefix="" n={value} decimals={decimalsOf(value)} grouped={false} suffix="" />;
  if (typeof value !== 'string' || isValidElement(value)) return <>{value}</>;
  const m = NUMBER.exec(value);
  if (!m) return <>{value}</>;
  const [, prefix = '', int = '', frac = '', suffix = ''] = m;
  const n = Number(int.replace(/,/g, '') + frac);
  if (!Number.isFinite(n)) return <>{value}</>;
  return <CountUp prefix={prefix} n={n} decimals={frac ? frac.length - 1 : 0} grouped={int.includes(',')} suffix={suffix} />;
}

function CountUp({ prefix, n, decimals, grouped, suffix }: { prefix: string; n: number; decimals: number; grouped: boolean; suffix: string }) {
  const v = useCountUp(n);
  const text = grouped
    ? v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : v.toFixed(decimals);
  return (
    <span className="tabular-nums">
      {prefix}
      {text}
      {suffix}
    </span>
  );
}

const decimalsOf = (n: number) => (Number.isInteger(n) ? 0 : Math.min(4, String(n).split('.')[1]?.length ?? 0));

export function Skeleton({ className }: { className?: string }) {
  return <span className={clsx('skeleton block', className)} aria-hidden />;
}

/** A page-shaped placeholder: header, a row of KPI cards and a large card. */
export function PageSkeleton({ kpis = 4 }: { kpis?: number }) {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <div className="space-y-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-3 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Array.from({ length: kpis }, (_, i) => (
          <div key={i} className="card space-y-3 p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-2.5 w-32" />
          </div>
        ))}
      </div>
      <div className="card space-y-3 p-5">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-4" />
        ))}
      </div>
    </div>
  );
}

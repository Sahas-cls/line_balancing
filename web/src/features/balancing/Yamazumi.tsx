/** Station load chart: one stacked bar per operator, coloured by section, with target cycle and pitch lines. */
import { EmptyState } from '@/components/ui';
import { useBalancing } from './store';
import { operatorById, type Evaluation } from './engine';
import { fmt, pct } from './format';
import { sectionDot, sectionHex } from './parts';
import type { Section } from './types';

export function Yamazumi({ ev, onStation, height = 300 }: { ev: Evaluation; onStation: (pos: number) => void; height?: number }) {
  const { state } = useBalancing();
  const st = ev.staffed.slice().sort((a, b) => a.pos - b.pos);
  if (!st.length) return <EmptyState title="No stations" body="This plan has no staffed stations." />;

  const W = Math.max(640, st.length * 52 + 80);
  const H = height;
  const pad = { l: 44, r: 16, t: 16, b: 34 };
  const maxY = Math.max(ev.maxCycle, ev.targetCycle, ev.pitch) * 1.15;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / maxY);
  const bw = (W - pad.l - pad.r) / st.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxY);
  const minLevel = state.settings.minSkillLevel;

  const hline = (v: number, color: string, label: string) => (
    <g className="line-draw">
      <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} stroke={color} strokeWidth={1.5} strokeDasharray="5 4" />
      <text x={pad.l + 4} y={y(v) - 4} fontSize={10} fontWeight={600} fill={color} style={{ stroke: "rgb(var(--surface))" }} strokeWidth={3} paintOrder="stroke">
        {label} {fmt(v, 3)}
      </text>
    </g>
  );

  return (
    <>
      <div className="scroll-thin overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} style={{ minWidth: Math.min(W, 900) }} className="w-full" role="img" aria-label="Station load chart">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} style={{ stroke: "rgb(var(--slate-100))" }} />
              <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize={10} style={{ fill: "rgb(var(--slate-400))" }}>
                {fmt(t, 2)}
              </text>
            </g>
          ))}
          {st.map((s, i) => {
            let acc = 0;
            const x = pad.l + i * bw + bw * 0.18;
            const w = bw * 0.64;
            const isB = s === ev.bottleneck;
            const name = operatorById(state, s.emp)?.name ?? '';
            return (
              <g
                key={s.pos}
                className="group cursor-pointer outline-none"
                onClick={() => onStation(s.pos)}
                role="button"
                tabIndex={0}
                aria-label={`Station ${s.pos}, ${name}, ${fmt(s.cycle, 3)} minutes per piece`}
                onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onStation(s.pos)}
              >
                {/* Hover band behind the bar. */}
                <rect x={pad.l + i * bw} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="#6366f1" className="opacity-0 transition-opacity duration-150 group-hover:opacity-[0.06]" />
                {isB && <rect x={x - 3} y={y(s.cycle) - 3} width={w + 6} height={y(0) - y(s.cycle) + 3} rx={4} fill="none" stroke="#e11d48" strokeWidth={1.5} className="line-draw animate-pulse" />}
                {s.items.map((it) => {
                  const y0 = y(acc + it.min);
                  const h = y(acc) - y0;
                  acc += it.min;
                  return (
                    <rect
                      key={it.no}
                      x={x}
                      y={y0}
                      width={w}
                      height={Math.max(0, h - 1)}
                      rx={2}
                      fill={sectionHex(it.op.section)}
                      opacity={it.level < minLevel || it.invalid ? 0.45 : 1}
                      className="bar-grow transition-[filter] duration-150 group-hover:brightness-110 group-focus-visible:brightness-110"
                      style={{ animationDelay: `${i * 35}ms` }}
                    >
                      <title>{`Op ${it.no} ${it.op.name}\n${pct(it.share)} share · level ${it.invalid ? '?' : it.level} · ${fmt(it.min, 3)} min/pc`}</title>
                    </rect>
                  );
                })}
                <text x={x + w / 2} y={H - pad.b + 14} textAnchor="middle" fontSize={11} style={{ fill: isB ? "#e11d48" : "rgb(var(--slate-600))" }} fontWeight={isB ? 700 : 500}>
                  {s.pos}
                </text>
                <text x={x + w / 2} y={H - pad.b + 26} textAnchor="middle" fontSize={9} style={{ fill: "rgb(var(--slate-400))" }}>
                  {name.split(' ').pop()?.slice(0, 7)}
                </text>
              </g>
            );
          })}
          {hline(ev.targetCycle, '#e11d48', 'Target cycle')}
          {hline(ev.pitch, '#6366f1', 'Pitch')}
        </svg>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        {[...new Set(state.operations.map((o) => o.section))].map((k: Section) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${sectionDot(k)}`} />
            {k}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-0 w-4 border-t-2 border-dashed border-rose-600" />
          Target cycle = 60 ÷ target/h
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0 w-4 border-t-2 border-dashed border-brand-500" />
          Pitch = SMV ÷ operators
        </span>
        <span>Faded = below minimum skill · click a bar for details</span>
      </div>
    </>
  );
}

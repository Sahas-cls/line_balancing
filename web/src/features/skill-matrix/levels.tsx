import clsx from 'clsx';

/** The Excel legend: skill level by efficiency. */
export const LEVELS = [
  { level: 1, text: 'Below 40% efficiency' },
  { level: 2, text: 'Knows the machine, 40–60%' },
  { level: 3, text: 'Knows the machine, 60–80%' },
  { level: 4, text: 'Confident on machine and operation, over 80%' },
] as const;

export const levelText = (level: number | null | undefined) => LEVELS.find((l) => l.level === level)?.text ?? 'No skill';

/**
 * Ball colours per level. Each fill has a darker outline of the same hue, so light fills
 * (yellow, light red) stay visible on white and on the grey row hover.
 */
const BALL_COLORS: Record<0 | 1 | 2 | 3 | 4, { fill: string; stroke: string }> = {
  0: { fill: 'none', stroke: '#ef4444' }, //    red-500 ring, transparent: no skill
  1: { fill: '#fca5a5', stroke: '#dc2626' }, // red-300 / red-600
  2: { fill: '#facc15', stroke: '#a16207' }, // yellow-400 / yellow-700
  3: { fill: '#3b82f6', stroke: '#1d4ed8' }, // blue-500 / blue-700
  4: { fill: '#22c55e', stroke: '#15803d' }, // green-500 / green-700
};

/**
 * Harvey ball, as in the factory's Excel sheet: the circle fills clockwise from 12 o'clock,
 * a quarter per level (1 = ◔ light red, 2 = ◑ yellow, 3 = ◕ blue, 4 = ● green).
 * No level: an empty red ring.
 */
export function SkillBall({ level, size = 18, className }: { level: number | null | undefined; size?: number; className?: string }) {
  const r = 7;
  const c = 8;
  const n = (level ? Math.min(Math.max(Math.round(level), 0), 4) : 0) as 0 | 1 | 2 | 3 | 4;
  const { fill, stroke } = BALL_COLORS[n];
  const filled = n / 4;
  let slice: string | null = null;
  if (filled > 0 && filled < 1) {
    const a = filled * 2 * Math.PI;
    const x = c + r * Math.sin(a);
    const y = c - r * Math.cos(a);
    slice = `M${c} ${c} L${c} ${c - r} A${r} ${r} 0 ${filled > 0.5 ? 1 : 0} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`;
  }
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      className={clsx('shrink-0', className)}
      role="img"
      aria-label={n ? `Level ${n}: ${levelText(n)}` : 'No skill'}
    >
      {/* Unfilled part stays white for contrast on partial balls; the no-skill ring is transparent. */}
      <circle cx={c} cy={c} r={r} fill={n === 0 ? 'none' : n === 4 ? fill : 'white'} />
      {slice && <path d={slice} fill={fill} stroke={stroke} strokeWidth={0.6} strokeLinejoin="round" />}
      <circle cx={c} cy={c} r={r} fill="none" stroke={stroke} strokeWidth={n === 0 ? 1.3 : 1.2} />
    </svg>
  );
}

/** Ball for read-only places (history, import preview). */
export function LevelChip({ level }: { level: number | null }) {
  return (
    <span className="inline-flex align-middle" title={level ? `${level} · ${levelText(level)}` : 'No skill'}>
      <SkillBall level={level} size={16} />
    </span>
  );
}

export function LevelLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      {LEVELS.map((l) => (
        <span key={l.level} className="flex items-center gap-1.5">
          <SkillBall level={l.level} size={16} />
          <b className="font-semibold text-slate-700">{l.level}</b> {l.text}
        </span>
      ))}
      <span className="flex items-center gap-1.5">
        <SkillBall level={null} size={16} /> No skill
      </span>
    </div>
  );
}

/**
 * Quick previews of the IE documents, built in the browser (and downloadable as CSV). The workbook itself
 * (OBD, Summary, Layout as .xlsx) comes from the API: balancingApi.exportUrl().
 */
import { availMinutes, evaluate, operatorById, targetHour } from './engine';
import { fmt, pct } from './format';
import type { BalancingState, Plan } from './types';

export type DocId = 'ob' | 'summary' | 'obd' | 'layout' | 'capacity' | 'bar';

export const DOCS: { id: DocId; title: string; desc: string }[] = [
  { id: 'ob', title: 'Operation bulletin (OB GSD)', desc: 'Operations, machines, SMV, 100% / plan / 50% targets' },
  { id: 'summary', title: 'Style summary', desc: 'Manpower, targets and ramp-up ladder' },
  { id: 'obd', title: 'Operation breakdown (OBD)', desc: 'Skill level, theoretical vs allocated manpower, balance level' },
  { id: 'layout', title: 'Workstation layout', desc: 'Station → operator → operations, two-sided' },
  { id: 'capacity', title: 'Capacity graph', desc: 'Per-operator cycle and hourly capacity' },
  { id: 'bar', title: 'Bar chart data', desc: 'Operator capacity and efficiency' },
];

type Cell = string | number;

export function docRows(s: BalancingState, p: Plan, id: DocId): Cell[][] {
  const ev = evaluate(s, p);
  const { smv, N } = ev;
  const T = targetHour(s);
  const H = availMinutes(s) / 60;
  const planEff = s.settings.planEfficiency / 100;
  const name = (id: string | null) => operatorById(s, id)?.name ?? '';

  switch (id) {
    case 'ob':
      return [
        ['No', 'Operation', 'Machine', 'SMV', '100% tgt/h', `${pct(planEff)} tgt/h`, '50% tgt/h', 'MP @ target'],
        ...s.operations.map((o) => [o.no, o.name, o.machine, o.smv, fmt(60 / o.smv, 1), fmt((60 / o.smv) * planEff, 1), fmt(30 / o.smv, 1), fmt((o.smv * T) / 60, 2)]),
        ['', 'TOTAL', '', fmt(smv, 4)],
        ...(s.offline ?? []).map((o) => [o.no, `${o.name} (not in balancing scope)`, o.machine, o.smv]),
      ];
    case 'summary': {
      const d100 = smv ? (60 * N * H) / smv : 0;
      return [
        ['Style', s.line.styleCode],
        ['Item', s.line.item],
        ['Line', s.line.name],
        ['Total SMV', fmt(smv, 4)],
        ['Operators', N],
        ['100% target / hour', fmt(smv ? (60 * N) / smv : 0, 1)],
        [`100% target / day (${fmt(H, 1)} h)`, fmt(d100, 0)],
        ['Plan efficiency', pct(planEff)],
        ['Plan target / hour', fmt(smv ? ((60 * N) / smv) * planEff : 0, 1)],
        ['Plan target / day', fmt(d100 * planEff, 0)],
        ['Balanced output / hour (this plan)', fmt(ev.output, 1)],
        ['Line balancing efficiency', pct(ev.lbe, 1)],
        [],
        ['Ramp-up day', '% of 100%', 'Pieces'],
        ...s.settings.rampUp.map((r, i) => [`Day ${i + 1}`, `${r}%`, fmt((d100 * r) / 100, 0)]),
      ];
    }
    case 'obd':
      return [
        ['No', 'Operation', 'Grade', 'Machine', 'SMV', '100% tgt/h', 'Theoretical MP', 'Allocated MP', 'Balance level'],
        ...ev.coverage.map((c) => {
          const th = ev.pitch ? c.op.smv / ev.pitch : 0;
          const mp = c.who.reduce((x, st) => x + (st.cycle ? st.items.find((i) => i.no === c.op.no)!.min / st.cycle : 0), 0);
          return [c.op.no, c.op.name, c.op.grade, c.op.machine, c.op.smv, fmt(60 / c.op.smv, 1), fmt(th, 2), fmt(mp, 2), fmt(th ? mp / th : 0, 2)];
        }),
        ['', 'Pitch time', '', '', fmt(ev.pitch, 4)],
      ];
    case 'layout':
      return [
        ['Station', 'Side', 'Operator', 'EPF', 'Operations', 'Machines', 'Std min', 'Cycle min', 'pcs/h'],
        ...ev.stations
          .slice()
          .sort((a, b) => a.pos - b.pos)
          .map((st) => [
            st.pos,
            st.pos % 2 ? 'Left' : 'Right',
            name(st.emp),
            st.emp ?? '',
            st.items.map((i) => `${i.no} ${i.op.name} (${pct(i.share)})`).join(' + '),
            st.machines.join(' + '),
            fmt(st.std, 4),
            fmt(st.cycle, 4),
            fmt(st.emp && st.cycle ? 60 / st.cycle : 0, 1),
          ]),
      ];
    case 'capacity':
      return [
        ['EPF', 'Name', 'Operations', 'Std SMV', 'Cycle (min)', 'With 15% allowance', 'Hourly capacity', 'Eff %'],
        ...ev.staffed.map((st) => [
          st.emp ?? '',
          name(st.emp),
          st.items.map((i) => i.no).join('+'),
          fmt(st.std, 4),
          fmt(st.cycle, 4),
          fmt(st.cycle * 1.15, 4),
          fmt(60 / (st.cycle * 1.15), 1),
          pct(st.std / st.cycle),
        ]),
      ];
    case 'bar':
      return [['EPF', 'Name', 'Capacity (pcs/h)', 'Eff %'], ...ev.staffed.map((st) => [st.emp ?? '', name(st.emp), fmt(60 / st.cycle, 1), pct(st.std / st.cycle)])];
  }
}

export function downloadCsv(s: BalancingState, p: Plan, id: DocId) {
  const csv =
    '﻿' +
    docRows(s, p, id)
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `${s.line.styleCode}_${s.line.name.replace(/\s+/g, '')}_${p.short.replace(/\W+/g, '')}_${id}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

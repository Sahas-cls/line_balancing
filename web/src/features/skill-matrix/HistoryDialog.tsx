import { Modal } from '@/components/Modal';
import { Badge, Spinner } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { LevelChip } from './levels';
import { useHistory, type MatrixRow } from './skill-matrix-api';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function HistoryDialog({ operator, onClose }: { operator: MatrixRow; onClose: () => void }) {
  const history = useHistory(operator.id);
  return (
    <Modal
      wide
      title={`Skill history · ${operator.epf} ${operator.callingName || operator.name}`}
      onClose={onClose}
      footer={<button className="btn-secondary" onClick={onClose}>Close</button>}
    >
      {history.isLoading ? (
        <div className="p-6 text-center"><Spinner /></div>
      ) : history.isError ? (
        <p className="text-sm text-rose-700">{errorMessage(history.error)}</p>
      ) : !history.data?.length ? (
        <p className="text-sm text-slate-500">No rating changes recorded yet.</p>
      ) : (
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">When</th>
              <th className="th">Skill</th>
              <th className="th text-center">Change</th>
              <th className="th">Source</th>
            </tr>
          </thead>
          <tbody>
            {history.data.map((h) => (
              <tr key={h.id} className="border-t border-slate-100">
                <td className="td whitespace-nowrap text-xs text-slate-500">{when(h.changedAt)}</td>
                <td className="td">{h.skill}</td>
                <td className="td whitespace-nowrap text-center">
                  <LevelChip level={h.oldLevel} /> <span className="text-slate-400">→</span> <LevelChip level={h.newLevel} />
                </td>
                <td className="td">{h.source === 'IMPORT' ? <Badge tone="violet">Excel import</Badge> : <Badge>Matrix</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

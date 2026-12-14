/**
 * Skill assessments: time studies recorded in the mobile app. Approvers review the pending ones here (or in the app);
 * approving writes the operator's level on that style operation.
 */
import { useState, type ReactNode } from "react";
import { ArrowRight, Check, MessageSquare, Search, X } from "lucide-react";
import clsx from "clsx";
import {
  Badge,
  EmptyState,
  PageHeader,
  Spinner,
  type Tone,
} from "@/components/ui";
import { Modal } from "@/components/Modal";
import { Pagination } from "@/components/Pagination";
import { useToast } from "@/components/toast";
import { errorMessage } from "@/lib/api";
import { fmt } from "@/lib/format";
import { SkillBall } from "@/features/skill-matrix/levels";
import {
  useAssessment,
  useAssessmentAction,
  useAssessments,
  type AssessmentStatus,
  type AssessmentType,
} from "./assessment-api";

const STATUS: Record<AssessmentStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "slate" },
  PENDING: { label: "Pending approval", tone: "amber" },
  APPROVED: { label: "Approved", tone: "green" },
  REJECTED: { label: "Rejected", tone: "red" },
};
const TYPE: Record<AssessmentType, string> = {
  INITIAL: "Initial",
  REASSESSMENT: "Reassessment",
  TRAINEE: "Trainee",
};
const CHIPS: { key: AssessmentStatus | ""; label: string; count: string }[] = [
  { key: "PENDING", label: "Pending", count: "pending" },
  { key: "APPROVED", label: "Approved", count: "approved" },
  { key: "REJECTED", label: "Rejected", count: "rejected" },
  { key: "", label: "All", count: "" },
];

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";

export function Level({ level }: { level: number | null | undefined }) {
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <SkillBall level={level ?? 0} size={16} />
      {level ? `L${level}` : <span className="text-slate-400">none</span>}
    </span>
  );
}

export function SkillAssessmentPage() {
  const [status, setStatus] = useState<AssessmentStatus | "">("PENDING");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [openId, setOpenId] = useState<number | null>(null);
  const list = useAssessments({ status, q: q.trim(), page, pageSize });
  const counts = list.data?.meta.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <>
      <PageHeader
        eyebrow="Plan"
        title="Skill assessments"
        description="Time studies recorded by IE officers in the mobile app."
      />
      <div className="card">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          {CHIPS.map((c) => (
            <button
              key={c.key || "all"}
              type="button"
              onClick={() => {
                setStatus(c.key);
                setPage(1);
              }}
              className={clsx(
                "rounded-full border px-3 py-1 text-sm font-medium",
                status === c.key
                  ? "border-brand-600 bg-brand-600 text-white shadow-sm shadow-brand-600/30"
                  : "border-slate-300 text-slate-600 hover:bg-slate-50",
              )}
            >
              {c.label}{" "}
              <span className="opacity-70 tabular-nums">
                {c.count ? (counts[c.count] ?? 0) : total}
              </span>
            </button>
          ))}
          <label className="relative ml-auto w-full max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400"
              aria-hidden
            />
            <input
              className="input pl-8"
              placeholder="Search ID, operator, EPF, operation"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>

        {list.isLoading ? (
          <div className="grid place-items-center p-10">
            <Spinner />
          </div>
        ) : !list.data?.data.length ? (
          <EmptyState
            title="No assessments"
            body={
              status === "PENDING"
                ? "Nothing is waiting for approval."
                : "No assessments match these filters."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Operator</th>
                  <th className="px-3 py-2">Operation</th>
                  <th className="px-3 py-2 text-right">Avg cycle</th>
                  <th className="px-3 py-2 text-right">Performance</th>
                  <th className="px-3 py-2">Level</th>
                  <th className="px-3 py-2">Officer</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.data.map((a) => (
                  <tr
                    key={a.id}
                    className="cursor-pointer hover:bg-brand-50/40"
                    onClick={() => setOpenId(a.id)}
                  >
                    <td className="px-3 py-2 font-mono text-xs text-brand-700">
                      {a.code}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">
                        {a.operator.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        EPF {a.operator.epf} · {a.line?.name ?? "—"}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="text-slate-800">{a.operation.name}</div>
                      <div className="text-xs text-slate-500">
                        {a.style.code} · op {a.operation.opNo} · SMV{" "}
                        {fmt(a.smv, 3)}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {a.avgSeconds != null ? `${fmt(a.avgSeconds, 1)} s` : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">
                      {a.performance != null
                        ? `${fmt(a.performance, 1)}%`
                        : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1.5">
                        <Level level={a.previousLevel} />
                        <ArrowRight
                          className="h-3 w-3 text-slate-400"
                          aria-hidden
                        />
                        <Level level={a.proposedLevel} />
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {a.assessedBy.username}
                      <div className="text-slate-400">{when(a.assessedAt)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={STATUS[a.status].tone}>
                        {STATUS[a.status].label}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {list.data && list.data.meta.total > 0 && (
          <Pagination
            page={list.data.meta.page}
            pageSize={list.data.meta.pageSize}
            total={list.data.meta.total}
            pageCount={list.data.meta.pageCount}
            onPage={setPage}
            onPageSize={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
      {openId != null && (
        <AssessmentReport id={openId} onClose={() => setOpenId(null)} />
      )}
    </>
  );
}

function AssessmentReport({
  id,
  onClose,
}: {
  id: number;
  onClose: () => void;
}) {
  const toast = useToast();
  const { data: a, isLoading, error } = useAssessment(id);
  const act = useAssessmentAction(id);
  const [mode, setMode] = useState<"none" | "approve" | "reject">("none");
  const [text, setText] = useState("");
  const [comment, setComment] = useState("");

  const run = async (
    action: Parameters<typeof act.mutateAsync>[0],
    done: string,
  ) => {
    try {
      await act.mutateAsync(action);
      toast(done, { tone: "success" });
      setMode("none");
      setText("");
      setComment("");
    } catch (e) {
      toast(errorMessage(e), { tone: "error" });
    }
  };

  const footer = a?.actions.approve ? (
    mode === "none" ? (
      <div className="flex w-full justify-end gap-2">
        <button
          type="button"
          className="btn-secondary text-rose-700"
          onClick={() => setMode("reject")}
        >
          <X className="h-4 w-4" aria-hidden /> Reject
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setMode("approve")}
        >
          <Check className="h-4 w-4" aria-hidden /> Approve
        </button>
      </div>
    ) : (
      <div className="w-full space-y-2">
        <p className="text-sm text-slate-700">
          {mode === "approve" ? (
            a.proposedLevel > 0 ? (
              <>
                Sets <b>{a.operator.name}</b> on <b>{a.operation.name}</b> (
                {a.style.code}) from{" "}
                {a.previousLevel ? `L${a.previousLevel}` : "no level"} to{" "}
                <b>L{a.proposedLevel}</b>.
              </>
            ) : (
              <>
                Performance is below the L1 cut-off: <b>{a.operator.name}</b>{" "}
                will have no level on <b>{a.operation.name}</b>.
              </>
            )
          ) : (
            "Tell the officer why, so they can re-study it."
          )}
        </p>
        <textarea
          className="input min-h-[64px]"
          placeholder={
            mode === "approve" ? "Comment (optional)" : "Reason (required)"
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setMode("none")}
          >
            Back
          </button>
          {mode === "approve" ? (
            <button
              type="button"
              className="btn-primary"
              disabled={act.isPending}
              onClick={() =>
                run(
                  { kind: "approve", comment: text.trim() || undefined },
                  `${a.code} approved`,
                )
              }
            >
              {act.isPending && <Spinner className="h-3 w-3" />} Approve
            </button>
          ) : (
            <button
              type="button"
              className="btn-danger"
              disabled={act.isPending || text.trim().length < 3}
              onClick={() =>
                run(
                  { kind: "reject", reason: text.trim() },
                  `${a.code} rejected`,
                )
              }
            >
              {act.isPending && <Spinner className="h-3 w-3" />} Reject
            </button>
          )}
        </div>
      </div>
    )
  ) : undefined;

  return (
    <Modal
      title={a ? `${a.code} · ${a.operator.name}` : "Assessment"}
      onClose={onClose}
      wide
      footer={footer}
    >
      {isLoading || !a ? (
        <div className="grid place-items-center p-10">
          {error ? (
            <p className="text-sm text-rose-600">{errorMessage(error)}</p>
          ) : (
            <Spinner />
          )}
        </div>
      ) : (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>
            <Badge>{TYPE[a.type]}</Badge>
            <span className="text-slate-500">
              by {a.assessedBy.username}, {when(a.assessedAt)}
              {a.reviewedBy && (
                <>
                  {" "}
                  · reviewed by {a.reviewedBy.username}, {when(a.reviewedAt)}
                </>
              )}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Fact
              label="Performance"
              value={a.performance != null ? `${fmt(a.performance, 1)}%` : "—"}
            />
            <Fact
              label="Avg cycle"
              value={a.avgSeconds != null ? `${fmt(a.avgSeconds, 2)} s` : "—"}
              sub={`Standard ${fmt(a.standardSeconds, 1)} s (SMV ${fmt(a.smv, 3)})`}
            />
            <Fact
              label="Current level"
              value={<Level level={a.previousLevel} />}
            />
            <Fact
              label="Proposed level"
              value={<Level level={a.proposedLevel} />}
              sub={`Cut-offs ${a.settings.cutoffs.join(" / ")}% (settings v${a.settings.version})`}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">
                Operation
              </div>
              <div className="mt-1 text-slate-800">{a.operation.name}</div>
              <div className="text-xs text-slate-500">
                {a.style.code} · op {a.operation.opNo}
                {a.operation.machineType
                  ? ` · ${a.operation.machineType.code} ${a.operation.machineType.name}`
                  : ""}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">
                Operator
              </div>
              <div className="mt-1 text-slate-800">{a.operator.name}</div>
              <div className="text-xs text-slate-500">
                EPF {a.operator.epf} · {a.line?.name ?? "—"}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-slate-500">
              Cycles · {a.readingCount} used of {a.readings.length} · min{" "}
              {fmt(a.minSeconds, 1)} s · max {fmt(a.maxSeconds, 1)} s
            </div>
            <CycleBars
              readings={a.readings}
              standard={a.standardSeconds}
              avg={a.avgSeconds}
            />
          </div>

          {a.remarks && (
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">
                Officer's remarks
              </div>
              <p className="mt-1 whitespace-pre-wrap text-slate-700">
                {a.remarks}
              </p>
            </div>
          )}
          {a.rejectReason && (
            <p className="rounded-lg bg-rose-50 p-3 text-rose-800">
              <b>Rejected:</b> {a.rejectReason}
            </p>
          )}

          <div>
            <div className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-slate-500">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Comments
            </div>
            {a.comments.length ? (
              <ul className="space-y-2">
                {a.comments.map((c) => (
                  <li key={c.id} className="rounded-lg bg-slate-50 p-2.5">
                    <div className="text-xs text-slate-500">
                      <b className="text-slate-700">{c.user.username}</b> ·{" "}
                      {when(c.createdAt)}
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap text-slate-700">
                      {c.text}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-400">No comments yet.</p>
            )}
            {a.actions.comment && (
              <div className="mt-2 flex gap-2">
                <input
                  className="input"
                  placeholder="Add a comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={!comment.trim() || act.isPending}
                  onClick={() =>
                    run(
                      { kind: "comment", text: comment.trim() },
                      "Comment added",
                    )
                  }
                >
                  Send
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Fact({
  label,
  value,
  sub,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-1 text-lg font-semibold text-slate-900">{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

/** One bar per cycle; dashed lines at the standard time and the average. Excluded cycles are hatched grey. */
function CycleBars({
  readings,
  standard,
  avg,
}: {
  readings: { seq: number; seconds: number; excluded: boolean }[];
  standard: number;
  avg: number | null;
}) {
  const max = Math.max(standard, ...readings.map((r) => r.seconds)) * 1.1;
  const H = 120;
  const y = (s: number) => H - (s / max) * H;
  return (
    <div className="relative rounded-lg border border-slate-200 p-3">
      <div className="relative flex items-end gap-1" style={{ height: H }}>
        {readings.map((r) => (
          <div
            key={r.seq}
            className="flex flex-1 flex-col items-center justify-end"
            title={`Cycle ${r.seq}: ${r.seconds} s${r.excluded ? " (excluded)" : ""}`}
          >
            <div
              className={clsx(
                "w-full max-w-[28px] rounded-t",
                r.excluded ? "bg-slate-200" : "bg-brand-500",
              )}
              style={{ height: (r.seconds / max) * H }}
            />
          </div>
        ))}
        <div
          className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-emerald-500"
          style={{ top: y(standard) }}
        >
          <span className="absolute -top-4 right-0 text-[10px] font-semibold text-emerald-700">
            std {fmt(standard, 1)} s
          </span>
        </div>
        {avg != null && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-700"
            style={{ top: y(avg) }}
          >
            <span className="absolute -top-4 left-0 text-[10px] font-semibold text-slate-700">
              avg {fmt(avg, 1)} s
            </span>
          </div>
        )}
      </div>
      <div className="mt-1 flex gap-1 text-center text-[10px] text-slate-500">
        {readings.map((r) => (
          <div
            key={r.seq}
            className={clsx("flex-1", r.excluded && "line-through")}
          >
            {fmt(r.seconds, 1)}
          </div>
        ))}
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ShieldCheck,
  Sparkles,
  Trash2,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  ChevronLeft,
  Circle,
  UserPlus,
  ArrowRight,
  Clock3,
  CalendarPlus,
  CircleDot,
  Loader2,
  Hand,
  X,
  Play,
  Square,
} from "lucide-react";
import type { AgentPlan, StepStatus } from "../assistant/engine";
import type { Decision } from "../assistant/assistant";
import type { Choice } from "../assistant/interaction";
import type { Registration } from "../assistant/registration";
import type { Schedule } from "../lib/schedule";
import { ImageRequest } from "./vision";

export type Turn = Partial<
  Pick<Decision, "reply" | "suggestions" | "tool" | "schedule" | "options">
> & {
  question?: string;
  imageRequest?: string;
  imageAnalysis?: boolean;
  provider?: string;
  providerError?: string;
  details?: string;
  destination?: Decision["view"];
  progress?: string;
  activity?: string[];
  /** Cleo's plan for a screen task, ticked off as it acts. */
  plan?: { label: string; status: StepStatus }[];
  /** Cleo finished the draft and the server review; only the user's confirmation remains. */
  confirm?: boolean;
};
export type Confirmation = {
  onConfirm: () => void;
  onCancel: () => void;
};

const stepIcons = {
  pending: Circle,
  running: Loader2,
  waiting: Hand,
  done: Check,
  skipped: CircleDot,
  failed: X,
};
const planTitles = {
  running: "Cleo is working",
  waiting: "Waiting for you",
  done: "Plan finished",
  stopped: "Plan stopped",
  failed: "Plan stopped",
};
export function AgentPlanCard({
  plan,
  onStop,
  onResume,
  onDismiss,
}: {
  plan: AgentPlan;
  onStop: () => void;
  onResume: () => void;
  onDismiss: () => void;
}) {
  const done = plan.steps.filter((s) => s.status === "done").length;
  return (
    <section
      className={"agent-plan " + plan.status}
      aria-label="Cleo plan"
      aria-live="polite"
    >
      <div className="choice-heading">
        <Sparkles />
        {planTitles[plan.status]}
        <small>
          {done} of {plan.steps.length}
        </small>
      </div>
      <ol>
        {plan.steps.map((step, i) => {
          const Icon = stepIcons[step.status];
          return (
            <li key={i} className={step.status}>
              <Icon aria-hidden="true" />
              <span>
                {step.label}
                {step.note && <small>{step.note}</small>}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="option-actions">
        {plan.status === "running" && (
          <button onClick={onStop}>
            <Square /> Stop plan
          </button>
        )}
        {plan.status === "waiting" && (
          <button onClick={onResume}>
            <Play /> Continue plan
          </button>
        )}
        {plan.status !== "running" && (
          <button onClick={onDismiss}>Dismiss</button>
        )}
      </div>
    </section>
  );
}
type Ask = (text: string, choice?: Choice) => void;

function Waiting({ label }: { label?: string }) {
  return (
    <div role="status" className="agent-wait">
      <span className="pulses" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {label || "Thinking…"}
    </div>
  );
}

function Intake({
  registration,
  ask,
}: {
  registration: Registration;
  ask: Ask;
}) {
  const fields = [
    ["name", "Full name"],
    ["phone", "Phone number"],
    ["dob", "Date of birth"],
  ];
  return (
    <div
      className="choice-box intake"
      role="group"
      aria-label="New patient details"
    >
      <div className="choice-heading">
        <UserPlus />
        New patient<small>{Object.keys(registration.data).length} of 3</small>
      </div>
      {fields.map(([key, label]) => (
        <div className="intake-field" key={key}>
          {registration.data[key] ? (
            <Check aria-label="Received" />
          ) : (
            <Circle aria-label="Needed" />
          )}
          {label}
          {registration.data[key] && <small>Received</small>}
        </div>
      ))}
      <div className="option-actions">
        <button onClick={() => ask("Open form", { kind: "manual" })}>
          Open form <ArrowUpRight />
        </button>
        <button onClick={() => ask("Cancel registration", { kind: "cancel" })}>
          Cancel
        </button>
      </div>
    </div>
  );
}

const pageSize = 4;
function ScheduleCard({ schedule: s, ask }: { schedule: Schedule; ask?: Ask }) {
  const [tab, setTab] = useState(s.tab);
  const [page, setPage] = useState(0);
  const [selected, select] = useState<number>(
    s.availability.length === 1 ? s.availability[0].id : undefined,
  );
  const start = page * pageSize;
  const open = tab === "open";
  const total = open ? s.availability.length : s.visits.length;
  const doc = open && s.availability.find((d) => d.id === selected);
  function change(next: Schedule["tab"]) {
    setTab(next);
    setPage(0);
    select(s.availability.length === 1 ? s.availability[0].id : undefined);
  }
  return (
    <div
      className="choice-box schedule-card"
      role="group"
      aria-label="Appointment results"
    >
      <div className="choice-heading">
        <CalendarDays />
        {s.dayLabel}
        <small>IST · 30 min</small>
      </div>
      <div className="result-switch">
        <button aria-pressed={!open} onClick={() => change("booked")}>
          Booked <b>{s.visits.length}</b>
        </button>
        <button aria-pressed={open} onClick={() => change("open")}>
          Available <b>{s.openCount}</b>
        </button>
      </div>
      {!open &&
        s.visits.slice(start, start + pageSize).map((v) => (
          <div className="visit-result" key={v.id}>
            <time>{v.slot}</time>
            <div>
              {v.patient}
              <small>
                Dr. {v.doctor} · #{v.id}
              </small>
              <small>{v.status}</small>
            </div>
          </div>
        ))}
      {!open && total === 0 && (
        <div className="empty-results">No matching appointments.</div>
      )}
      {open && !s.openCount && (
        <div className="empty-results">No available slots for this date.</div>
      )}
      {open && !!s.openCount && !doc && (
        <>
          <small>Choose a doctor to see times</small>
          {s.availability.slice(start, start + pageSize).map((d) => (
            <button
              className="doctor-result"
              key={d.id}
              disabled={!d.times.length}
              onClick={() => select(d.id)}
            >
              Dr. {d.name}
              <b>{d.times.length}</b>
              <ChevronRight />
            </button>
          ))}
        </>
      )}
      {doc && !!s.openCount && (
        <>
          {s.availability.length > 1 ? (
            <button className="back-doctors" onClick={() => select(undefined)}>
              <ChevronLeft />
              Dr. {doc.name}
            </button>
          ) : (
            <strong>Dr. {doc.name}</strong>
          )}
          {ask && s.canBook && <small>Pick a time to start a booking</small>}
          <div className="time-options">
            {doc.times.map((slot) =>
              ask && s.canBook ? (
                <button
                  key={slot}
                  onClick={() =>
                    ask(
                      "Book Dr. " + doc.name + " on " + s.day + " at " + slot,
                      {
                        kind: "book",
                        day: s.day,
                        doctor: doc.id,
                        slot,
                        patient: s.patientId,
                      },
                    )
                  }
                >
                  {slot}
                </button>
              ) : (
                <time key={slot}>{slot}</time>
              ),
            )}
          </div>
        </>
      )}
      {!doc && total > pageSize && (!open || !!s.openCount) && (
        <div className="result-pages">
          <button
            aria-label="Previous results"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </button>
          {start + 1}–{Math.min(start + pageSize, total)} of {total}
          <button
            aria-label="Next results"
            disabled={start + pageSize >= total}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
      {ask && (
        <div className="option-actions">
          <button
            onClick={() =>
              ask(
                s.dayLabel === "Tomorrow"
                  ? "What about today?"
                  : "What about tomorrow?",
                {
                  kind: "check",
                  doctor: doc?.id ?? s.doctorId,
                  patient: s.patientId,
                  tab,
                },
              )
            }
          >
            {s.dayLabel === "Tomorrow" ? "Check today" : "Check tomorrow"}{" "}
            <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}

export function Conversation({
  thread,
  busy,
  ask,
  registration,
  confirmation,
}: {
  thread: Turn[];
  busy: boolean;
  ask?: Ask;
  registration?: Registration;
  confirmation?: Confirmation;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const last = end.current?.previousElementSibling;
    if (
      last &&
      !thread.at(-1)?.activity &&
      last.clientHeight > (end.current?.closest(".chat")?.clientHeight || 0)
    )
      last.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "nearest" });
  }, [thread, busy]);
  return (
    <div className="transcript" role="log" aria-label="Conversation with Cleo">
      {thread.map(
        (
          {
            question,
            imageRequest,
            imageAnalysis,
            reply,
            tool,
            provider,
            providerError,
            details,
            progress,
            activity,
            plan,
            schedule,
            suggestions,
            options,
            destination,
            confirm,
          },
          i,
        ) => {
          const current = i === thread.length - 1;
          const pending = busy && current;
          const respond = current && !pending ? ask : undefined;
          return (
            <div key={i} className="turn">
              {question && <article>{question}</article>}
              <div className="byline">
                <Sparkles /> Cleo{" "}
                {provider && (
                  <small className="provider-badge">{provider}</small>
                )}
              </div>
              {providerError && (
                <small role="status" className="fallback">
                  {providerError}
                </small>
              )}
              {!!plan?.length && (
                <section
                  className="agent-plan inline"
                  aria-label="Cleo plan"
                  aria-live="polite"
                >
                  <div className="choice-heading">
                    <Sparkles />
                    Plan
                    <small>
                      {plan.filter((s) => s.status === "done").length} of{" "}
                      {plan.length}
                    </small>
                  </div>
                  <ol>
                    {plan.map((step, index) => {
                      // A finished turn never keeps a spinner.
                      const status =
                        !pending && step.status === "running"
                          ? "skipped"
                          : step.status;
                      const Icon = stepIcons[status];
                      return (
                        <li key={index} className={status}>
                          <Icon aria-hidden="true" />
                          <span>{step.label}</span>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              )}
              {!!activity?.length && (
                <details className="agent-actions" open={pending}>
                  <summary>
                    {activity.length} {activity.length === 1 ? "step" : "steps"}
                  </summary>
                  <ol>
                    {activity.map((step, index) => (
                      <li key={index}>{step}</li>
                    ))}
                  </ol>
                </details>
              )}
              {pending ? (
                <Waiting label={progress} />
              ) : (
                <>
                  {tool && (current || tool !== "Waiting for your answer") && (
                    <div className="tool-note">
                      {tool === "Waiting for approval" ? (
                        <ShieldCheck />
                      ) : (
                        <Check />
                      )}
                      {tool}
                    </div>
                  )}
                  {reply && <p>{reply}</p>}
                  {respond && imageRequest && (
                    <ImageRequest request={imageRequest} run={respond} />
                  )}
                  {details && <div className="result-details">{details}</div>}
                  {current && confirm && confirmation && (
                    <div
                      className="choice-box confirm-box"
                      role="group"
                      aria-label="Confirm change"
                    >
                      <div className="choice-heading">
                        <ShieldCheck />
                        Your confirmation
                      </div>
                      <div className="option-actions">
                        <button
                          className="primary"
                          onClick={confirmation.onConfirm}
                        >
                          Confirm and save <Check />
                        </button>
                        <button onClick={confirmation.onCancel}>Cancel</button>
                      </div>
                    </div>
                  )}
                  {providerError && !imageAnalysis && respond && (
                    <button
                      className="next-step"
                      onClick={() => respond(question)}
                    >
                      Retry request <ArrowRight />
                    </button>
                  )}
                  {schedule && (
                    <ScheduleCard
                      key={question + schedule.day}
                      schedule={schedule}
                      ask={respond}
                    />
                  )}
                  {respond && destination && (
                    <button
                      className="next-step"
                      onClick={() =>
                        respond("Open " + (schedule ? "schedule" : "results"), {
                          kind: "view",
                          view: destination,
                        })
                      }
                    >
                      Open {schedule ? "schedule" : "results"}
                      <ArrowUpRight />
                    </button>
                  )}
                  {respond && options?.length > 0 && (
                    <div
                      className="choice-box picker"
                      role="group"
                      aria-label="Choose an option"
                    >
                      {options.map((option) => (
                        <button
                          key={option.command}
                          onClick={() =>
                            respond(option.command, {
                              kind: "select",
                              decision: option.decision,
                            })
                          }
                        >
                          {option.label}
                          <ChevronRight />
                        </button>
                      ))}
                    </div>
                  )}
                  {respond && !registration && suggestions?.length > 0 && (
                    <div
                      className="choice-box picker"
                      role="group"
                      aria-label="Suggested actions"
                    >
                      {suggestions.map((text, index) => {
                        const Icon =
                          [CalendarDays, Clock3, UserPlus][index] ||
                          CalendarPlus;
                        return (
                          <button key={text} onClick={() => respond(text)}>
                            <Icon />
                            {text}
                            <ChevronRight />
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {respond && registration && (
                    <Intake registration={registration} ask={respond} />
                  )}
                </>
              )}
            </div>
          );
        },
      )}
      <div ref={end} />
    </div>
  );
}

export function DraftChoice({
  fields,
  decide,
}: {
  fields: string[];
  decide: (replace: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="draft-choice"
      ref={dialog}
      aria-labelledby="draft-choice-title"
      aria-describedby="draft-choice-body"
      onCancel={(e) => {
        e.preventDefault();
        decide(false);
      }}
    >
      <div className="choice-heading">
        <Sparkles />
        Cleo
      </div>
      <h2 id="draft-choice-title">Replace draft details?</h2>
      <p id="draft-choice-body">
        Use your latest message to update the{" "}
        {new Intl.ListFormat("en").format(
          fields.map((field) => field.toLowerCase()),
        )}
        ? You’ll still review the form before saving.
      </p>
      <div className="option-actions">
        <button onClick={() => decide(false)}>Keep draft</button>
        <button className="primary" onClick={() => decide(true)}>
          Use new details
        </button>
      </div>
    </dialog>
  );
}

type Approval = { word?: string; title: string; detail: string };
export function ApprovalBox({
  approval,
  phrase,
  onChange,
}: {
  approval: Approval;
  phrase: string;
  onChange: (value: string) => void;
}) {
  const deleting = approval.word === "DELETE";
  const Icon = deleting ? Trash2 : ShieldCheck;
  return (
    <div className={"approval" + (deleting ? " destructive" : "")}>
      <h3>
        <Icon />
        {approval.title}
      </h3>
      <p id="approval-detail">{approval.detail}</p>
      {approval.word && (
        <>
          <label htmlFor="approval-phrase">
            Type <code>{approval.word}</code> to continue
          </label>
          <input
            id="approval-phrase"
            aria-describedby="approval-detail"
            autoComplete="off"
            spellCheck={false}
            maxLength={20}
            required
            value={phrase}
            onChange={(e) => onChange(e.target.value)}
          />
        </>
      )}
      <small>Only you can approve this request. Expires in 5 minutes.</small>
    </div>
  );
}

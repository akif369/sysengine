import {
  ArrowLeft,
  CalendarPlus,
  CalendarDays,
  ListChecks,
  Pencil,
  Plus,
} from "lucide-react";
import { Row } from "../lib/client";
import { statuses } from "../../shared/workflow.mjs";
import { displayDate, displayTime } from "./preferences";
export function Timeline({ patient, db, open, back, readOnly, prefs }: Row) {
  const date = (day: string) => displayDate(day, prefs);
  const visits = db.appointments.filter((a: Row) => a.patient === patient.id);
  const tasks = db.tasks.filter((t: Row) => t.patient === patient.id);
  const events: Row[] = [
    ...visits.map((a: Row) => ({ ...a, kind: "visit" })),
    ...tasks.map((t: Row) => ({ ...t, kind: "task" })),
  ];
  events.sort((a, b) =>
    (b.day + (b.slot || "")).localeCompare(a.day + (a.slot || "")),
  );
  return (
    <div className="record">
      <button onClick={back}>
        <ArrowLeft />
        All patients
      </button>
      <div className="box pad">
        <div className="row">
          <div>
            <h2>{patient.name}</h2>
            <small>
              Patient #{patient.id} · Registered {date(patient.created)}
            </small>
          </div>
          {!readOnly && (
            <button
              aria-label={"Edit patient #" + patient.id}
              onClick={() => open("Patient", patient)}
            >
              <Pencil />
              Edit
            </button>
          )}
        </div>
        <div className="facts">
          <div>
            <small>Phone</small>
            {patient.phone}
          </div>
          <div>
            <small>Date of birth</small>
            {date(patient.dob)}
          </div>
          <div>
            <small>Completed visits</small>
            {visits.filter((a: Row) => a.status === "Completed").length}
          </div>
        </div>
        {!readOnly && (
          <div className="record-actions">
            <button
              className="primary"
              onClick={() => open("Appointment", { patient: patient.id })}
            >
              <CalendarPlus />
              Book visit
            </button>
            <button onClick={() => open("Follow-up", { patient: patient.id })}>
              <Plus />
              Add follow-up
            </button>
          </div>
        )}
      </div>
      <div className="box">
        <h3 className="tools">Patient history</h3>
        {events.length === 0 && (
          <p className="pad">No visits or follow-ups yet.</p>
        )}
        {events.map((e) => {
          const visit = e.kind === "visit";
          return (
            <div className="entry" key={e.kind + e.id}>
              {visit ? <CalendarDays /> : <ListChecks />}
              <div>
                {visit
                  ? "Dr. " +
                    db.doctors.find((d: Row) => d.id === e.doctor)?.name
                  : e.title}
                <small>
                  {date(e.day)} · {visit ? displayTime(e.slot, prefs) + " IST" : e.owner}
                </small>
              </div>
              <em
                className={
                  "status t" +
                  (visit
                    ? statuses.indexOf(e.status)
                    : e.done
                      ? 3
                      : e.day < db.today
                        ? 4
                        : 1)
                }
              >
                {visit
                  ? e.status
                  : e.done
                    ? "Done"
                    : e.day < db.today
                      ? "Overdue"
                      : "Open"}
              </em>
              {!readOnly && (visit || !e.done) && (
                <button
                  aria-label={
                    visit
                      ? "View appointment #" + e.id
                      : "Mark done · follow-up #" + e.id
                  }
                  onClick={() =>
                    visit
                      ? open("Appointment", e)
                      : open("Complete", { id: e.id })
                  }
                >
                  {visit ? "View" : "Mark done"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function matchesTask(t: Row, scope: string, today: string, user: Row) {
  return (
    scope === "All" ||
    (scope === "Done"
      ? t.done
      : !t.done &&
        (scope === "Open" ||
          (scope === "Mine" && t.owner === user.name) ||
          (scope === "Due today" && t.day === today) ||
          (scope === "Overdue" && t.day < today)))
  );
}
export function DueFilters({ scope, setScope, tasks, today, user }: Row) {
  return (
    <div className="tabs">
      {["Open", "Mine", "Due today", "Overdue", "Done", "All"].map((tab) => (
        <button
          key={tab}
          className={scope === tab ? "chosen" : ""}
          onClick={() => setScope(tab)}
        >
          {tab}
          <small>
            {tasks.filter((t: Row) => matchesTask(t, tab, today, user)).length}
          </small>
        </button>
      ))}
    </div>
  );
}

import { useState } from "react";
import { displayTime } from "./preferences";
import {
  ArrowRight,
  CalendarDays,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Hospital,
  ListChecks,
  Plus,
  Stethoscope,
  UserPlus,
  Users,
  Activity,
} from "lucide-react";
import { shift } from "../assistant/parse";
import { scheduleFor } from "../lib/schedule";
import type { Row } from "../lib/client";

const portraits = [
  "Anjali Shah",
  "Vikram Patel",
  "Sarah Thomas",
  "Arjun Mehta",
  "Neha Kapoor",
  "Rohan Das",
];
export function Portrait({ doctor, demo }: { doctor: Row; demo: boolean }) {
  const i = demo ? portraits.indexOf(doctor.name) : -1;
  return (
    <i aria-hidden className="portrait">
      {i < 0 ? (
        doctor.name
          .split(" ")
          .slice(0, 2)
          .map((s: string) => s[0])
          .join("")
      ) : (
        <i
          style={{
            backgroundPosition:
              (i % 3) * 50 + "% " + Math.floor(i / 3) * 100 + "%",
          }}
        />
      )}
    </i>
  );
}

export function Doctors({ db, doctors, book }: Row) {
  const availability = scheduleFor(db, db.today).availability;
  const readonly = db.user.role === "Doctor";
  return (
    <div className="doctor-grid">
      {!doctors.length && <p>No matching records</p>}
      {doctors.map((d: Row) => {
        const slots = availability.find((a) => a.id === d.id)?.times.length;
        const state = !d.active
          ? "Inactive"
          : slots === undefined
            ? "Active"
            : slots
              ? "Available"
              : "No slots today";
        return (
          <div className="doctor-card" key={d.id}>
            <div className="headshot">
              <Portrait doctor={d} demo={db.demo} />
              <em
                className={
                  "availability " + (slots || state === "Active" ? "" : "away")
                }
              >
                {state}
              </em>
            </div>
            <div className="doctor-caption">
              <strong>Dr. {d.name}</strong>
              <small>{d.department}</small>
            </div>
            <div className="doctor-foot">
              9 AM – 5 PM
              {!readonly && (
                <button disabled={!d.active} onClick={() => book(d.id)}>
                  Book <ArrowRight />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
const palette = [
  "var(--chart-blue)",
  "#40c398",
  "#f3b349",
  "#ff8083",
  "#9a82ed",
  "#38b6d3",
];
const date = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(iso + "T12:00").toLocaleDateString("en-IN", options);
function Range({ value, set, label }: Row) {
  return (
    <select
      className="range"
      aria-label={label}
      value={value}
      onChange={(e) => set(+e.target.value)}
    >
      {[1, 7, 14, 30]
        .filter((n) => label !== "Trend period" || n === 7 || n === 14)
        .map((n) => (
          <option value={n} key={n}>
            {n === 1 ? "Today" : "Last " + n + " days"}
          </option>
        ))}
    </select>
  );
}

function Trends({ visits, db, showDay }: Row) {
  const [range, set] = useState(7);
  const keys = ["Visits", "Completed", "New patients"];
  const data = Array.from({ length: range }, (_, i) => {
    const day = shift(db.today, i - range + 1);
    const rows = visits.filter((a: Row) => a.day === day);
    return {
      day,
      counts: [
        rows.length,
        rows.filter((a: Row) => a.status === "Completed").length,
        db.patients.filter((p: Row) => p.created === day).length,
      ],
    };
  });
  const tick = Math.max(
    1,
    Math.ceil(Math.max(...data.flatMap((d) => d.counts)) / 4),
  );
  return (
    <div className="box widget trends">
      <div className="row">
        <h3>Visit trends</h3>
        <Range value={range} set={set} label="Trend period" />
      </div>
      <div className="plot">
        {[4, 3, 2, 1, 0].map((n) => (
          <div key={n} className="gridline" style={{ bottom: n * 25 + "%" }}>
            <span>{tick * n}</span>
          </div>
        ))}
        {data.map(({ day, counts }, i) => {
          const label =
            date(day, { month: "short", day: "numeric" }) +
            " · " +
            keys.map((k, j) => counts[j] + " " + k.toLowerCase()).join(", ");
          return (
            <button
              key={day}
              title={label}
              aria-label={label}
              onClick={() => showDay(day)}
            >
              {counts.map((v, j) => (
                <i
                  key={j}
                  style={{
                    height: (25 * v) / tick + "%",
                    background: palette[j],
                  }}
                />
              ))}
              <small>
                {range === 7
                  ? date(day, { weekday: "short" })
                  : i % 2 === 1
                    ? Number(day.slice(-2))
                    : ""}
              </small>
            </button>
          );
        })}
      </div>
      <div className="legend">
        {keys.map((k, j) => (
          <div key={k}>
            <i style={{ background: palette[j] }} />
            {k}
          </div>
        ))}
      </div>
    </div>
  );
}

function Departments({ db, visits }: Row) {
  const [range, set] = useState(7);
  const start = shift(db.today, 1 - range);
  const counts = new Map<string, number>();
  const departments = new Map<number, string>(
    db.doctors.map((d: Row) => [d.id, d.department]),
  );
  const period = visits.filter((a: Row) => a.day >= start && a.day <= db.today);
  for (const v of period) {
    const name = departments.get(v.doctor) || "Other";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const data = Array.from(counts).sort((a, b) => b[1] - a[1]);
  if (data.length > 5)
    data.push(["Other", data.splice(4).reduce((sum, d) => sum + d[1], 0)]);
  const max = Math.max(1, ...data.map(([, v]) => v)) + 1;
  return (
    <div className="box widget dept-widget">
      <div className="row">
        <h3>Visits by department</h3>
        <Range label="Department period" value={range} set={set} />
      </div>
      {!data.length ? (
        <p className="no-data">No visits in this period.</p>
      ) : (
        <div className="dept-chart">
          <div className="rings">
            <svg viewBox="0 0 200 200" aria-hidden>
              {data.map(([name, v], i) => (
                <g
                  key={name}
                  transform="rotate(-90 100 100)"
                  fill="none"
                  strokeWidth="8"
                >
                  <circle
                    cx="100"
                    cy="100"
                    r={94 - i * 12}
                    stroke="var(--chart-track)"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r={94 - i * 12}
                    stroke={palette[i]}
                    pathLength="100"
                    strokeDasharray={(v / max) * 100 + " 100"}
                    strokeLinecap="round"
                  />
                </g>
              ))}
            </svg>
            <div>
              {period.length}
              <small>Total</small>
            </div>
          </div>
          <div className="legend">
            {data.map(([name, v], i) => (
              <div key={name}>
                <i style={{ background: palette[i] }} />
                {name}
                <b>{v}</b>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Calendar({ day, change, db, showDay, open, visits, prefs }: Row) {
  const first = day.slice(0, 8) + "01";
  const month = new Date(first + "T12:00");
  const offset = month.getDay();
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const items = visits.filter((a: Row) => a.day === day);
  const dates = new Set(visits.map((a: Row) => a.day));
  const move = (n: number) =>
    change(n < 0 ? shift(first, -1) : shift(first, end));
  return (
    <div className="calendar">
      <div className="row">
        <h3>{date(day, { month: "long", year: "numeric" })}</h3>
        <button aria-label="Previous month" onClick={() => move(-1)}>
          <ChevronLeft />
        </button>
        <button aria-label="Next month" onClick={() => move(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="month-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <small key={d}>{d}</small>
        ))}
        {Array.from({ length: offset }, (_, i) => (
          <i key={i} />
        ))}
        {Array.from({ length: end }, (_, i) => {
          const iso = shift(first, i);
          return (
            <button
              key={iso}
              aria-label={iso}
              aria-pressed={day === iso}
              className={dates.has(iso) ? "occupied" : ""}
              onClick={() => change(iso)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="agenda">
        <div className="row">
          <button className="view-day" onClick={() => showDay(day)}>
            {date(day, { weekday: "long", day: "numeric", month: "short" })}
          </button>
          {db.user.role !== "Doctor" && (
            <button
              className="primary"
              disabled={day < db.today}
              aria-label="New appointment"
              title="New appointment"
              onClick={() => open("Appointment", { day })}
            >
              <Plus />
            </button>
          )}
        </div>
        <div className="day-list" key={day}>
          {items.length ? (
            items.map((a: Row) => (
              <button
                className="event"
                key={a.id}
                onClick={() => open("Appointment", a)}
              >
                <time>{displayTime(a.slot, prefs)}</time>
                <div>
                  {db.patients.find((p: Row) => p.id === a.patient)?.name}
                  <small>
                    Dr. {db.doctors.find((d: Row) => d.id === a.doctor)?.name}
                  </small>
                </div>
              </button>
            ))
          ) : (
            <div className="no-data">
              <CalendarDays />
              No appointments scheduled
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function Dashboard({ db, day, change, open, go, queue, scope, prefs }: Row) {
  const { patients, doctors, user, today, staff, tasks, appointments } = db;
  const readOnly = user.role === "Doctor";
  const visits = appointments.filter((a: Row) => a.status !== "Cancelled");
  const now = visits.filter((a: Row) => a.day === today);
  const available = scheduleFor(db, today).availability;
  const showDay = (d: string) => {
    go(2);
    change(d);
  };
  const waiting = now.filter((a: Row) => a.status === "Waiting").length;
  const metrics = [
    {
      icon: Users,
      label: "Patients",
      value: patients.length,
      action: () => go(1),
    },
    ...(!readOnly
      ? [
          {
            icon: Hospital,
            label: "Staff members",
            value: staff.filter((s: Row) => s.active).length,
            action: () => go(5),
          },
        ]
      : []),
    {
      icon: Stethoscope,
      label: "Doctors",
      value: doctors.filter((d: Row) => d.active).length,
      action: () => go(3),
    },
    {
      icon: CalendarDays,
      label: "Visits today",
      value: now.length,
      action: () => go(2),
    },
    {
      icon: Clock3,
      label: "Waiting",
      value: waiting,
      action: () => {
        go(7);
        queue("Waiting");
      },
    },
  ];
  const reports = [
    {
      icon: UserPlus,
      label: "New patients",
      value: patients.filter((p: Row) => p.created === today).length,
      action: () => {
        go(1);
        scope("New today");
      },
    },
    {
      icon: Activity,
      label: "In consultation",
      value: now.filter((v: Row) => v.status === "In consultation").length,
      action: () => {
        go(7);
        queue("In consultation");
      },
    },
    {
      icon: CheckCheck,
      label: "Completed visits",
      value: now.filter((v: Row) => v.status === "Completed").length,
      action: () => {
        go(7);
        queue("Completed");
      },
    },
    ...(!readOnly
      ? [
          {
            icon: ListChecks,
            label: "Follow-ups due",
            value: tasks.filter((t: Row) => !t.done && t.day === today).length,
            action: () => {
              go(4);
              scope("Due today");
            },
          },
        ]
      : []),
  ];
  return (
    <div className="dashboard">
      <div className="stats">
        {metrics.map(({ icon: Icon, label, value, action }) => (
          <button className="stat" key={label} onClick={action}>
            <i>
              <Icon />
            </i>
            <div>
              <strong>{value}</strong>
              <small>{label}</small>
            </div>
          </button>
        ))}
      </div>
      <div className="dash-grid">
        <Trends db={db} visits={visits} showDay={showDay} />
        <Departments db={db} visits={visits} />
        <Calendar
          db={db}
          prefs={prefs}
          day={day}
          change={change}
          open={open}
          showDay={showDay}
          visits={visits}
        />
        <div className="box widget rota">
          <div className="row">
            <h3>Doctor schedule</h3>
            <button className="link" onClick={() => go(3)}>
              View all <ArrowRight />
            </button>
          </div>
          {doctors
            .filter(
              (d: Row) => d.active && (!readOnly || d.id === user.doctor_id),
            )
            .slice(0, 4)
            .map((d: Row) => {
              const times = available.find((a) => a.id === d.id)?.times;
              return (
                <button
                  className="roster"
                  key={d.id}
                  onClick={() =>
                    readOnly ? go(2) : open("Appointment", { doctor: d.id })
                  }
                >
                  <Portrait doctor={d} demo={db.demo} />
                  <div>
                    Dr. {d.name}
                    <small>{d.department}</small>
                  </div>
                  <div>
                    <em
                      className={
                        "availability " + (times?.length ? "" : "away")
                      }
                    >
                      {times?.length ? "Available" : "No slots"}
                    </em>
                    <small>
                      {times?.length ? "Next · " + times[0] : "Today"}
                    </small>
                  </div>
                </button>
              );
            })}
          {!doctors.some((d: Row) => d.active) && (
            <p className="no-data">No active doctors</p>
          )}
        </div>
        <div className="box widget report">
          <div className="row">
            <h3>Today’s report</h3>
            <small>{date(today, { month: "short", day: "numeric" })}</small>
          </div>
          {reports.map(({ icon: Icon, label, value, action }) => (
            <button key={label} onClick={action}>
              <i>
                <Icon />
              </i>
              {label}
              <b>{value}</b>
              <ArrowRight />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

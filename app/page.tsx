"use client";
import { useState, useRef, useEffect } from "react";
import { useForm } from "react-hook-form";
import { motion, useReducedMotion } from "motion/react";
import {
  LayoutDashboard,
  Users,
  CalendarDays,
  Stethoscope,
  ListChecks,
  Settings,
  Search,
  PanelRight,
  Plus,
  ArrowUp,
  ArrowUpRight,
  Sparkles,
  UserPlus,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  X,
  Menu,
  Clock3,
  Activity,
  ChevronsUpDown,
  ArrowRight,
  Hospital,
  LogOut,
  PanelLeft,
  ClipboardList,
  Check,
} from "lucide-react";
import { shift, parse, wait } from "./agent";
import { api, ApiError, Row } from "./client";
import { Login, Staff, Account } from "./accounts";
import { statuses, transitions, reserved, queueActions } from "./workflow.mjs";
import "./operations.css";
import { Timeline, DueFilters, matchesTask } from "./timeline";
import { RefreshCw } from "lucide-react";
const pages = [
  "Dashboard",
  "Patients",
  "Appointments",
  "Doctors",
  "Follow-ups",
  "Staff",
  "Settings",
  "Visit queue",
];
const icons = [
  LayoutDashboard,
  Users,
  CalendarDays,
  Stethoscope,
  ListChecks,
  Hospital,
  Settings,
  Activity,
];
const labels: Row = {
  name: "Full name",
  dob: "Date of birth",
  phone: "Phone number",
  doctor: "Doctor",
  patient: "Patient",
  day: "Date",
  slot: "Time · IST",
  status: "Status",
  title: "Task",
  owner: "Assigned to",
};
const fields: Row = {
  Patient: ["name", "phone", "dob"],
  Appointment: ["patient", "doctor", "day", "slot", "status"],
  "Follow-up": ["patient", "title", "owner", "day"],
  Complete: [],
};
const initials = (name = "") =>
  name
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2);
const format = (d: string) =>
  new Date(d + "T12:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const hour = (s: string) =>
  (+s.slice(0, 2) % 12 || 12) +
  s.slice(2) +
  (+s.slice(0, 2) >= 12 ? " PM" : " AM");
const slots = Array.from(
  { length: 16 },
  (_, i) =>
    String(9 + Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);
function Avatar({ name, id = 0 }: Row) {
  return <i className={"avatar c" + (id % 6)}>{initials(name)}</i>;
}
function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const points = values.map((x, i) => [i * 16, 38 - (32 * x) / max]);
  let path = "M" + points[0];
  points
    .slice(1)
    .forEach(
      ([x, y], i) =>
        (path +=
          " C" +
          (x - 8) +
          " " +
          points[i][1] +
          "," +
          (x - 8) +
          " " +
          y +
          "," +
          x +
          " " +
          y),
    );
  return (
    <svg viewBox="0 0 96 42" className="chart">
      <path d={path + " V42H0Z"} fill="currentColor" opacity=".09" />
      <path d={path} stroke="currentColor" strokeWidth="2" fill="none" />
    </svg>
  );
}
export default function Home() {
  const [profile, setProfile] = useState<number>(),
    [scope, setScope] = useState("Open"),
    [offline, setOffline] = useState(false),
    [queueFilter, setQueueFilter] = useState("All"),
    [assisted, setAssisted] = useState(false);
  const [db, D] = useState<any>(),
    [page, P] = useState(0),
    [day, B] = useState(""),
    [search, S] = useState(""),
    [side, A] = useState(true),
    [menu, M] = useState(false),
    [type, T] = useState(""),
    [review, R] = useState<Row>(),
    [error, E] = useState(""),
    [msg, G] = useState(""),
    [reply, H] = useState(""),
    [last, L] = useState(""),
    [cursor, C] = useState<any>(),
    [busy, F] = useState(false),
    [saving, V] = useState(false),
    [next, N] = useState<any>(),
    [ack, K] = useState(false);
  const run = useRef(0),
    reduce = useReducedMotion();
  const { register, reset, setValue, watch, handleSubmit, getValues } =
    useForm<Row>();
  const v = watch();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [page, profile]);
  const activeUser = useRef<number>(null);
  const revision = useRef(0);
  async function refresh() {
    const request = ++revision.current;
    try {
      const d = await api("data");
      if (request !== revision.current) return;
      if (activeUser.current && activeUser.current !== d.user.id) {
        location.reload();
        return;
      }
      activeUser.current = d.user.id;
      D(d);
      setOffline(false);
      B((old) => old || d.today);
    } catch (e) {
      if (request !== revision.current) return;
      if (e instanceof ApiError && e.status === 401) {
        if (activeUser.current) {
          location.reload();
          return;
        }
        D(null);
      } else {
        setOffline(true);
        throw e;
      }
    }
  }
  useEffect(() => {
    A(window.innerWidth > 1050);
    refresh().catch(() => D(null));
    const signOut = (e: StorageEvent) => {
      if (e.key === "crmLogout") location.reload();
    };
    window.addEventListener("storage", signOut);
    return () => window.removeEventListener("storage", signOut);
  }, []);
  useEffect(() => {
    if (!db?.user) return;
    const check = () => {
      if (document.visibilityState === "visible" && !saving)
        refresh().catch(() => {});
    };
    const timer = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [db?.user.id, saving]);
  function discard() {
    if (review) api("discard", { key: review.key }).catch(() => {});
    R(undefined);
  }
  function stop() {
    run.current++;
    C(null);
    F(false);
  }
  function close(saved = false) {
    stop();
    E("");
    T("");
    if (saved) R(undefined);
    else discard();
    setAssisted(false);
    N(null);
    K(false);
  }
  function go(i: number) {
    if (saving) return;
    close();
    setProfile(undefined);
    setScope("Open");
    setQueueFilter("All");
    P(i);
    M(false);
    S("");
    B(db.today);
  }
  function open(t: string, row: Row = {}, follow: any = null, saved = false) {
    close(saved);
    T(t);
    reset({
      ...(t === "Appointment"
        ? { status: "Scheduled", day: db.today }
        : t === "Follow-up"
          ? { day: db.today, owner: db.user.name }
          : {}),
      ...row,
    });
    N(follow);
    if (innerWidth <= 1050) A(false);
  }
  if (!db)
    return db === null ? (
      <Login refresh={refresh} />
    ) : (
      <div className="login">Opening workspace…</div>
    );
  const { patients, appointments, doctors, staff, tasks, user, today } = db;
  const patient = (id: any) => patients.find((p: Row) => p.id == id)?.name;
  const doctor = (id: any) => doctors.find((p: Row) => p.id == id);
  const matches = (...args: any[]) =>
    args.join(" ").toLowerCase().includes(search.toLowerCase());
  const selected = patients.find((p: Row) => p.id === profile);
  const current =
    type === "Appointment" && v.id
      ? appointments.find((a: Row) => a.id === v.id)
      : undefined;
  const isQueue = page === 7;
  const dayVisits = appointments.filter(
    (a: Row) => a.day === (isQueue ? today : day),
  );
  const daily = dayVisits.filter(
    (a: Row) =>
      (!isQueue ||
        (queueFilter === "All"
          ? !!queueActions[a.status]
          : a.status === queueFilter)) &&
      matches(patient(a.patient), doctor(a.doctor).name, a.status),
  );
  if (isQueue)
    daily.sort(
      (a: Row, b: Row) =>
        ["Waiting", "In consultation", "Scheduled"].indexOf(a.status) -
          ["Waiting", "In consultation", "Scheduled"].indexOf(b.status) ||
        String(a.checked_in || a.slot).localeCompare(
          String(b.checked_in || b.slot),
        ),
    );
  const available = slots.filter(
    (s) =>
      (current &&
        s === current.slot &&
        current.day === v.day &&
        current.doctor == v.doctor) ||
      ((v.day !== today || s >= db.time) &&
        !appointments.some(
          (a: Row) =>
            a.id != v.id &&
            a.day === v.day &&
            (a.doctor == v.doctor || a.patient == v.patient) &&
            reserved(a.status) &&
            a.slot === s,
        )),
  );
  const duplicates = patients.filter(
    (p: Row) =>
      p.id != v.id &&
      (p.phone === v.phone ||
        (p.name.toLowerCase() === v.name?.toLowerCase() && p.dob === v.dob)),
  );
  const options: Row = {
    doctor: doctors
      .filter((d: Row) => d.active || current?.doctor === d.id)
      .map((d: Row) => [d.id, "Dr. " + d.name + " · " + d.department]),
    patient: patients.map((p: Row) => [p.id, p.name + " · #" + p.id]),
    owner: staff
      .filter((p: Row) => p.active && p.role !== "Doctor")
      .map((p: Row) => [p.name, p.name]),
    status: (current
      ? [
          current.status,
          ...transitions[current.status].filter(
            (s: string) =>
              s === "Cancelled" ||
              (s === "No show"
                ? current.day < today ||
                  (current.day === today && current.slot <= db.time)
                : current.day === today),
          ),
        ]
      : ["Scheduled"]
    ).map((x: string) => [x, x]),
    slot: available.map((x) => [x, hour(x)]),
  };
  async function fill(t: string, data: Row) {
    const key = ++run.current;
    setAssisted(true);
    F(true);
    await wait(120);
    let unavailable = false;
    for (const field of [...fields[t], "review"]) {
      if (key !== run.current) return;
      const value = data[field];
      if (!value && field !== "review") continue;
      const el = document.getElementById("field-" + field) as HTMLInputElement;
      if (!el) continue;
      if (
        el.tagName === "SELECT" &&
        ![...el.querySelectorAll("option")].some((x) => x.value == value)
      ) {
        if (field === "slot") {
          unavailable = true;
          setValue("slot", "");
        }
        continue;
      }
      el.scrollIntoView({ block: "nearest" });
      const rect = el.getBoundingClientRect();
      C({
        x: rect.x + Math.min(rect.width * 0.68, 200),
        y: rect.y + 20,
        field,
      });
      await wait(reduce ? 0 : 480);
      if (key !== run.current) return;
      if (field !== "review") {
        if (
          (field === "day" || field === "doctor") &&
          getValues(field) != value &&
          t === "Appointment"
        )
          setValue("slot", "");
        setValue(field, String(value));
      }
      await wait(reduce ? 0 : 240);
    }
    if (key !== run.current) return;
    const missing = fields[t].filter((f: string) => !getValues(f));
    H(
      unavailable
        ? "That time is unavailable. Choose an open time in the form."
        : missing.length
          ? "Please complete " +
            missing.map((f: string) => labels[f]).join(", ") +
            "."
          : "Review the details, then confirm to save.",
    );
    F(false);
    await wait(1900);
    if (key === run.current) C(null);
  }
  async function ask(input: string) {
    const text = input.trim();
    if (!text || busy || saving || review) return;
    L(text);
    G("");
    H("");
    E("");
    if (
      !type &&
      /^(show|open|find|list)/i.test(text) &&
      /queue|waiting|follow.up|overdue|history/i.test(text)
    ) {
      const history = /history/i.test(text);
      go(history ? 1 : /queue|waiting/i.test(text) ? 7 : 4);
      if (history) {
        const people = patients.filter((p: Row) =>
          text.toLowerCase().includes(p.name.toLowerCase()),
        );
        if (people.length === 1) setProfile(people[0].id);
        else {
          H("Choose the patient to see their history.");
          return;
        }
      }
      if (/overdue/i.test(text)) setScope("Overdue");
      if (/waiting/i.test(text)) setQueueFilter("Waiting");
      H("Opened the requested view.");
      if (innerWidth <= 1050) A(false);
      return;
    }
    if (!type && /^(show|find|list|search|open)/i.test(text)) {
      const index = /appointment|schedule/i.test(text)
        ? 2
        : /doctor/i.test(text)
          ? 3
          : 1;
      go(index);
      if (/tomorrow/i.test(text)) B(shift(today, 1));
      if (index === 1)
        S(
          text
            .replace(
              /^(show|find|list|search|open)( me)?( all)?( for)?( patients?)?( named)?/i,
              "",
            )
            .trim(),
        );
      H("Opened " + pages[index] + ".");
      if (innerWidth <= 1050) A(false);
      return;
    }
    if (readOnly) {
      H("Your account has read-only access.");
      return;
    }
    if (
      !type &&
      !/register|patient|add|book|appointment|follow.up|schedule/i.test(text)
    ) {
      H(
        "Try “Register Maya Rao, phone 9000000001, DOB 1990-03-12” or “Show today’s appointments”.",
      );
      return;
    }
    let extra = {};
    if (db.ai) {
      const key = ++run.current;
      F(true);
      try {
        extra = await api("parse", { message: text });
      } catch {
        H("Using local commands.");
      }
      if (key !== run.current) return;
      F(false);
    }
    const plan = parse(text, db, extra, type);
    if (type) {
      const changed = Object.entries(plan.data).filter(
        ([key, value]) => value && getValues(key) && getValues(key) != value,
      );
      if (
        changed.length &&
        !confirm(
          "Replace " +
            changed.map(([key]) => labels[key]).join(", ") +
            " in this draft?",
        )
      )
        return;
      K(false);
    }
    if (!type) {
      go(plan.type === "Patient" ? 1 : plan.type === "Appointment" ? 2 : 4);
      open(plan.type, {}, plan.next);
    } else if (innerWidth <= 1050) A(false);
    await fill(plan.type, plan.data);
  }
  async function submit(data: Row) {
    if (saving || busy) return;
    V(true);
    stop();
    E("");
    try {
      if (!review) {
        R(await api("review", { data, action: type, ack, assisted }));
        return;
      }
      const result = await api("confirm", { key: review.key });
      await refresh().catch(() => setOffline(true));
      const saved = type + " #" + result.id + " saved.";
      H(saved);
      L("");
      if (type === "Appointment") {
        if (!isQueue) P(2);
        B(review.data.day);
      } else if (type === "Patient") P(1);
      else {
        P(4);
        setScope("Open");
      }
      S("");
      close(true);
      if (next) {
        P(2);
        open("Appointment", {}, null, true);
        fill("Appointment", { ...next, patient: result.id });
      }
    } catch (e: any) {
      if (review && (!(e instanceof ApiError) || e.status >= 500)) {
        E(
          "Unable to verify the save. Retry this confirmation before it expires or check the record.",
        );
        return;
      }
      E(e.message);
      discard();
      refresh().catch(() => {});
    } finally {
      V(false);
    }
  }
  const stats = [
    ["Appointments", CalendarDays],
    ["New patients", UserPlus],
    ["Waiting", Clock3],
  ] as const;
  const readOnly = user.role === "Doctor";
  return (
    <div className={"shell " + (side ? "withAI " : "") + (menu ? "menu" : "")}>
      <nav>
        <div className="logo">
          <b />
          SysEngine
        </div>
        <div className="org">
          <Hospital size={18} />
          City Hospital
        </div>
        <small>Workspace</small>
        {[0, 1, 2, 7, 3, 4, 5, 6]
          .filter((i) => !readOnly || ![4, 5].includes(i))
          .map((i) => {
            const label = pages[i];
            const Icon = icons[i];
            return (
              <button
                key={label}
                className={page === i ? "active" : ""}
                onClick={() => go(i)}
              >
                <Icon />
                {label}
                {i === 4 &&
                  tasks.some((t: Row) => !t.done && t.day < today) && (
                    <b className="pill">
                      {
                        tasks.filter((t: Row) => !t.done && t.day < today)
                          .length
                      }
                    </b>
                  )}
              </button>
            );
          })}
        <div className="grow" />
        <button className="profile" onClick={() => go(6)}>
          <Avatar name={user.name} />
          <div>
            {user.name}
            <small>{user.role}</small>
          </div>
          <ChevronsUpDown />
        </button>
      </nav>
      <section>
        <header>
          <button className="mobile" onClick={() => M(!menu)}>
            <Menu />
          </button>
          <span>Workspace</span>
          <ChevronRight size={14} />
          {pages[page]}
          <div className="grow" />
          {offline && <small role="alert">Offline · Data may be stale</small>}
          <button
            title="Refresh records"
            onClick={() => refresh().catch(() => {})}
          >
            <RefreshCw />
          </button>
          <button title="Toggle assistant" onClick={() => A(!side)}>
            <PanelRight />
          </button>
        </header>
        <main ref={main}>
          <div className="row heading">
            <div>
              <h1>{page === 0 ? "Overview" : pages[page]}</h1>
              <span>
                {page === 0 || isQueue
                  ? new Date(today + "T12:00").toLocaleDateString("en-US", {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })
                  : "City Hospital"}
              </span>
            </div>
            {!readOnly &&
              !(page === 1 && selected) &&
              [0, 1, 2, 4].includes(page) && (
                <button
                  className="primary"
                  onClick={() =>
                    page === 1
                      ? open("Patient")
                      : page === 4
                        ? open("Follow-up")
                        : open("Appointment", { day })
                  }
                >
                  <Plus />{" "}
                  {page === 1
                    ? "Add patient"
                    : page === 4
                      ? "Add follow-up"
                      : "New appointment"}
                </button>
              )}
          </div>
          {!page && (
            <div className="stats">
              {stats.map(([label, Icon], i) => {
                const counts = Array.from({ length: 7 }, (_, j) => {
                  const d = shift(today, j - 6);
                  return i === 1
                    ? patients.filter((p: Row) => p.created === d).length
                    : appointments.filter(
                        (a: Row) =>
                          a.day === d &&
                          (i === 2
                            ? a.status === "Waiting"
                            : a.status !== "Cancelled"),
                      ).length;
                });
                return (
                  <button
                    key={label}
                    className={"stat s" + i}
                    onClick={() => {
                      go(i === 1 ? 1 : i === 2 ? 7 : 2);
                      if (i === 2) setQueueFilter("Waiting");
                      if (i === 1) setScope("New today");
                    }}
                  >
                    <div>
                      <Icon />
                      {label}
                    </div>
                    <strong>{counts[6]}</strong>
                    <Spark values={counts} />
                  </button>
                );
              })}
            </div>
          )}
          {page === 1 && selected && (
            <Timeline
              db={db}
              patient={selected}
              open={open}
              back={() => setProfile(undefined)}
              readOnly={readOnly}
            />
          )}
          {!(page === 1 && selected) && (
            <div className="box">
              {page !== 6 && (
                <div className="row tools">
                  <h3>
                    {!page
                      ? "Appointments"
                      : page === 2
                        ? "Schedule"
                        : pages[page]}
                  </h3>
                  {[0, 2].includes(page) && (
                    <div className="date">
                      <button onClick={() => B(shift(day, -1))}>
                        <ChevronLeft />
                      </button>
                      <label>
                        <CalendarDays />
                        {day === today ? "Today" : format(day)}
                        <input
                          aria-label="Schedule date"
                          type="date"
                          value={day}
                          onChange={(e) => B(e.target.value || today)}
                        />
                      </label>
                      <button onClick={() => B(shift(day, 1))}>
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                  {page !== 0 && (
                    <div className="search">
                      <Search />
                      <input
                        placeholder="Search…"
                        value={search}
                        onChange={(e) => S(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}
              {page === 1 && scope === "New today" && (
                <button onClick={() => setScope("Open")}>
                  Registered today <X />
                </button>
              )}
              {isQueue && (
                <div className="tabs">
                  {[
                    "All",
                    "Waiting",
                    "In consultation",
                    "Scheduled",
                    "Completed",
                    "No show",
                  ].map((tab) => (
                    <button
                      key={tab}
                      className={queueFilter === tab ? "chosen" : ""}
                      onClick={() => setQueueFilter(tab)}
                    >
                      {tab === "All" ? "Active" : tab}{" "}
                      <small>
                        {
                          dayVisits.filter((a: Row) =>
                            tab === "All"
                              ? !!queueActions[a.status]
                              : a.status === tab,
                          ).length
                        }
                      </small>
                    </button>
                  ))}
                </div>
              )}
              {[0, 2, 7].includes(page) && (
                <Table
                  headings={["Time", "Patient", "Doctor", "Status", ""]}
                  rows={daily.map((a: Row) => (
                    <tr key={a.id} onClick={() => open("Appointment", a)}>
                      <td>{hour(a.slot)}</td>
                      <td>
                        <div className="person">
                          <Avatar name={patient(a.patient)} id={a.patient} />
                          {patient(a.patient)}
                        </div>
                      </td>
                      <td>
                        Dr. {doctor(a.doctor).name}
                        <small>{doctor(a.doctor).department}</small>
                      </td>
                      <td>
                        <em className={"status t" + statuses.indexOf(a.status)}>
                          {a.status}
                        </em>
                        {isQueue && a.status === "Waiting" && a.checked_in && (
                          <small>
                            {Math.max(
                              0,
                              Math.floor(
                                (Date.now() - Date.parse(a.checked_in)) / 60000,
                              ),
                            )}{" "}
                            min waiting
                          </small>
                        )}
                      </td>
                      <td>
                        {isQueue && queueActions[a.status] && !readOnly ? (
                          <button
                            className="advance"
                            onClick={(e) => {
                              e.stopPropagation();
                              open("Appointment", {
                                ...a,
                                status: transitions[a.status][0],
                              });
                            }}
                          >
                            {queueActions[a.status]}
                            <ArrowRight />
                          </button>
                        ) : (
                          <button aria-label="View appointment">
                            <ChevronRight />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                />
              )}
              {page === 1 && (
                <Table
                  headings={["Patient", "Phone", "Birth date", ""]}
                  rows={patients
                    .filter(
                      (p: Row) =>
                        (scope !== "New today" || p.created === today) &&
                        matches(p.name, p.phone, p.id),
                    )
                    .map((p: Row) => (
                      <tr key={p.id}>
                        <td>
                          <button onClick={() => setProfile(p.id)}>
                            <Avatar {...p} />
                            {p.name} · #{p.id}
                          </button>
                        </td>
                        <td>{p.phone}</td>
                        <td>{p.dob}</td>
                        <td>
                          <button
                            disabled={readOnly}
                            onClick={() =>
                              open("Appointment", { patient: p.id })
                            }
                          >
                            <CalendarPlus />
                            Book
                          </button>
                        </td>
                      </tr>
                    ))}
                />
              )}
              {page === 3 && (
                <Table
                  headings={["Doctor", "Department", "Hours", ""]}
                  rows={doctors
                    .filter((d: Row) => matches(d.name, d.department))
                    .map((d: Row) => (
                      <tr key={d.id}>
                        <td>Dr. {d.name}</td>
                        <td>{d.department}</td>
                        <td>9 AM – 5 PM</td>
                        <td>
                          <button
                            disabled={readOnly || !d.active}
                            onClick={() =>
                              open("Appointment", { doctor: d.id })
                            }
                          >
                            Book
                          </button>
                        </td>
                      </tr>
                    ))}
                />
              )}
              {page === 4 && (
                <DueFilters {...{ scope, setScope, tasks, today, user }} />
              )}
              {page === 4 && (
                <Table
                  headings={["Patient", "Task", "Assigned to", "Due", ""]}
                  rows={tasks
                    .filter((t: Row) => matchesTask(t, scope, today, user))
                    .filter((t: Row) =>
                      matches(patient(t.patient), t.title, t.owner),
                    )
                    .map((t: Row) => (
                      <tr key={t.id}>
                        <td>{patient(t.patient)}</td>
                        <td>{t.title}</td>
                        <td>{t.owner}</td>
                        <td>
                          {format(t.day)}
                          {!t.done && t.day < today && (
                            <small className="late">Overdue</small>
                          )}
                        </td>
                        <td>
                          {t.done ? (
                            "Done"
                          ) : (
                            <button
                              onClick={() => open("Complete", { id: t.id })}
                            >
                              Mark done
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                />
              )}
              {page === 5 && (
                <Staff
                  staff={staff.filter((u: Row) => matches(u.name, u.role))}
                  user={user}
                  refresh={refresh}
                />
              )}
              {page === 6 && <Account {...db} />}
            </div>
          )}
        </main>
        {type && (
          <div className="shade">
            <form className="dialog" onSubmit={handleSubmit(submit)}>
              <div className="row">
                <h2>
                  {review
                    ? "Review details"
                    : type === "Complete"
                      ? "Complete task #" + v.id + "?"
                      : (v.id ? "Edit " : "New ") + type.toLowerCase()}
                </h2>
                <button
                  type="button"
                  aria-label="Ask assistant"
                  className="agent-toggle"
                  onClick={() => A(true)}
                >
                  <Sparkles />
                </button>
                <button type="button" disabled={saving} onClick={() => close()}>
                  <X />
                </button>
              </div>
              {type === "Complete" && (
                <p>{tasks.find((t: Row) => t.id === v.id)?.title}</p>
              )}
              {current && current.version !== v.version && (
                <p role="alert">
                  Visit updated. Close and reopen this appointment.
                </p>
              )}
              {fields[type].map((f: string) => (
                <label key={f} className={cursor?.field === f ? "target" : ""}>
                  {labels[f]}
                  {review ||
                  readOnly ||
                  (current &&
                    (f === "patient" ||
                      (f !== "status" &&
                        (current.status !== "Scheduled" ||
                          v.status !== "Scheduled")))) ? (
                    <strong>
                      {options[f]?.find(
                        ([id]: any) => id == (review?.data || v)[f],
                      )?.[1] || (review?.data || v)[f]}
                    </strong>
                  ) : options[f] ? (
                    <select
                      id={"field-" + f}
                      required
                      {...register(f, {
                        onChange: () => {
                          stop();
                          if (["doctor", "patient"].includes(f))
                            setValue("slot", "");
                        },
                      })}
                    >
                      <option value="">Select {labels[f]}</option>
                      {options[f].map(([id, label]: any) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={"field-" + f}
                      required
                      type={["dob", "day"].includes(f) ? "date" : "text"}
                      min={
                        f === "day" && type === "Appointment" && !current
                          ? today
                          : undefined
                      }
                      max={f === "dob" ? today : undefined}
                      pattern={f === "phone" ? "[0-9]{7,15}" : undefined}
                      placeholder={f === "phone" ? "7–15 digits" : undefined}
                      {...register(f, {
                        onChange: () => {
                          stop();
                          K(false);
                          if (f === "day") setValue("slot", "");
                        },
                      })}
                    />
                  )}
                </label>
              ))}
              {type === "Patient" && duplicates.length > 0 && !review && (
                <div>
                  Possible matches{" "}
                  {duplicates.map((p: Row) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => {
                        open("Appointment", { patient: p.id });
                        if (next)
                          fill("Appointment", { ...next, patient: p.id });
                      }}
                    >
                      Book with {p.name} #{p.id}
                    </button>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => K(e.target.checked)}
                    />{" "}
                    Different patient
                  </label>
                </div>
              )}
              {error && <p role="alert">{error}</p>}
              <div className="row">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => (review ? discard() : close())}
                >
                  {review ? "Back to edit" : "Cancel"}
                </button>
                {!readOnly && (
                  <button
                    id="field-review"
                    className="primary"
                    disabled={
                      saving ||
                      busy ||
                      (current && current.version !== v.version)
                    }
                  >
                    {review ? "Confirm and save" : "Review details"}
                    <ArrowRight />
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </section>
      {side && (
        <aside>
          <header>
            <Sparkles />
            AI Assistant
            <div className="grow" />
            <button title="Close assistant" onClick={() => A(false)}>
              <X />
            </button>
          </header>
          <div className="chat">
            {!last && !reply ? (
              <>
                <div className="orb">
                  {Array.from({ length: 28 }, (_, i) => (
                    <b
                      key={i}
                      style={{
                        transform:
                          "rotate(" +
                          i * 6 +
                          "deg) scaleX(" +
                          (0.43 + i * 0.014) +
                          ")",
                      }}
                    />
                  ))}
                </div>
                <h2>How can I help?</h2>
                <p>
                  Ask me to fill forms, find patients,
                  <br /> or manage appointments.
                </p>
                {[
                  "Register a patient",
                  "Book an appointment",
                  "Show today's appointments",
                ].map((t, i) => {
                  const Icon = [UserPlus, CalendarPlus, CalendarDays][i];
                  return (
                    <button className="suggest" key={t} onClick={() => ask(t)}>
                      <Icon />
                      {t}
                      <ArrowUpRight />
                    </button>
                  );
                })}
              </>
            ) : (
              <>
                {last && <article>{last}</article>}
                <p aria-live="polite">
                  {busy ? "Preparing your form…" : reply}
                </p>
                <button
                  onClick={() => {
                    L("");
                    H("");
                  }}
                >
                  <Plus />
                  New chat
                </button>
              </>
            )}
          </div>
          {busy && (
            <button
              onClick={() => {
                stop();
                H("Stopped. You can continue manually.");
              }}
            >
              Stop agent
            </button>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              ask(msg);
            }}
          >
            <textarea
              aria-label="Ask assistant"
              placeholder="Ask anything…"
              value={msg}
              onChange={(e) => G(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(msg);
                }
              }}
            />
            <div className="row">
              <small>
                <Sparkles />
                {db.ai ? "OpenAI" : "Local assistant"}
              </small>
              <button
                className="primary"
                disabled={busy || !!review || !msg.trim()}
                aria-label="Send"
              >
                <ArrowUp />
              </button>
            </div>
          </form>
        </aside>
      )}
      {cursor && (
        <motion.div
          className="cursor"
          initial={false}
          animate={{ x: cursor.x, y: cursor.y }}
          transition={{ duration: reduce ? 0 : 0.36, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <svg width="32" height="34" viewBox="0 0 32 34">
            <path
              d="M2 3Q1 1 4 2L29 12Q32 14 28 15L17 18 13 30Q12 33 10 29Z"
              stroke="white"
              strokeWidth="2.5"
              fill="#8264ff"
            />
          </svg>
          <b>Cleo</b>
        </motion.div>
      )}
    </div>
  );
}
function Table({ headings, rows }: Row) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {headings.map((h: string) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {!rows.length && <p className="pad">No matching records</p>}
    </div>
  );
}

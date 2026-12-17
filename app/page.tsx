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
import { runCursor, WorkspaceCursor, type Mark } from "./workspace-cursor";
import { shift, wait } from "./agent";
import { secretPattern, type Topic } from "./assistant";
import { slots } from "./schedule";
import { classify, resolveInteraction, type Choice } from "./interaction";
import type { Registration } from "./registration";
import {
  inference,
  recentExchanges,
  toolSummary,
  type Exchange,
} from "./model-turn";
import {
  ApprovalBox,
  Conversation,
  DraftChoice,
  type Turn,
} from "./conversation";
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
  DeletePatient: [],
  DeleteTask: [],
  ViewPatient: [],
  ViewAudit: [],
  Access: [],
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
  const [mark, markControl] = useState<Mark>();
  const [chosenModel, chooseModel] = useState<string>();
  const [thread, setThread] = useState<Turn[]>([]);
  const [registration, setRegistration] = useState<Registration>();
  const [replacement, setReplacement] = useState<{
    type: string;
    data: Row;
    fields: string[];
  }>();
  const [directoryOnly, setDirectoryOnly] = useState(false);
  const pendingEdit = useRef<Row>(undefined);
  const [phrase, setPhrase] = useState("");
  const context = useRef<Topic>({});
  const chatHistory = useRef<Exchange[]>([]);
  const [staffRequest, setStaffRequest] = useState<Row>();
  const pending = useRef<AbortController>(null);
  function updateTurn(change: Partial<Turn>) {
    // Local receipts and errors must never inherit a model attribution.
    setThread((old) => [
      ...old.slice(0, -1),
      {
        ...old.at(-1),
        ...("reply" in change
          ? { provider: undefined, details: undefined }
          : {}),
        ...change,
      },
    ]);
  }
  function H(reply: string) {
    updateTurn({ reply });
  }
  function newChat() {
    stop();
    context.current = {};
    chatHistory.current = [];
    G("");
    setThread([]);
    setRegistration(undefined);
  }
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
      return d;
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
    setPhrase("");
    if (review) api("discard", { key: review.key }).catch(() => {});
    R(undefined);
  }
  function stop() {
    run.current++;
    pending.current?.abort();
    markControl(undefined);
    C(null);
    F(false);
  }
  function interrupt() {
    stop();
    M(false);
    updateTurn({
      tool: undefined,
      reply: "Stopped. You can continue manually.",
    });
  }
  useEffect(() => {
    if (!mark) return;
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") interrupt();
    }
    function manual(e: PointerEvent) {
      if (!(e.target as Element).closest(".cleo-tip, .stop-agent")) interrupt();
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", manual, true);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", manual, true);
    };
  }, [!!mark]);
  useEffect(() => () => pending.current?.abort(), []);
  function close(saved = false) {
    stop();
    setReplacement(undefined);
    pendingEdit.current = undefined;
    E("");
    T("");
    setPhrase("");
    if (saved) R(undefined);
    else discard();
    setAssisted(false);
    N(null);
    K(false);
  }
  function go(i: number) {
    if (saving) return;
    close();
    showPage(i);
  }
  function showPage(i: number) {
    setStaffRequest(undefined);
    setDirectoryOnly(false);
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
    setRegistration(undefined);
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
  const direct = [
    "ViewPatient",
    "ViewAudit",
    "DeletePatient",
    "DeleteTask",
    "Access",
  ].includes(type);
  const challenge = review?.approval;
  const ready = !challenge || phrase.trim().toUpperCase() === challenge.word;
  useEffect(() => {
    if (!challenge) return;
    const el = document.getElementById("approval-phrase");
    if (!el) return;
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
    if (reduce) return;
    const rect = el.getBoundingClientRect();
    C({
      x: rect.right - 130,
      y: rect.y + (rect.height - 32) / 2,
      field: "approval",
    });
    const timer = setTimeout(() => C(null), 2300);
    return () => {
      clearTimeout(timer);
      C(null);
    };
  }, [challenge, reduce]);
  if (!db)
    return db === null ? (
      <Login refresh={refresh} />
    ) : (
      <div className="login">Opening workspace…</div>
    );
  const { patients, appointments, doctors, staff, tasks, user, today } = db;
  const activeModel = db.ai ? (chosenModel ?? db.model) : "";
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
  async function fill(t: string, data: Row, receipt = "") {
    const key = ++run.current;
    setAssisted(true);
    updateTurn({ progress: "Filling " + t.toLowerCase() + " form…" });
    F(true);
    await wait(120);
    let unavailable = false;
    let invalidStatus = false;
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
        if (field === "status") invalidStatus = true;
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
    if (!activeModel || invalidStatus || unavailable || missing.length) {
      const notice = invalidStatus
        ? "That status isn’t available for this visit. Check its date and current status."
        : unavailable
          ? "That time is unavailable. Choose an open time in the form."
          : missing.length
            ? "Please complete " +
              missing.map((f: string) => labels[f]).join(", ") +
              "."
            : "Review the details, then confirm to save.";
      if (activeModel) updateTurn({ details: notice });
      else H(notice);
    }
    updateTurn({ tool: receipt + "Prepared " + t.toLowerCase() + " draft" });
    F(false);
    await wait(1900);
    if (key === run.current) C(null);
  }
  async function requestApproval(
    action: string,
    data: Row,
    fromChat = false,
    edit?: Row,
  ) {
    if (saving || review || type) return;
    V(true);
    F(false);
    E("");
    try {
      const snapshot = await api("review", {
        action,
        data,
        assisted: fromChat,
      });
      stop();
      pendingEdit.current = edit;
      reset({});
      setAssisted(fromChat);
      setPhrase("");
      T(action);
      R(snapshot);
      if (fromChat)
        updateTurn({
          tool: "Waiting for approval",
          details:
            "Type " +
            snapshot.approval.word +
            " in the review box to continue.",
        });
      if (innerWidth <= 1050) A(false);
    } catch (e: any) {
      if (fromChat) updateTurn({ reply: e.message, tool: "No action taken" });
      else throw e;
    } finally {
      V(false);
    }
  }
  async function ask(input: string, choice?: Choice) {
    const text = input.trim();
    if (!text || busy || saving || review || replacement) return;
    const hosted = !!activeModel && !choice && !secretPattern.test(text);
    const local = hosted
      ? ""
      : choice?.kind === "check"
        ? choice.tab === "open"
          ? "Availability"
          : "Appointments"
        : choice
          ? ""
          : classify(text, context.current, type, !!registration);

    const progress =
      choice?.kind === "book" || local === "Availability"
        ? "Checking availability…"
        : local === "Appointments" || local === "Queue"
          ? "Checking appointments…"
          : local === "Patient"
            ? "Reading patient details…"
            : "Thinking…";
    const question = secretPattern.test(text)
      ? "[Private message withheld]"
      : text;
    setThread((old) => [...old.slice(-19), { question, progress }]);
    G("");
    E("");
    if (type === "Complete" && !hosted) {
      H("Review the follow-up in the open dialog.");
      return;
    }
    const key = ++run.current;
    const controller = new AbortController();
    pending.current = controller;
    F(true);
    try {
      // A picked record refines the existing tool call locally. Never send its label to NVIDIA.
      let model: Row = choice?.kind === "select" ? choice.decision : {};
      const payload = {
        message: text,
        model: activeModel,
        page: pages[page],
        form: type && type !== "Complete" ? type : undefined,
        intake: registration ? Object.keys(registration.data) : undefined,
        topic: context.current.topic,
        history: recentExchanges(chatHistory.current),
      };
      if (hosted) {
        try {
          model = await inference(payload, controller.signal);
        } catch (error) {
          if (key === run.current)
            updateTurn({
              providerError:
                error instanceof ApiError && error.status === 502
                  ? "The model couldn’t interpret this request. Try rephrasing it."
                  : "NVIDIA unavailable. No action taken.",
            });
          return;
        }
        if (key !== run.current) return;
        if (model.intent !== "Chat")
          updateTurn({ progress: "Checking the workspace…" });
      }
      const intent = local || model.intent;
      const conversational = [
        "Chat",
        "Help",
        "PatientGuide",
        "Thanks",
        "Approval",
        "Secret",
        "Unsupported",
        "Bulk",
        "Hold",
      ].includes(intent);
      const currentDb =
        conversational ||
        type ||
        choice?.kind === "cancel" ||
        intent === "CancelRegistration"
          ? db
          : await refresh();
      if (key !== run.current) return;
      if (!currentDb) {
        H("The workspace just refreshed. Please try again.");
        return;
      }
      const result = resolveInteraction(
        text,
        currentDb,
        { ...context.current, patient: profile ?? context.current.patient },
        local,
        model,
        type,
        registration,
        choice,
      );
      let provider: string | undefined;
      let details: string | undefined;
      if (hosted) {
        const summary = toolSummary(result, intent);
        if (summary) {
          updateTurn({ progress: "Writing a reply…" });
          let response: Row;
          try {
            response = await inference(
              { ...payload, result: summary },
              controller.signal,
            );
          } catch (error) {
            if (key === run.current)
              updateTurn({
                providerError:
                  error instanceof ApiError && error.status === 502
                    ? "The model couldn’t interpret this request. Try rephrasing it."
                    : "NVIDIA unavailable. No action taken.",
              });
            return;
          }
          if (key !== run.current) return;
          if ((result.stats || result.issue) && !result.schedule)
            details = result.reply.split("\n").slice(1).join("\n");
          result.reply = response.reply;
        }
        if (summary || intent === "Chat") {
          provider = activeModel.includes("bolt")
            ? "NVIDIA · Bolt"
            : "NVIDIA · Lightning";
          chatHistory.current = recentExchanges([
            ...chatHistory.current,
            { question, answer: result.reply },
          ]);
        }
      }
      if (result.context) context.current = result.context;
      if (result.registration) setRegistration(result.registration);
      if (
        intent === "CancelRegistration" ||
        choice?.kind === "cancel" ||
        result.draft ||
        result.review
      )
        setRegistration(undefined);
      updateTurn({
        reply: result.reply,
        provider,
        details,
        tool: result.tool,
        suggestions: result.suggestions,
        schedule: result.schedule,
        destination: result.destination,
        options: result.options,
      });
      if (result.mode === "reply" || result.mode === "collect") return;
      if (result.review) {
        await requestApproval(result.review.type, result.review.data, true);
        return;
      }
      if (result.view || result.steps) {
        const view = result.view;
        if (type || document.querySelector(".staff-tools form")) {
          H("Finish or cancel the open draft before navigating.");
          return;
        }
        if (innerWidth <= 1050) A(false);
        try {
          const done = await runCursor({
            page,
            role: user.role,
            reduce: !!reduce,
            signal: controller.signal,
            mark: markControl,
            menu: M,
            view,
            steps: result.steps,
            type: S,
            progress: (progress) => updateTurn({ progress }),
            navigate: (dest) => {
              showPage(dest.page);
              if (result.account) setStaffRequest({ ...result.account });
              setDirectoryOnly(dest.page === 1);
              B(dest.day || currentDb.today);
              setScope(dest.scope || "Open");
              setQueueFilter(dest.queue || "All");
            },
          });
          if (key !== run.current) return;
          if (result.steps) {
            const notes = result.steps.map((s) => s.tip).join("\n");
            updateTurn({
              tool: done ? "Walkthrough finished" : "Walkthrough closed",
              details: done ? notes : undefined,
              provider: done
                ? activeModel.includes("bolt")
                  ? "NVIDIA · Bolt"
                  : "NVIDIA · Lightning"
                : undefined,
            });
            if (done)
              chatHistory.current = recentExchanges([
                ...chatHistory.current,
                { question, answer: notes.slice(0, 1200) },
              ]);
          } else {
            updateTurn({
              tool: result.account
                ? "Opened staff form"
                : view.search
                  ? "Searched " + pages[view.page]
                  : "Opened " + pages[view.page],
            });
          }
        } catch {
          if (key === run.current)
            H("That control isn’t available right now. Please try again.");
        } finally {
          if (key === run.current) {
            markControl(undefined);
            M(false);
          }
        }
        return;
      }
      if (!result.draft) return;
      const plan = result.draft;
      if (
        !type &&
        plan.type === "Patient" &&
        plan.row?.id &&
        profile !== plan.row.id
      ) {
        await requestApproval(
          "ViewPatient",
          { id: plan.row.id, version: plan.row.version },
          true,
          plan.data,
        );
        return;
      }
      if (type) {
        const changed = Object.entries(plan.data).filter(
          ([field, value]) =>
            value && getValues(field) && getValues(field) != value,
        );
        if (changed.length) {
          setReplacement({
            type: plan.type,
            data: plan.data,
            fields: changed.map(([field]) => labels[field]),
          });
          updateTurn({
            reply: "Should I replace the existing fields?",
            tool: undefined,
          });
          return;
        }
        K(false);
        if (innerWidth <= 1050) A(false);
      } else {
        go(plan.type === "Patient" ? 1 : plan.type === "Appointment" ? 2 : 4);
        setDirectoryOnly(plan.type === "Patient");
        open(plan.type, plan.row, plan.next);
      }
      await fill(plan.type, plan.data);
    } catch (e: any) {
      if (key === run.current)
        updateTurn({
          reply:
            e instanceof ApiError
              ? e.message
              : "I couldn’t refresh the workspace. Please try again.",
          tool: undefined,
        });
    } finally {
      if (key === run.current) F(false);
    }
  }
  async function submit(data: Row) {
    if (saving || busy || !ready) return;
    V(true);
    stop();
    E("");
    try {
      if (!review) {
        R(await api("review", { data, action: type, ack, assisted }));
        return;
      }
      const result = await api("confirm", { key: review.key, phrase });
      const fresh = await refresh().catch(() => setOffline(true));
      if (type === "ViewPatient" && pendingEdit.current) {
        const changes = pendingEdit.current;
        const row = fresh?.patients.find((p: Row) => p.id === result.id);
        if (!row || row.version !== review.data.version) {
          updateTurn({
            tool: "Stopped",
            reply:
              "I couldn’t verify this patient’s current details. Refresh and try again.",
          });
          close(true);
          return;
        }
        P(1);
        setDirectoryOnly(true);
        setProfile(undefined);
        open("Patient", row, null, true);
        fill("Patient", changes);
        return;
      }
      const receipt: Record<string, string> = {
        ViewAudit: "I opened Recent activity in Settings.",
        Appointment:
          "Appointment #" +
          result.id +
          " · " +
          review.data.status +
          " · " +
          review.data.day +
          " at " +
          review.data.slot +
          " IST.",
        Access: review.data.active
          ? "Staff access enabled."
          : "Staff access disabled.",
        DeletePatient: "Patient #" + result.id + " deleted.",
        DeleteTask: "Follow-up #" + result.id + " deleted.",
        ViewPatient:
          "I opened patient #" +
          result.id +
          ". Contact details and history are visible in the workspace.",
        Complete: "Follow-up #" + result.id + " completed.",
      };
      const saved = receipt[type] || type + " #" + result.id + " saved.";
      if (assisted)
        updateTurn({
          reply: saved,
          tool: type === "ViewPatient" ? "Opened patient record" : "Confirmed",
        });
      if (type === "ViewPatient" || type === "DeletePatient") {
        setProfile(type === "ViewPatient" ? result.id : undefined);
        if (type === "DeletePatient") context.current = {};
        P(1);
      } else if (type === "ViewAudit") P(6);
      else if (type === "Access") P(5);
      else if (type === "Appointment") {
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
        updateTurn({ tool: saved + " Preparing appointment…" });
        P(2);
        open("Appointment", {}, null, true);
        fill("Appointment", { ...next, patient: result.id }, saved + " ");
      }
    } catch (e: any) {
      if (review && (!(e instanceof ApiError) || e.status >= 500)) {
        E(
          "Unable to verify the save. Retry this confirmation before it expires or check the record.",
        );
        return;
      }
      if (direct) {
        if (assisted) updateTurn({ reply: e.message, tool: "No action taken" });
        else alert(e.message);
        close();
      } else {
        E(e.message);
        discard();
      }
      refresh().catch(() => {});
    } finally {
      V(false);
    }
  }
  function cancelDraft() {
    if (saving) return;
    if (assisted)
      updateTurn({
        tool: "Cancelled",
        reply: direct ? "Request cancelled." : "I discarded this draft.",
      });
    close();
  }
  const stats = [
    ["Appointments", CalendarDays],
    ["New patients", UserPlus],
    ["Waiting", Clock3],
  ] as const;
  const readOnly = user.role === "Doctor";
  return (
    <div className={"shell " + (side ? "withAI " : "") + (menu ? "menu" : "")}>
      <nav inert={!!challenge}>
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
                id={"nav-" + i}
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
        <header inert={!!challenge}>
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
        <main ref={main} inert={!!challenge}>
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
                        aria-label={"Search " + pages[page]}
                        value={search}
                        onChange={(e) => {
                          if (mark) interrupt();
                          S(e.target.value);
                        }}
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
                        (search.startsWith("#")
                          ? search === "#" + p.id
                          : matches(p.name, p.phone, p.id)),
                    )
                    .map((p: Row) => (
                      <tr key={p.id}>
                        <td>
                          <button
                            onClick={() =>
                              directoryOnly
                                ? ask("Show history for patient #" + p.id)
                                : setProfile(p.id)
                            }
                          >
                            <Avatar {...p} />
                            {p.name} · #{p.id}
                          </button>
                        </td>
                        <td>{directoryOnly ? "Private" : p.phone}</td>
                        <td>{directoryOnly ? "Private" : p.dob}</td>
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
                  draft={staffRequest}
                  staff={staff.filter((u: Row) => matches(u.name, u.role))}
                  user={user}
                  refresh={refresh}
                  reviewAccess={requestApproval}
                />
              )}
              {page === 6 && <Account {...db} />}
            </div>
          )}
        </main>
        {type && (
          <div className="shade">
            <form
              className="dialog"
              role="dialog"
              aria-labelledby="dialog-title"
              aria-modal={!!challenge}
              onKeyDown={(event) => {
                if (event.key === "Escape") cancelDraft();
              }}
              onSubmit={handleSubmit(submit)}
            >
              <div className="row">
                <h2 id="dialog-title">
                  {review
                    ? challenge
                      ? "Review request"
                      : "Review details"
                    : type === "Complete"
                      ? "Complete task #" + v.id + "?"
                      : (v.id ? "Edit " : "New ") + type.toLowerCase()}
                </h2>
                <button
                  type="button"
                  aria-label="Ask assistant"
                  className="agent-toggle"
                  disabled={!!review}
                  onClick={() => A(true)}
                >
                  <Sparkles />
                </button>
                <button
                  type="button"
                  aria-label="Close dialog"
                  disabled={saving}
                  onClick={cancelDraft}
                >
                  <X />
                </button>
              </div>
              {review?.subject && (
                <div className="subject">{review.subject}</div>
              )}
              {type === "Patient" && v.id && (
                <div className="subject">Patient #{v.id}</div>
              )}
              {type === "Appointment" && current && (
                <div className="subject">
                  Appointment #{current.id} · {current.day} ·{" "}
                  {hour(current.slot)} IST · {current.status}
                </div>
              )}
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
              {challenge && (
                <ApprovalBox
                  approval={challenge}
                  phrase={phrase}
                  onChange={(value) => {
                    C(null);
                    setPhrase(value);
                  }}
                />
              )}
              {error && <p role="alert">{error}</p>}
              <div className="row">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    review && !direct ? discard() : cancelDraft()
                  }
                >
                  {review && !direct ? "Back to edit" : "Cancel"}
                </button>
                {(!readOnly || type === "ViewPatient") && (
                  <button
                    id="field-review"
                    className={
                      challenge?.word === "DELETE"
                        ? "primary danger"
                        : "primary"
                    }
                    disabled={
                      saving ||
                      !ready ||
                      busy ||
                      (current && current.version !== v.version)
                    }
                  >
                    {direct
                      ? type === "ViewPatient"
                        ? "Open record"
                        : challenge?.title
                      : review
                        ? "Confirm and save"
                        : "Review details"}
                    <ArrowRight />
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </section>
      {side && (
        <aside inert={!!challenge}>
          <header>
            <Sparkles />
            AI Assistant
            <div className="grow" />
            {thread.length > 0 && (
              <button
                title="New chat"
                aria-label="New chat"
                disabled={busy || saving || !!type}
                onClick={newChat}
              >
                <Plus />
              </button>
            )}
            <button title="Close assistant" onClick={() => A(false)}>
              <X />
            </button>
          </header>
          <div className={thread.length ? "chat active-chat" : "chat"}>
            {!thread.length ? (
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
                  I’m Cleo.{" "}
                  {readOnly
                    ? "I can check your schedule, queue and patient history."
                    : "I can check records, prepare changes and help you manage the day."}
                </p>
                {(readOnly
                  ? [
                      "Show my patients",
                      "Show the waiting queue",
                      "Show today's appointments",
                    ]
                  : [
                      "Register a patient",
                      "Book an appointment",
                      "Show today's appointments",
                    ]
                ).map((t, i) => {
                  const Icon = (
                    readOnly
                      ? [Users, Activity, CalendarDays]
                      : [UserPlus, CalendarPlus, CalendarDays]
                  )[i];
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
              <Conversation
                thread={thread}
                busy={busy}
                registration={registration}
                ask={!type && !saving ? ask : undefined}
              />
            )}
          </div>
          {busy && (
            <button className="stop-agent" onClick={interrupt}>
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
              disabled={!!review || saving}
              maxLength={800}
              placeholder={
                review
                  ? "Review the request to continue"
                  : registration
                    ? "Enter patient details…"
                    : "Ask anything…"
              }
              value={msg}
              onChange={(e) => G(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  ask(msg);
                }
              }}
            />
            <div className="row">
              <small title={activeModel || "Local commands only"}>
                <Sparkles />
                {db.ai ? (
                  <select
                    className="model"
                    aria-label="Assistant model"
                    disabled={busy}
                    value={activeModel}
                    onChange={(e) => {
                      chooseModel(e.target.value);
                      chatHistory.current = [];
                    }}
                  >
                    {db.models.map((id: string) => (
                      <option key={id} value={id}>
                        NVIDIA · {id.includes("bolt") ? "Bolt" : "Lightning"}
                      </option>
                    ))}
                    <option value="">Local only</option>
                  </select>
                ) : (
                  "Local commands"
                )}
              </small>
              <button
                className="primary"
                disabled={busy || saving || !!review || !msg.trim()}
                aria-label="Send"
              >
                <ArrowUp />
              </button>
            </div>
            {activeModel && (
              <small className="provider-info">
                Chats go to NVIDIA. Use fictional data only.
              </small>
            )}
          </form>
        </aside>
      )}
      {replacement && (
        <DraftChoice
          fields={replacement.fields}
          decide={(replace) => {
            setReplacement(undefined);
            if (!replace) {
              H("I kept your draft unchanged.");
              return;
            }
            K(false);
            if (innerWidth <= 1050) A(false);
            fill(replacement.type, replacement.data);
          }}
        />
      )}
      {mark && <WorkspaceCursor mark={mark} reduce={!!reduce} />}
      {cursor && (
        <motion.div
          className={
            cursor.field === "approval" ? "cursor approval-tip" : "cursor"
          }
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
          <b>{cursor.field === "approval" ? "Your turn" : "Cleo"}</b>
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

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
  Plus,
  ArrowUp,
  ArrowUpRight,
  Sparkles,
  UserPlus,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  X,
  Activity,
  ArrowRight,
  Hospital,
  LogOut,
  PanelLeft,
  ClipboardList,
  Check,
  BookOpen,
  Printer,
} from "lucide-react";
import { useTheme, usePreferences, displayDate, displayTime } from "./components/preferences";
import { phoneDigits, phoneKey } from "../shared/patient-details.mjs";
import { OpdSlip } from "./components/opd-slip";
import { TokenDisplay, tokenText, inQueue, longWait } from "./components/opd-queue";
import { walkthrough } from "./assistant/walkthrough";
import { useAttachment, ImageTools } from "./components/vision";
import { runCursor, WorkspaceCursor, type Mark } from "./components/workspace-cursor";
import { useScreenAgent } from "./agent/loop";
import { shift, wait } from "./assistant/parse";
import type { Topic } from "./assistant/assistant";
import { slots } from "./lib/schedule";
import { classify, resolveInteraction, type Choice } from "./assistant/interaction";
import type { Registration } from "./assistant/registration";
import {
  agentModels,
  modelInfo,
  secretPattern,
  socialReply,
  superVL,
} from "../shared/models.mjs";
import {
  inference,
  inferenceError,
  recentExchanges,
  toolSummary,
  type Exchange,
} from "./assistant/model-turn";
import {
  AgentPlanCard,
  ApprovalBox,
  Conversation,
  DraftChoice,
  type Turn,
} from "./components/conversation";
import {
  forms,
  newPlan,
  runPlan,
  stepCommand,
  until,
  type AgentPlan,
  type StepOutcome,
} from "./assistant/engine";
import { api, ApiError, Row } from "./lib/client";
import { Login, Staff, Account } from "./components/accounts";
import { statuses, transitions, reserved, queueActions } from "../shared/workflow.mjs";
import "./styles/operations.css";
import { Timeline, DueFilters, matchesTask } from "./components/timeline";
import { Dashboard, Doctors, Portrait } from "./components/dashboard";
import { WorkspaceHeader } from "./components/workspace-header";
import "./styles/hospital.css";
import "./styles/settings.css";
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
// Only whole commands dismiss a draft. "Cancel appointment #42" still
// goes through the normal record lookup and review flow.
function dismissal(text: string) {
  const command = text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "")
    .replace(/^(?:(?:can|could) you )?(?:please )?/, "")
    .replace(/ please$/, "");
  if (/^(?:stop|do nothing|don['’]t do anything)$/.test(command)) return "stop";
  if (
    /^(?:close|dismiss|cancel|discard)(?: (?:it|this|(?:the |this )?(?:menu|dialog|modal|popup|pop-up|form|draft|appointment form|new appointment)))?(?:,? (?:and )?(?:stop|do nothing|don['’]t do anything)(?: else)?)?$/.test(
      command,
    )
  )
    return "close";
}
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
  Hospital: ["name", "address", "phone"],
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
function Avatar({ name, id = 0 }: Row) {
  return <i className={"avatar c" + (id % 6)}>{initials(name)}</i>;
}
export default function Home() {
  const theme = useTheme();
  const [slipId, setSlipId] = useState<number>();
  const [department, setDepartment] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [mark, markControl] = useState<Mark>();
  const [activeModel, chooseModel] = useState("");
  const [thread, setThread] = useState<Turn[]>([]);
  const attachment = useAttachment();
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
  // Agent state: the running plan, what the last step produced, and a live
  // view of UI state that async plan steps can read between renders.
  const [plan, setPlan] = useState<AgentPlan>();
  const planAbort = useRef<AbortController>(null);
  const stepResult = useRef<StepOutcome>(undefined);
  const draftOutcome = useRef<StepOutcome>(undefined);
  const live = useRef<Row>({});
  const latestDb = useRef<any>(null);
  const askRef = useRef<(text: string, choice?: Choice) => Promise<void>>(null);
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
  function resetTask() {
    attachment.clear();
    screen.reset();
    stop();
    context.current = {};
    chatHistory.current = [];
    G("");
    N(null);
    setRegistration(undefined);
    planAbort.current?.abort();
    setPlan(undefined);
  }
  function newChat() {
    resetTask();
    setThread([]);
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
    [side, A] = useState(false),
    [menu, M] = useState(false),
    [type, T] = useState(""),
    [review, R] = useState<Row>(),
    [error, E] = useState(""),
    [msg, G] = useState(""),
    [cursor, C] = useState<any>(),
    [localBusy, F] = useState(false),
    [saving, V] = useState(false),
    [next, N] = useState<any>(),
    [ack, K] = useState(false);
  const settings = usePreferences(db?.user.id);
  const { prefs } = settings;
  const format = (day: string) => displayDate(day, prefs);
  const hour = (slot: string) => displayTime(slot, prefs);
  useEffect(() => {
    if (!prefs.waitAlert && queueFilter === "Long wait") setQueueFilter("Waiting");
  }, [prefs.waitAlert, queueFilter]);
  const run = useRef(0),
    reduce = useReducedMotion();
  const { register, reset, setValue, watch, handleSubmit, getValues } =
    useForm<Row>();
  const v = watch();
  const screen = useScreenAgent({
    state: () => ({
      db: latestDb.current,
      review: live.current.review,
      saving: live.current.saving,
    }),
    update: updateTurn,
    showChat: A,
    reduce: !!reduce,
  });
  const busy = localBusy || screen.running;
  const agentic = agentModels.includes(activeModel);
  const vision =
    modelInfo[activeModel]?.provider === "NVIDIA" &&
    db?.models?.includes(superVL);
  live.current = {
    busy,
    saving,
    type,
    review: !!review,
    replacement: !!replacement,
  };
  latestDb.current = db ?? latestDb.current;
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!menu) return;
    const trigger = document.querySelector<HTMLButtonElement>(
      '[aria-label="Navigation"]',
    );
    const overlay = window.matchMedia("(max-width:800px)");
    const dismiss = () => {
      if (!overlay.matches) M(false);
    };
    overlay.addEventListener("change", dismiss);
    // Only a person opening the drawer needs keyboard focus moved into it.
    const manual = !busy;
    if (manual)
      document.querySelector<HTMLButtonElement>("nav .active")?.focus();
    return () => {
      overlay.removeEventListener("change", dismiss);
      if (
        manual &&
        trigger?.isConnected &&
        !document.activeElement?.closest("aside")
      )
        trigger.focus({ preventScroll: true });
    };
  }, [menu]);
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
      // Keep each conversation on the same provider across workspace refreshes.
      if (!activeUser.current) chooseModel(d.model ?? "");
      activeUser.current = d.user.id;
      D(d);
      latestDb.current = d;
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
    const timer = setInterval(check, prefs.refreshSeconds * 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [db?.user.id, saving, prefs.refreshSeconds]);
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
    if (screen.current()) {
      screen.stop();
      return;
    }
    stop();
    planAbort.current?.abort();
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
      const el = e.target;
      if (
        !(el instanceof Element) ||
        el.closest("aside, .cleo-tip, .stop-agent, .ai-icon, .cleo-launch")
      )
        return;
      if (
        mark.tour ||
        el.closest("button,.search,.page-2 tbody tr,.page-7 tbody tr")
      )
        interrupt();
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", manual, true);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", manual, true);
    };
  }, [!!mark, !!mark?.tour]);
  useEffect(() => () => pending.current?.abort(), []);
  function close(saved = false) {
    if (!saved && !screen.current()) screen.dismissPending();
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
    if (i === 6 && screen.current() && db.user.role === "Admin") {
      M(false);
      void requestApproval("ViewAudit", {}, true);
      return;
    }
    close();
    showPage(i);
  }
  function showPage(i: number) {
    setDepartment("");
    setStateFilter("");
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
    if (screen.current()) setAssisted(true);
    reset({
      ...(t === "Appointment"
        ? { status: "Scheduled", day: db.today }
        : t === "Follow-up"
          ? { day: db.today, owner: db.user.name }
          : {}),
      ...row,
    });
    N(follow);
  }
  const direct = [
    "Hospital",
    "ViewPatient",
    "ViewAudit",
    "DeletePatient",
    "DeleteTask",
    "Access",
  ].includes(type);
  const challenge = review?.approval;
  const dialog = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!review || !dialog.current) return;
    const form = dialog.current;
    // A review can arrive while someone is composing the next message.
    // Leave the actual textarea and its selection alone.
    if (!document.activeElement?.closest("aside")) {
      const target =
        form.querySelector<HTMLElement>("#approval-phrase") || form;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    }

    // Autofocus and the agent cursor don't count as human interaction.
    // This is a visual cue only. Don't rerender a controlled field in the
    // middle of an input event, before React has received its new value.
    const timer = window.setTimeout(() => {
      form.dataset.reminder = "";
    }, 10_000);
    function engaged() {
      window.clearTimeout(timer);
      delete form.dataset.reminder;
    }
    const events = ["pointerdown", "keydown", "input"];
    for (const event of events) form.addEventListener(event, engaged, true);
    return () => {
      engaged();
      for (const event of events)
        form.removeEventListener(event, engaged, true);
    };
  }, [review]);
  const ready =
    !challenge?.word || phrase.trim().toUpperCase() === challenge.word;
  useEffect(() => {
    if (!challenge?.word) return;
    const el = document.getElementById("approval-phrase");
    if (!el) return;
    if (reduce || screen.current()) return;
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
      <Login refresh={refresh} theme={theme} />
    ) : (
      <div className="login">Opening workspace…</div>
    );
  const { patients, appointments, doctors, staff, tasks, user, today } = db;
  const modelUnavailable = !!activeModel && !db.models.includes(activeModel);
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
  const slip = slipId && appointments.find((visit: Row) => visit.id === slipId);
  const tokenQuery = search.trim().match(/^(?:token\s*)?#?(\d+)$/i);
  const dayVisits = appointments.filter(
    (a: Row) =>
      a.day === (isQueue ? today : day) &&
      (!department || doctor(a.doctor)?.department === department) &&
      (isQueue || !stateFilter || stateFilter === a.status),
  );
  const daily = dayVisits.filter(
    (a: Row) =>
      (!isQueue || inQueue(a, queueFilter, prefs.waitAlert)) &&
      (tokenQuery
        ? a.opd_token === Number(tokenQuery[1])
        : matches(patient(a.patient), doctor(a.doctor).name, a.status)),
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
  const draftPhone = phoneKey(v.phone);
  const duplicates = type !== "Patient" ? [] : patients.filter(
    (p: Row) =>
      p.id != v.id &&
      ((draftPhone && phoneKey(p.phone) === draftPhone) ||
        (p.name.toLowerCase() === v.name?.toLowerCase() && p.dob === v.dob)),
  );
  const firstName = v.name?.trim().toLowerCase().split(/\s+/)[0];
  const similar =
    type === "Patient" && !v.id && firstName?.length >= 3
      ? patients
          .filter(
            (p: Row) =>
              !duplicates.includes(p) &&
              p.name.toLowerCase().split(/\s+/)[0] === firstName,
          )
          .slice(0, 5)
      : [];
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
    // When a new booking or follow-up is complete, run the server review
    // automatically. The user only has to press Confirm and save.
    if (
      !invalidStatus &&
      !unavailable &&
      !missing.length &&
      !getValues("id") &&
      forms[t]?.autoReview
    ) {
      updateTurn({ progress: "Checking the details…" });
      try {
        const values = getValues();
        const snapshot = await api("review", {
          data: values,
          action: t,
          ack,
          assisted: true,
        });
        if (key !== run.current) {
          api("discard", { key: snapshot.key }).catch(() => {});
          return;
        }
        R(snapshot);
        const known = latestDb.current || db;
        const patient = (id: any) =>
          known.patients.find((p: Row) => p.id == id)?.name;
        const doctor = (id: any) => known.doctors.find((d: Row) => d.id == id);
        const summary =
          t === "Appointment"
            ? patient(values.patient) +
              " with Dr. " +
              doctor(values.doctor)?.name +
              " · " +
              values.day +
              " at " +
              hour(values.slot) +
              " IST."
            : patient(values.patient) +
              " · " +
              values.title +
              " · due " +
              values.day +
              ".";
        updateTurn({
          tool: receipt + "Ready for your confirmation",
          confirm: !snapshot.approval,
          details:
            summary +
            (snapshot.approval?.word
              ? " Type " +
                snapshot.approval.word +
                " in the review box, then confirm."
              : " Press Confirm and save to finish. Nothing is saved until you do."),
        });
        F(false);
        C(null);
        return;
      } catch (e: any) {
        if (key !== run.current) return;
        updateTurn({
          details:
            (e?.message || "I couldn’t verify these details.") +
            " Check the form, then press Review details.",
        });
        F(false);
        return;
      }
    }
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
    const signal = screen.signal();
    V(true);
    F(false);
    E("");
    try {
      const snapshot = await api(
        "review",
        {
          action,
          data,
          assisted: fromChat,
        },
        signal,
      );
      if (signal?.aborted) return;
      stop();
      pendingEdit.current = edit;
      reset({});
      setAssisted(fromChat);
      setPhrase("");
      T(action);
      R(snapshot);
      if (fromChat && !screen.current())
        updateTurn({
          tool: "Waiting for approval",
          details: snapshot.approval?.word
            ? "Type " +
              snapshot.approval.word +
              " in the review box to continue."
            : "Review the details and use the button in the dialog to confirm.",
        });
    } catch (e: any) {
      if (signal?.aborted) return;
      if (screen.current()) {
        screen.stop();
        updateTurn({ reply: e.message, tool: "No action taken" });
        A(true);
      } else if (fromChat)
        updateTurn({ reply: e.message, tool: "No action taken" });
      else throw e;
    } finally {
      V(false);
    }
  }
  const command = dismissal(msg);
  const confirming = /^confirm(?:\s+and\s+save)?[.!]?$/i.test(msg.trim());
  const confirmable =
    !!review &&
    !challenge?.word &&
    !localBusy &&
    (!current || current.version === v.version);
  const canSend =
    !saving &&
    !replacement &&
    ((confirming && confirmable) ||
      !!command ||
      (!busy &&
        !review &&
        !modelUnavailable &&
        !attachment.loading &&
        (!!msg.trim() || (vision && !!attachment.image))));
  async function submitChat(trusted = false) {
    if (!canSend) return;
    // Only an explicit send from the composer can approve the open review.
    // The model, attachments, suggestions and earlier turns never reach here.
    if (confirming) {
      if (!trusted) return;
      G("");
      if (!confirmable) {
        setThread((old) => [
          ...old.slice(-19),
          {
            question: msg.trim(),
            reply: "There’s no open review to confirm.",
          },
        ]);
        return;
      }
      return submit(getValues());
    }
    // Interrupt even an in-flight model request. A queued screenshot is
    // cleared locally before it can turn a dismissal into an image question.
    if (command) {
      const question = msg.trim();
      if (localBusy) updateTurn({ reply: "Stopped.", tool: undefined });
      resetTask();
      const closing = command === "close";
      if (closing) {
        M(false);
        if (type) {
          draftOutcome.current = "cancelled";
          close();
        }
      }
      const reply =
        closing && type
          ? "Closed the form without saving."
          : closing && menu
            ? "Closed the menu."
            : registration
              ? "Registration cancelled. Nothing was saved."
              : "Stopped. I won’t take any further action.";
      setThread((old) => [...old.slice(-19), { question, reply }]);
      return;
    }
    if (!vision || !attachment.image) {
      if (
        vision &&
        /^(?:(?:please|can you|could you)\s+)*(?:capture (?:the |my )?(?:screen|workspace)|(?:take|analy[sz]e) (?:a |the |this )?screenshot)\b/i.test(
          msg.trim(),
        )
      ) {
        await attachment.prepare();
        return;
      }
      if (msg.trim()) G("");
      return ask(msg);
    }
    const question = msg.trim() || "Explain what is visible in this image.";
    const withheld = secretPattern.test(question);
    setThread((old) => [
      ...old.slice(-19),
      {
        question: withheld ? "[Private message withheld]" : question,
        imageAnalysis: true,
        progress: "Analyzing image with Super VL…",
        reply: withheld
          ? "Keep passwords and keys out of chat. The image was not sent."
          : undefined,
      },
    ]);
    if (withheld) return;
    G("");
    const controller = new AbortController();
    const key = ++run.current;
    pending.current = controller;
    F(true);
    try {
      const result = await api(
        "vision",
        { question, image: attachment.image.split(",")[1] },
        controller.signal,
      );
      if (key !== run.current) return;
      updateTurn({
        provider: modelInfo[superVL].label,
        tool: "Image analyzed",
        reply: result.summary,
        imageRequest: result.request,
      });
      attachment.clear();
    } catch (error) {
      if (key === run.current) {
        G((draft) => draft || msg);
        updateTurn({
          providerError:
            error instanceof ApiError
              ? error.message
              : "Couldn’t analyze the image. Try sending it again.",
        });
      }
    } finally {
      if (key === run.current) F(false);
    }
  }
  async function ask(input: string, choice?: Choice) {
    const text = input.trim();
    if (!text || busy || saving || review || replacement || modelUnavailable)
      return;
    const tour =
      !choice && !secretPattern.test(text) && walkthrough(text, user.role);
    if (
      tour &&
      (!tour.length ||
        type ||
        registration ||
        document.querySelector(".staff-tools form, .page-6 details[open]"))
    ) {
      setThread((old) => [
        ...old.slice(-19),
        {
          question: text,
          reply: tour.length
            ? "Finish or cancel the open form before starting a walkthrough."
            : "That section isn’t available for your role.",
        },
      ]);
      return;
    }
    // A tab change starts a new task. Only an untouched appointment form
    // may be dismissed without the user explicitly asking to discard it.
    let navigation: string | undefined;
    if (agentic && !choice && !tour && !secretPattern.test(text)) {
      const tab = text
        .match(
          /^(?:please\s+)?(?:open|go to|switch to)\s+(?:the\s+)?(.+?)(?:\s+(?:tab|page))?[.!]?$/i,
        )?.[1]
        .toLowerCase();
      if (pages.some((p) => p.toLowerCase() === tab)) {
        navigation = tab;
        if (type) {
          if (
            type === "Appointment" &&
            !v.id &&
            !v.patient &&
            !v.doctor &&
            !v.slot &&
            v.day === db.today &&
            !next
          ) {
            close();
          } else {
            screen.dismissPending();
            setThread((old) => [
              ...old.slice(-19),
              {
                question: text,
                reply:
                  "I kept your draft open. Finish it or say “close” to discard it before switching tabs.",
              },
            ]);
            return;
          }
        }
      }
      // Run a directory search as a single cursor task. Once the filter
      // is applied, never let a subsequent step act on a result row.
      const search = text.match(
        /^(?:please )?open (doctors|patients|staff|appointments|visit queue|follow-ups) and search for ["“]?([^"\n”]+?)["”]?[.!]?$/i,
      );
      if (search && !/\b(?:and|then)\b/i.test(search[2])) {
        screen.dismissPending();
        const destination = pages.findIndex(
          (p) => p.toLowerCase() === search[1].toLowerCase(),
        );
        if (readOnly && [4, 5].includes(destination)) {
          setThread((old) => [
            ...old.slice(-19),
            {
              question: text,
              reply: "That directory isn’t available for your role.",
            },
          ]);
          return;
        }
        choice = {
          kind: "view",
          view: { page: destination, search: search[2] },
        };
      }
    }
    if (agentic && !tour && choice?.kind !== "view") {
      const withheld = secretPattern.test(text);
      const reply = withheld
        ? "Keep passwords and keys out of chat. Enter them yourself in the workspace."
        : socialReply(text);
      setThread((old) => [
        ...old.slice(-19),
        {
          question: withheld ? "[Private message withheld]" : text,
          reply,
        },
      ]);
      if (!reply) {
        if (type && !navigation) setAssisted(true);
        await screen.start(text, activeModel, navigation);
      }
      return;
    }
    const hosted =
      !tour && !!activeModel && !choice && !secretPattern.test(text);
    const local = tour
      ? "Guide"
      : hosted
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
      // A picked record refines the existing tool call locally. Keep its label private.
      let model: Row = tour
        ? { intent: "Guide", steps: tour }
        : choice?.kind === "select"
          ? choice.decision
          : {};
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
              providerError: inferenceError(error, activeModel),
            });
          return;
        }
        if (key !== run.current) return;
        if (model.intent !== "Chat")
          updateTurn({ progress: "Checking the workspace…" });
      }
      const intent = local || model.intent;
      stepResult.current = "blocked";
      if (model.intent === "Plan" && Array.isArray(model.steps)) {
        updateTurn({
          reply: model.reply || "Here’s my plan.",
          provider: modelInfo[activeModel]?.label,
          tool: "Planned " + model.steps.length + " steps",
        });
        chatHistory.current = recentExchanges([
          ...chatHistory.current,
          { question, answer: model.reply || "Plan" },
        ]);
        stepResult.current = "done";
        F(false);
        void startPlan(text, model.steps);
        return;
      }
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
        tour ||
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
      stepResult.current =
        result.mode === "collect" ||
        result.options?.length ||
        (result.schedule && (result.issue || intent === "Appointment"))
          ? "input"
          : result.issue
            ? "blocked"
            : undefined;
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
                providerError: inferenceError(error, activeModel),
              });
            return;
          }
          if (key !== run.current) return;
          if ((result.stats || result.issue) && !result.schedule)
            details = result.reply.split("\n").slice(1).join("\n");
          result.reply = response.reply;
        }
        if (summary || intent === "Chat") {
          provider = modelInfo[activeModel].label;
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
        if (innerWidth <= 1050 && result.steps) A(false);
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
              setDirectoryOnly(!tour && !agentic && dest.page === 1);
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
              provider:
                done && !tour ? modelInfo[activeModel]?.label : undefined,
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
    if (saving || localBusy || !ready) return;
    if (!review && type === "Patient" && !/^\d{7,15}$/.test(phoneDigits(data.phone))) {
      E("Enter 7–15 digits. You can include +91, spaces, parentheses or hyphens.");
      return;
    }
    const signal = !review ? screen.signal() : undefined;
    V(true);
    stop();
    E("");
    try {
      if (!review) {
        const snapshot = await api(
          "review",
          { data, action: type, ack, assisted: assisted || screen.current() },
          signal,
        );
        if (!signal?.aborted) R(snapshot);
        return;
      }
      const result = await api("confirm", {
        key: review.key,
        ...(challenge?.word ? { phrase } : { confirmed: true }),
      });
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
      draftOutcome.current = "done";
      if (screen.current()) {
        if (fresh) screen.saved(saved, type === "Patient" && !review.data.id);
        else {
          screen.stop();
          updateTurn({ reply: saved + " Refresh the workspace to continue." });
        }
      } else if (assisted)
        updateTurn({
          reply: saved,
          tool: type === "ViewPatient" ? "Opened patient record" : "Confirmed",
        });
      if (type === "ViewPatient" || type === "DeletePatient") {
        setProfile(type === "ViewPatient" ? result.id : undefined);
        if (type === "DeletePatient") context.current = {};
        P(1);
      } else if (type === "ViewAudit" || type === "Hospital") P(6);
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
      setStateFilter("");
      setDepartment("");
      close(true);
      if (next && !screen.current()) {
        updateTurn({ tool: saved + " Preparing appointment…" });
        P(2);
        open("Appointment", {}, null, true);
        fill("Appointment", { ...next, patient: result.id }, saved + " ");
      }
    } catch (e: any) {
      if (signal?.aborted) return;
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
  askRef.current = ask;
  // Run one planned step through the normal pipeline and wait until it is
  // fully finished, including any draft the user still has to confirm.
  async function performStep(decision: Row, signal: AbortSignal) {
    const idle = () =>
      !live.current.busy &&
      !live.current.saving &&
      !live.current.type &&
      !live.current.review &&
      !live.current.replacement;
    await until(idle, signal);
    stepResult.current = undefined;
    draftOutcome.current = undefined;
    await askRef.current?.(stepCommand(decision), {
      kind: "select",
      decision,
    });
    await wait(80);
    const opened = !!(live.current.type || live.current.review);
    await until(idle, signal);
    if (stepResult.current) return stepResult.current;
    if (opened) return draftOutcome.current ?? "cancelled";
    return "done" as StepOutcome;
  }
  async function startPlan(goal: string, decisions: Row[], from?: AgentPlan) {
    planAbort.current?.abort();
    const controller = new AbortController();
    planAbort.current = controller;
    const start = from
      ? from.steps.findIndex((s) => s.status === "waiting") + 1
      : 0;
    const base: AgentPlan = from
      ? {
          ...from,
          steps: from.steps.map((s) =>
            s.status === "waiting"
              ? { ...s, status: "done", note: undefined }
              : s,
          ),
        }
      : newPlan(goal, decisions);
    await runPlan(
      base,
      (step) => performStep(step.decision, controller.signal),
      setPlan,
      controller.signal,
      start,
    ).catch(() => {});
  }
  function cancelDraft() {
    if (saving) return;
    draftOutcome.current = "cancelled";
    if (assisted && !screen.current())
      updateTurn({
        tool: "Cancelled",
        reply: direct ? "Request cancelled." : "I discarded this draft.",
      });
    close();
  }
  const readOnly = user.role === "Doctor";
  const hideContact = directoryOnly || prefs.hideContact;
  const phoneSearch = phoneKey(search);
  const showList = page !== 0 && !(page === 1 && selected);
  const additions =
    !readOnly &&
    ((showList && [1, 2, 4].includes(page)) ||
      (page === 3 && user.role === "Admin"));
  const latest = new Map<number, Row>();
  for (const visit of appointments)
    if (visit.status !== "Cancelled") latest.set(visit.patient, visit);
  const departments = Array.from(
    new Set<string>(doctors.map((d: Row) => d.department)),
  ).sort();
  const patientState = (p: Row) =>
    p.created === today
      ? "New today"
      : latest.has(p.id)
        ? "Has visits"
        : "No visits";
  const doctorState = (d: Row) => (d.active ? "Active" : "Inactive");
  const statusOptions =
    page === 2
      ? statuses
      : page === 3
        ? ["Active", "Inactive"]
        : ["New today", "Has visits", "No visits"];
  const filter = (d: Row | undefined, status: string) =>
    (!department || department === d?.department) &&
    (!stateFilter || stateFilter === status);
  const toggle = () => {
    A(!side);
    M(false);
  };
  return (
    <div
      className={"shell " + (side ? "withAI " : "") + (menu ? "menu" : "")}
      data-compact={prefs.compact || undefined}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu) M(false);
      }}
    >
      {menu && (
        <button
          className="scrim"
          tabIndex={-1}
          aria-label="Close navigation"
          onClick={() => M(false)}
        />
      )}
      <nav
        inert={!!review}
        aria-label="Workspace navigation"
        onKeyDown={(e) => {
          if (!menu || e.key !== "Tab") return;
          const buttons = e.currentTarget.querySelectorAll("button");
          const first = buttons[0],
            last = buttons[buttons.length - 1];
          if (e.shiftKey && e.target === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && e.target === last) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <div className="logo">
          <b />
          SysEngine
          {menu && (
            <button
              className="mobile"
              aria-label="Close menu"
              onClick={() => M(false)}
            >
              <X />
            </button>
          )}
        </div>
        {[0, 2, 3, 1, 7, 4, 5, 6]
          .filter((i) => !readOnly || ![4, 5].includes(i))
          .map((i) => {
            const label = pages[i];
            const Icon = icons[i];
            return (
              <button
                key={label}
                id={"nav-" + i}
                className={page === i ? "active" : ""}
                aria-current={page === i ? "page" : undefined}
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
        <button className="cleo-launch" onClick={toggle}>
          <Sparkles />
          <strong>Cleo AI</strong>
          <small>Search records, book visits and explore SysEngine.</small>
          <b>
            {side ? "Close assistant" : "Open assistant"}
            <ArrowRight />
          </b>
        </button>
        <div className="org" title={db.hospital?.name}>
          <Hospital /> <span>{db.hospital?.name || "City Hospital"}</span>
        </div>
      </nav>
      <section inert={menu}>
        <WorkspaceHeader
          key={page + ":" + !!selected}
          {...{ db, menu, offline, refresh, search, side, toggle, go, theme, prefs }}
          setMenu={M}
          challenge={!!review}
          title={pages[page]}
          local={showList && page !== 6}
          setSearch={(value: string) => {
            if (mark) interrupt();
            S(value);
          }}
          queue={setQueueFilter}
          scope={setScope}
        />
        <main ref={main} inert={!!review}>
          {page === 0 && (
            <Dashboard
              {...{ db, day, open, go, prefs }}
              change={B}
              queue={setQueueFilter}
              scope={setScope}
            />
          )}
          {showList && (additions || [1, 2, 3, 7].includes(page)) && (
            <div className="row heading">
              {[1, 2, 3, 7].includes(page) && (
                <div className="filters">
                  <select
                    aria-label="Department"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    <option value="">Department</option>
                    {departments.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                  {!isQueue && (
                    <select
                      aria-label="Status filter"
                      value={stateFilter}
                      onChange={(e) => setStateFilter(e.target.value)}
                    >
                      <option value="">Status</option>
                      {statusOptions.map((s: string) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  )}
                  {page === 2 && (
                    <div className="date">
                      <button
                        aria-label="Previous day"
                        onClick={() => B(shift(day, -1))}
                      >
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
                      <button
                        aria-label="Next day"
                        onClick={() => B(shift(day, 1))}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                  {isQueue && <small>{format(today)} · {db.time} IST</small>}
                  {(department || stateFilter) && (
                    <button
                      className="link"
                      onClick={() => {
                        setDepartment("");
                        setStateFilter("");
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              )}
              {isQueue && <TokenDisplay {...{db, department, offline, refresh}} />}
              {additions && (
                <button
                  className="primary"
                  onClick={() => {
                    if (page === 3) {
                      go(5);
                      setStaffRequest({ role: "Doctor", department });
                    } else if (page === 1) open("Patient");
                    else if (page === 4) open("Follow-up");
                    else open("Appointment", { day });
                  }}
                >
                  <Plus />
                  {page === 1
                    ? "Add patient"
                    : page === 4
                      ? "Add follow-up"
                      : page === 3
                        ? "Add doctor"
                        : "New appointment"}
                </button>
              )}
            </div>
          )}
          {page === 1 && selected && (
            <Timeline
              db={db}
              prefs={prefs}
              patient={selected}
              open={open}
              back={() => setProfile(undefined)}
              readOnly={readOnly}
            />
          )}
          {page === 3 && (
            <Doctors
              db={db}
              doctors={doctors.filter(
                (d: Row) =>
                  matches(d.name, d.department) && filter(d, doctorState(d)),
              )}
              book={(doctor: number) => open("Appointment", { doctor })}
            />
          )}
          {showList && page !== 3 && (
            <div className={page===6 ? "settings-page page-6" : "box list-page page-" + page}>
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
                    ...(prefs.waitAlert ? ["Long wait"] : []),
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
                      {tab === "All" ? "Active" : tab === "Long wait" ? "≥ " + prefs.waitAlert + " min" : tab}{" "}
                      <small>
                        {
                          dayVisits.filter((a: Row) =>
                            inQueue(a, tab, prefs.waitAlert),
                          ).length
                        }
                      </small>
                    </button>
                  ))}
                </div>
              )}
              {[2, 7].includes(page) && (
                <Table
                  key={[
                    page,
                    day,
                    department,
                    stateFilter,
                    search,
                    queueFilter,
                  ].join("/")}
                  headings={[
                    "Patient name",
                    isQueue ? "OPD token" : "Date",
                    "Time",
                    "Department",
                    "Doctor name",
                    "Status",
                    "Action",
                  ]}
                  rows={daily.map((a: Row) => (
                    <tr key={a.id} onClick={() => open("Appointment", a)}>
                      <td>
                        <div className="person">
                          <Avatar name={patient(a.patient)} id={a.patient} />
                          {patient(a.patient)}
                        </div>
                      </td>
                      <td>
                        {isQueue ? (a.opd_token ? <b className="opd-number">{tokenText(a.opd_token)}</b> : "—") : format(a.day)}
                      </td>
                      <td>{hour(a.slot)}</td>
                      <td>{doctor(a.doctor).department}</td>
                      <td>
                        <div className="clinician">
                          <Portrait doctor={doctor(a.doctor)} demo={db.demo} />
                          Dr. {doctor(a.doctor).name}
                        </div>
                      </td>
                      <td>
                        <em className={"status t" + statuses.indexOf(a.status)}>
                          {a.status}
                        </em>
                        {isQueue && a.status === "Waiting" && a.wait_minutes != null && (
                          <small className={longWait(a,prefs.waitAlert) ? "long-wait" : ""}>
                            {a.wait_minutes} min waiting
                          </small>
                        )}
                      </td>
                      <td>
                        <div className="visit-actions">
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
                            {!readOnly && a.status === "Scheduled"
                              ? "Reschedule"
                              : "View"}{" "}
                            <ChevronRight />
                          </button>
                        )}
                        {!["Cancelled", "No show"].includes(a.status) && (
                          <button className="print-slip" title={a.opd_token ? "Print OPD token slip" : "Print appointment slip"}
                            aria-label={"Print slip for appointment #" + a.id}
                            onClick={e=>{e.stopPropagation();setSlipId(a.id);}}>
                            <Printer />
                          </button>
                        )}
                        </div>
                      </td>
                    </tr>
                  ))}
                />
              )}
              {page === 1 && (
                <Table
                  key={[page, scope, search, department, stateFilter].join("/")}
                  headings={[
                    "Patient name",
                    "Phone",
                    "Birth date",
                    "Latest visit",
                    "Doctor name",
                    "Status",
                    "Action",
                  ]}
                  rows={patients
                    .filter(
                      (p: Row) =>
                        filter(
                          doctor(latest.get(p.id)?.doctor),
                          patientState(p),
                        ) &&
                        (scope !== "New today" || p.created === today) &&
                        (search.startsWith("#")
                          ? search === "#" + p.id
                          : matches(p.name, p.phone, p.id) || (phoneSearch && phoneKey(p.phone).includes(phoneSearch))),
                    )
                    .map((p: Row) => (
                      <tr key={p.id}>
                        <td>
                          <button
                            onClick={() =>
                              screen.current()
                                ? requestApproval(
                                    "ViewPatient",
                                    { id: p.id, version: p.version },
                                    true,
                                  )
                                : directoryOnly
                                  ? ask("Show history for patient #" + p.id)
                                  : setProfile(p.id)
                            }
                          >
                            <Avatar {...p} />
                            {p.name} · #{p.id}
                          </button>
                        </td>
                        <td>{hideContact ? "Private" : p.phone}</td>
                        <td>{hideContact ? "Private" : format(p.dob)}</td>
                        <td>
                          {latest.has(p.id)
                            ? format(latest.get(p.id).day)
                            : "—"}
                        </td>
                        <td>
                          {latest.has(p.id) ? (
                            <div className="clinician">
                              <Portrait
                                doctor={doctor(latest.get(p.id).doctor)}
                                demo={db.demo}
                              />
                              Dr. {doctor(latest.get(p.id).doctor).name}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <em
                            className={
                              "status " +
                              (p.created === today
                                ? "t0"
                                : latest.has(p.id)
                                  ? "t3"
                                  : "neutral")
                            }
                          >
                            {patientState(p)}
                          </em>
                        </td>
                        <td>
                          <button
                            data-patient-id={p.id}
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
              {page === 4 && (
                <DueFilters {...{ scope, setScope, tasks, today, user }} />
              )}
              {page === 4 && (
                <Table
                  key={[page, scope, search].join("/")}
                  headings={["Patient", "Task", "Assigned to", "Due", "Action"]}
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
                  reviewAccess={(action: string, data: Row) =>
                    requestApproval(action, data, screen.current())
                  }
                />
              )}
              {page === 6 && (
                <Account
                  {...db}
                  {...{ theme, settings, saving }}
                  review={(action: string, data: Row) =>
                    requestApproval(action, data, screen.current())
                  }
                />
              )}
            </div>
          )}
        </main>
        {type && (
          <div className={review ? "shade review-focus" : "shade"}>
            <form
              ref={dialog}
              className="dialog"
              role="dialog"
              tabIndex={-1}
              aria-labelledby="dialog-title"
              aria-modal={!!review && !side}
              onKeyDown={(event) => {
                if (event.key === "Escape") cancelDraft();
              }}
              onSubmit={(event) => {
                if (
                  review &&
                  (!challenge?.word || !event.nativeEvent.isTrusted)
                ) {
                  event.preventDefault();
                  return;
                }
                void handleSubmit(submit)(event);
              }}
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
                  disabled={saving}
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
                  {type === "Hospital" ? ({name:"Hospital name",address:"Address",phone:"Phone number"})[f] : labels[f]}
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
                      )?.[1] || (review?.data || v)[f] || "—"}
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
                      inputMode={f === "phone" ? "tel" : undefined}
                      maxLength={f==="phone" ? 32 : undefined}
                      placeholder={f === "phone" ? "+91 98765 43210 or 7–15 digits" : undefined}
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
              {type === "Patient" &&
                (duplicates.length > 0 || similar.length > 0) &&
                !review && (
                  <div role="status">
                    Possible matches{" "}
                    {[...duplicates, ...similar].map((p: Row) => (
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
                    {duplicates.length > 0 && (
                      <label>
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={(e) => K(e.target.checked)}
                        />{" "}
                        Different patient
                      </label>
                    )}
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
                    type={review && !challenge?.word ? "button" : "submit"}
                    onMouseDown={(event) => {
                      if (
                        event.button === 0 &&
                        document.activeElement?.matches(".composer textarea")
                      )
                        event.preventDefault();
                    }}
                    onClick={(event) => {
                      if (review && !event.isTrusted) event.preventDefault();
                      else if (review && !challenge?.word)
                        void submit(getValues());
                    }}
                    data-review-draft={!review && !direct ? "" : undefined}
                    data-human={review || direct ? "" : undefined}
                    className={
                      challenge?.word === "DELETE"
                        ? "primary danger"
                        : "primary"
                    }
                    disabled={
                      saving ||
                      !ready ||
                      localBusy ||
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
      {slip && <OpdSlip db={db} visit={slip} language={prefs.language} onClose={()=>setSlipId(undefined)}/>}
      {side && (
        <aside>
          <header>
            <Sparkles />
            AI Assistant
            <div className="grow" />
            <button
              aria-label="Start guided tour"
              title="Walk me through SysEngine"
              disabled={busy || saving || !!review}
              onClick={() => ask("Walk me through SysEngine")}
            >
              <BookOpen />
            </button>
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
                <button
                  className="suggest tour-start"
                  disabled={busy || saving || !!review}
                  onClick={() => ask("Walk me through SysEngine")}
                >
                  <BookOpen /> Walk me through SysEngine <ArrowUpRight />
                </button>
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
                ask={
                  (!type || agentic) && !saving && !review && !attachment.image
                    ? ask
                    : undefined
                }
                confirmation={
                  review && type && !challenge && !direct && !saving
                    ? {
                        onConfirm: () => submit(getValues()),
                        onCancel: cancelDraft,
                      }
                    : undefined
                }
              />
            )}
          </div>
          {plan && (
            <AgentPlanCard
              plan={plan}
              onStop={interrupt}
              onResume={() => startPlan(plan.goal, [], plan)}
              onDismiss={() => setPlan(undefined)}
            />
          )}
          {busy && (
            <button className="stop-agent" onClick={interrupt}>
              Stop agent
            </button>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              e.currentTarget
                .querySelector("textarea")
                ?.focus({ preventScroll: true });
              if (!confirming) void submitChat();
            }}
          >
            {vision && (
              <ImageTools
                attachment={attachment}
                disabled={busy || saving || !!review}
              />
            )}
            <textarea
              aria-label="Ask assistant"
              className={
                confirming && confirmable && canSend
                  ? "confirm-command"
                  : undefined
              }
              onPaste={(e) => {
                const file = e.clipboardData.files[0];
                if (vision && file && !busy && !saving && !review) {
                  e.preventDefault();
                  void attachment.prepare(file);
                }
              }}
              maxLength={800}
              placeholder={
                challenge?.word
                  ? "Use the review dialog to approve deletion"
                  : review
                    ? "Type confirm to approve or close to cancel"
                    : vision && attachment.image
                      ? "Ask about this image or describe a task…"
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
                  if (!e.repeat) void submitChat(e.isTrusted);
                }
              }}
            />
            <div className="row">
              <small title={activeModel || "Local commands only"}>
                <Sparkles />
                {db.ai || modelUnavailable ? (
                  <select
                    className="model"
                    aria-label="Assistant model"
                    disabled={busy || !!review || saving}
                    value={activeModel}
                    onChange={(e) => {
                      newChat();
                      chooseModel(e.target.value);
                      setDirectoryOnly(false);
                      N(null);
                    }}
                  >
                    {modelUnavailable && (
                      <option disabled value={activeModel}>
                        Choose a model
                      </option>
                    )}
                    {db.models.map((id: string) => (
                      <option key={id} value={id}>
                        {modelInfo[id].label}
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
                type={confirming ? "button" : "submit"}
                onClick={(event) => {
                  if (confirming) void submitChat(event.isTrusted);
                }}
                onMouseDown={(e) => {
                  if (e.button === 0) e.preventDefault();
                }}
                disabled={!canSend}
                aria-label="Send"
              >
                <ArrowUp />
              </button>
            </div>
            {modelUnavailable ? (
              <small role="status">
                This model is no longer configured. Choose another option.
              </small>
            ) : (
              activeModel && (
                <small className="provider-info">
                  {agentic
                    ? modelInfo[activeModel].provider +
                      " sees chat and workspace data, including phone numbers and birth dates. Use fictional data only."
                    : "Chats go to Anthropic. Use fictional data only."}
                </small>
              )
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
            fill(replacement.type, replacement.data);
          }}
        />
      )}
      {mark && <WorkspaceCursor mark={mark} reduce={!!reduce} />}
      {screen.mark && !review && (
        <WorkspaceCursor mark={screen.mark} reduce={!!reduce} />
      )}
      {screen.running && !side && (
        <div className="agent-dock">
          <Sparkles aria-hidden />
          <span role="status">{screen.progress}</span>
          <button className="stop-agent" onClick={interrupt}>
            Stop agent
          </button>
        </div>
      )}
      {cursor && (!review || cursor.field === "approval") && (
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
              fill="#3264ec"
            />
          </svg>
          <b>{cursor.field === "approval" ? "Your turn" : "Cleo"}</b>
        </motion.div>
      )}
    </div>
  );
}
function Table({ headings, rows }: Row) {
  const [current, jump] = useState(0);
  const [size, resize] = useState(10);
  const total = Math.ceil(rows.length / size);
  const index = Math.max(0, Math.min(current, total - 1));
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {headings.map((h: string) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>{rows.slice(index * size, index * size + size)}</tbody>
        </table>
        {!rows.length && <p className="pad">No matching records</p>}
      </div>
      {rows.length > 0 && (
        <div className="pagination">
          <select
            value={size}
            aria-label="Rows per page"
            onChange={(e) => {
              resize(+e.target.value);
              jump(0);
            }}
          >
            {[10, 25, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <span>
            {index * size + 1}–{Math.min((index + 1) * size, rows.length)} of{" "}
            {rows.length}
          </span>
          <div className="grow" />
          <button
            aria-label="Previous page"
            disabled={!index}
            onClick={() => jump(index - 1)}
          >
            <ChevronLeft />
          </button>
          {Array.from({ length: total }, (_, i) => i)
            .filter(
              (i) => i === 0 || i === total - 1 || Math.abs(i - index) <= 1,
            )
            .map((i) => (
              <button
                aria-current={index === i ? "page" : undefined}
                key={i}
                onClick={() => jump(i)}
              >
                {i + 1}
              </button>
            ))}
          <button
            aria-label="Next page"
            disabled={index === total - 1}
            onClick={() => jump(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </>
  );
}

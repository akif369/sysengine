// Cleo UI action engine.
//
// One place that knows what the workspace contains (pages, modals, forms),
// how to read loose human input (names with typos, "tommarow 10pm"), and how
// to run a multi-step agent plan. page.tsx supplies the concrete UI hooks.
//
// The engine never grants authority. Every step goes through the same
// validation, role checks and server review as a typed request, and every
// write stops for the signed-in user's confirmation.
import type { Row } from "../lib/client";
import { slots } from "../lib/schedule";
import { tomorrowWord } from "../../shared/workflow.mjs";
export { tomorrowWord };

/* ------------------------------------------------------------------ */
/* Registries                                                          */
/* ------------------------------------------------------------------ */

export const pageNames = [
  "Dashboard",
  "Patients",
  "Appointments",
  "Doctors",
  "Follow-ups",
  "Staff",
  "Settings",
  "Visit queue",
] as const;
export type PageName = (typeof pageNames)[number];
export const pageIndex = (name: string) =>
  pageNames.findIndex((p) => p.toLowerCase() === name.toLowerCase());

// Modal registry: the engine waits on these before acting and the runner
// pauses while a user-owned modal (approval, walkthrough) is open.
export const modals = {
  form: { selector: ".dialog", owner: "agent" },
  approval: { selector: ".review-focus", owner: "user" },
  walkthrough: { selector: ".cleo-tip", owner: "user" },
  staffForm: { selector: ".staff-tools form", owner: "user" },
} as const;
export type ModalName = keyof typeof modals;
export function openModals(): ModalName[] {
  if (typeof document === "undefined") return [];
  return (Object.keys(modals) as ModalName[]).filter(
    (name) => !!document.querySelector(modals[name].selector),
  );
}

// Form registry. autoReview: when Cleo has filled every field of a NEW
// record, it runs the server review itself so the user only confirms.
export const forms: Record<
  string,
  { page: number; fields: string[]; autoReview: boolean }
> = {
  Patient: { page: 1, fields: ["name", "phone", "dob"], autoReview: false },
  Appointment: {
    page: 2,
    fields: ["patient", "doctor", "day", "slot", "status"],
    autoReview: true,
  },
  "Follow-up": {
    page: 4,
    fields: ["patient", "title", "owner", "day"],
    autoReview: true,
  },
};

/* ------------------------------------------------------------------ */
/* Tolerant input resolvers                                            */
/* ------------------------------------------------------------------ */

export const patientWord = "(?:patient|paitent|pateint|patiant|patint|pt)";

export function clock(slot: string) {
  const h = +slot.slice(0, 2);
  return (h % 12 || 12) + slot.slice(2) + (h >= 12 ? " PM" : " AM");
}

// Edit distance where swapping two neighbouring letters counts as one typo.
export function distance(a: string, b: string) {
  if (a === b) return 0;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)),
  );
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

const honorific =
  /^(?:dr\.?|doctor|mr\.?|mrs\.?|ms\.?|miss|patient|paitent|pateint)\s+/i;
export const normalize = (s = "") =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(honorific, "")
    .replace(honorific, "");

const close = (query: string, token: string) => {
  if (token.startsWith(query) && query.length >= 3) return true;
  const allowed = query.length <= 3 ? 0 : query.length <= 6 ? 1 : 2;
  return distance(query, token) <= allowed;
};

/** Find a record by a typed name, tolerating typos and partial names. */
export function matchName<T extends Row>(
  query: string | undefined,
  rows: T[],
): { match?: T; candidates: T[]; exact: boolean } {
  const q = normalize(query);
  if (!q) return { candidates: [], exact: false };
  const exact = rows.filter((r) => normalize(r.name) === q);
  if (exact.length === 1)
    return { match: exact[0], candidates: exact, exact: true };
  const words = q.split(" ");
  const scored = rows
    .map((row) => {
      const tokens = normalize(row.name).split(" ");
      let score = 0;
      for (const w of words) {
        const hit = tokens.find((t) => t === w)
          ? 2
          : tokens.some((t) => close(w, t))
            ? 1
            : 0;
        if (!hit) return { row, score: -1 };
        score += hit;
      }
      return { row, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  const candidates = scored.map((s) => s.row);
  const best = scored[0];
  const unique =
    best && (scored.length === 1 || scored[1].score < best.score)
      ? best.row
      : undefined;
  return { match: unique, candidates, exact: false };
}

/** "10 pm", "10:00pm", "10.30 am", "at 3", "noon", "22:00" -> "HH:MM". */
export function parseTime(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/\bnoon\b/.test(lower)) return "12:00";
  const m =
    lower.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/) ||
    lower.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b(?![-/])/) ||
    lower.match(/\bat\s+(\d{1,2})\b(?![:./-]?\d)/);
  if (!m) return;
  let h = +m[1];
  const min = m[2] || "00";
  const suffix = m[3]?.[0];
  if (suffix === "p" && h < 12) h += 12;
  if (suffix === "a" && h === 12) h = 0;
  // "at 3" without am/pm: clinic runs 9 to 5, so 1-8 means afternoon.
  if (!suffix && !m[2] && h >= 1 && h <= 8) h += 12;
  if (h > 23 || +min > 59) return;
  return String(h).padStart(2, "0") + ":" + min;
}

const weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? date.toISOString().slice(0, 10)
    : undefined;
};
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

/** today / tomorrow (typos ok) / day after tomorrow / next friday / 19 dec / 19-12-2026. */
export function parseDay(text: string, today: string): string | undefined {
  const lower = text.toLowerCase();
  const year = +today.slice(0, 4);
  const isoDate = lower.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoDate) return iso(+isoDate[1], +isoDate[2], +isoDate[3]);
  const dmy = lower.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/);
  if (dmy) return iso(+dmy[3], +dmy[2], +dmy[1]);
  if (/day after to?m+[oa]+r+[oa]*w/.test(lower)) return addDays(today, 2);
  if (tomorrowWord.test(lower)) return addDays(today, 1);
  if (/\b(today|tonight)\b/.test(lower)) return today;
  if (/\byesterday\b/.test(lower)) return addDays(today, -1);
  const named =
    lower.match(
      /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?(?:,?\s+(\d{4}))?\b/,
    ) || null;
  const namedAlt = lower.match(
    /\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/,
  );
  const fullMonths = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
  ];
  for (const [d, mo, y] of [
    named ? [named[1], named[2], named[3]] : [],
    namedAlt ? [namedAlt[2], namedAlt[1], namedAlt[3]] : [],
  ]) {
    const index =
      mo && mo.length >= 3
        ? fullMonths.findIndex(
            (f) =>
              f.startsWith(mo) ||
              (mo.length === 4 && mo === f.slice(0, 3) + "t"),
          )
        : -1;
    if (index < 0) continue;
    let day = iso(y ? +y : year, index + 1, +d);
    if (day && !y && day < today) day = iso(year + 1, index + 1, +d);
    if (day) return day;
  }
  const wd = lower.match(
    /\b(?:(next|this|coming)\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|rs|rsday|urday)?\b/,
  );
  if (wd) {
    const target = weekdays.indexOf(wd[2]);
    const now = new Date(today + "T12:00Z").getUTCDay();
    let ahead = (target - now + 7) % 7;
    if (ahead === 0 || wd[1] === "next") ahead = ahead || 7;
    return addDays(today, ahead);
  }
}

/** Closest open times to the one asked for, for one-tap alternatives. */
export function nearestSlots(times: string[], wanted?: string, n = 4) {
  if (!wanted) return times.slice(0, n);
  const minutes = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3);
  return [...times]
    .sort(
      (a, b) =>
        Math.abs(minutes(a) - minutes(wanted)) -
        Math.abs(minutes(b) - minutes(wanted)),
    )
    .slice(0, n)
    .sort();
}
export const clinicSlot = (slot?: string) => !!slot && slots.includes(slot);

/* ------------------------------------------------------------------ */
/* Agent plans                                                         */
/* ------------------------------------------------------------------ */

export type StepStatus =
  "pending" | "running" | "waiting" | "done" | "skipped" | "failed";
export type PlanStep = {
  label: string;
  decision: Row;
  status: StepStatus;
  note?: string;
};
export type AgentPlan = {
  goal: string;
  steps: PlanStep[];
  status: "running" | "waiting" | "done" | "stopped" | "failed";
};
/** What happened when a single step ran. */
export type StepOutcome =
  | "done" // lookup answered, navigation finished, change saved
  | "input" // Cleo needs a choice or missing detail from the user
  | "blocked" // validation or permission stopped the step
  | "cancelled"; // the user cancelled the draft or approval

const verbs: Row = {
  Appointment: "Book",
  Patient: "Register",
  "Follow-up": "Create follow-up",
  Reschedule: "Reschedule",
  VisitStatus: "Update visit",
  EditPatient: "Edit patient",
  Complete: "Complete follow-up",
  Availability: "Check availability",
  Appointments: "Check appointments",
  Queue: "Check the queue",
  Patients: "Find patients",
  Doctors: "Find doctors",
  Tasks: "Check follow-ups",
  Overview: "Check the dashboard",
  Search: "Search",
  Guide: "Walk through",
  History: "Open patient record",
};
export function describeStep(d: Row): string {
  const parts = [
    d.status && d.intent === "VisitStatus" ? "→ " + d.status : "",
    d.name,
    d.doctorName ? "Dr. " + String(d.doctorName).replace(/^dr\.?\s*/i, "") : "",
    d.title,
    d.query,
    d.day,
    d.slot ? clock(d.slot) : "",
  ].filter(Boolean);
  return (
    (verbs[d.intent] || d.intent) +
    (parts.length ? " · " + parts.join(" · ") : "")
  );
}

/** The phrase handed to the local pipeline for a planned step. */
export function stepCommand(d: Row): string {
  const bits = [
    describeStep(d),
    d.record
      ? (d.intent === "Complete" || d.intent === "DeleteTask"
          ? "task #"
          : "appointment #") + d.record
      : "",
    d.patientId ? "patient #" + d.patientId : "",
  ].filter(Boolean);
  return bits.join(" ");
}

export function newPlan(goal: string, decisions: Row[]): AgentPlan {
  return {
    goal,
    status: "running",
    steps: decisions.map((decision) => ({
      decision,
      label: describeStep(decision),
      status: "pending",
    })),
  };
}

/**
 * Run each step in order. `perform` executes one step through the normal
 * assistant pipeline and resolves when it is fully finished, including the
 * user's confirmation for a write. The plan pauses on "input", stops on
 * "blocked" or "cancelled", and can be aborted at any time.
 */
export async function runPlan(
  plan: AgentPlan,
  perform: (step: PlanStep, index: number) => Promise<StepOutcome>,
  update: (plan: AgentPlan) => void,
  signal: AbortSignal,
  from = 0,
) {
  let current: AgentPlan = { ...plan, status: "running" };
  const set = (index: number, status: StepStatus, note?: string) => {
    current = {
      ...current,
      steps: current.steps.map((s, i) =>
        i === index ? { ...s, status, note } : s,
      ),
    };
    update(current);
  };
  update(current);
  for (let i = from; i < current.steps.length; i++) {
    if (signal.aborted) break;
    set(i, "running");
    let outcome: StepOutcome;
    try {
      outcome = await perform(current.steps[i], i);
    } catch {
      outcome = signal.aborted ? "cancelled" : "blocked";
    }
    if (signal.aborted) {
      set(i, "skipped", "Stopped");
      break;
    }
    if (outcome === "done") {
      set(i, "done");
      continue;
    }
    if (outcome === "input") {
      set(i, "waiting", "Needs your answer");
      current = { ...current, status: "waiting" };
      update(current);
      return current;
    }
    set(
      i,
      outcome === "cancelled" ? "skipped" : "failed",
      outcome === "cancelled" ? "Cancelled" : "Couldn’t complete",
    );
    for (let j = i + 1; j < current.steps.length; j++) set(j, "skipped");
    current = {
      ...current,
      status: outcome === "cancelled" ? "stopped" : "failed",
    };
    update(current);
    return current;
  }
  current = {
    ...current,
    status: signal.aborted ? "stopped" : "done",
    steps: current.steps.map((s) =>
      s.status === "pending" || s.status === "running"
        ? { ...s, status: "skipped" }
        : s,
    ),
  };
  update(current);
  return current;
}

/** Resolve once `test` is true, polling so it can read refs set by React. */
export async function until(
  test: () => boolean,
  signal: AbortSignal,
  every = 120,
) {
  while (!test()) {
    signal.throwIfAborted();
    await new Promise((r) => setTimeout(r, every));
  }
}

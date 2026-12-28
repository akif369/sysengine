import { parse } from "./parse";
import {
  matchName,
  parseDay,
  parseTime,
  nearestSlots,
  patientWord,
} from "./engine";
import { secretPattern } from "../../shared/models.mjs";
import type { Row } from "../lib/client";
import {
  queueActions,
  statuses,
  transitions,
  toolIssues,
} from "../../shared/workflow.mjs";
import { scheduleFor, slots, type Schedule } from "../lib/schedule";

export type Topic = {
  topic?: string;
  patient?: number;
  doctor?: number;
  day?: string;
  visit?: number;
};
export type Decision = {
  reply: string;
  issue?: keyof typeof toolIssues;
  stats?: { count?: number; booked?: number; waiting?: number };
  account?: { name?: string; role?: string; department?: string };
  tool?: string;
  suggestions?: string[];
  schedule?: Schedule;
  options?: { label: string; command: string; decision: Row }[];
  view?: {
    page: number;
    day?: string;
    search?: string;
    scope?: string;
    queue?: string;
  };
  draft?: { type: string; row?: Row; data: Row; next?: Row };
  review?: { type: string; data: Row };
  context?: Topic;
};
const visitChanges: [RegExp, string][] = [
  [/\b(cancel|delete|remove)\b/i, "Cancelled"],
  [/\b(no[ -]?show|didn't show)\b/i, "No show"],
  [/\b(check[ -]?in|mark .+waiting)\b/i, "Waiting"],
  [
    /\b(start (?:the )?(visit|consultation)|in consultation)\b/i,
    "In consultation",
  ],
  [/\b(complete|finish|completed|end visit)\b/i, "Completed"],
];
const follow = /\b(follow[ -]?ups?|tasks?)\b/i;
const visit = /\b(appoint(?:ments?)?|appts?|bookings?|visits?|schedule)\b/i;
export const navigate =
  /(?:^|\b(?:please|you|then|and|to)\s+)(?:open|navigate to|go to|take me to|switch to|bring up|launch)\b/i;
const continuation =
  /^(?:and |how about |what about |for |on )?(?:today|tomorrow|to?m+[oa]+r+[oa]*w+|tmrw?|yesterday|\d{4}-\d\d-\d\d)[?.! ]*$/i;
// "book Dr Shah for John Smith tomorrow" -> "John Smith"
const stopWord =
  "(?:for|and|at|on|with|by|from|to|in|next|this|today|tonight|tomorrow|to?m+[oa]+r+[oa]*w+|tmrw?|dr\\.?|doctor|" +
  patientWord.slice(3, -1) +
  "|please|am|pm|appointment|appoint|visit|booking)";
const patientFor = new RegExp(
  "\\bfor\\s+(?:" +
    patientWord +
    "\\s+)?(?!" +
    stopWord +
    "\\b|(?:me|him|her|them|the|a|an)\\b)([\\p{L}'-]+(?:\\s+(?!" +
    stopWord +
    "\\b)[\\p{L}'-]+){0,3})",
  "iu",
);
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const clock = (s: string) =>
  (+s.slice(0, 2) % 12 || 12) +
  s.slice(2) +
  (+s.slice(0, 2) >= 12 ? " PM" : " AM");
const writes = [
  "Patient",
  "Appointment",
  "Follow-up",
  "EditPatient",
  "Reschedule",
  "VisitStatus",
  "Complete",
  "DeleteTask",
  "DeletePatient",
  "Access",
];

// Command grammar for the explicitly local assistant and local option buttons.
export function localIntent(text: string, context: Topic, form = ""): string {
  if (secretPattern.test(text)) return "Secret";
  if (
    /^(hi+|hey+|hello+|hello there|hiya|good (morning|evening|afternoon)|namaste|hey there)( cleo| assistant| there| ai)?[!,.? ]*$/i.test(
      text,
    )
  )
    return "Greeting";
  if (
    /^(help|what can you do|how can you help|who are you|what can i ask|what can you access|what do you do)\b/i.test(
      text,
    )
  )
    return "Help";
  if (/^(thanks|thank you|thx|bye)\b/i.test(text)) return "Thanks";
  if (/^(confirm|delete|yes|approve|save|submit)[! .]*$/i.test(text))
    return "Approval";
  if (/\b(don't|do not|never|without)\b/i.test(text)) return "Hold";
  if (
    /\b(patient|registration)\b/i.test(text) &&
    /^(?:how (?:do|can|to)|what (?:details|information|fields)|can i)\b/i.test(
      text,
    ) &&
    /\b(add|register|create|registration|new)\b/i.test(text)
  )
    return "PatientGuide";
  if (
    /^(how (?:do|can|should|to|would)|can i|what happens|what is (?:a|an|the difference)|is it possible|explain)\b/i.test(
      text,
    )
  )
    return "";
  if (
    /\b(all|everything|every|multiple|bulk|these)\b/i.test(text) &&
    /\b(cancel|enable|disable|update|reschedule|complete|delete|remove|erase|purge|wipe)\b/i.test(
      text,
    )
  )
    return "Bulk";
  if (/\b(delete|remove|erase|purge|wipe)\b/i.test(text)) {
    if (/\band\b/i.test(text)) return "Bulk";
    if (follow.test(text)) return "DeleteTask";
    if (visit.test(text)) return "VisitStatus";
    if (/\b(staff|users?|accounts?|doctors?|audit)\b/i.test(text))
      return "Unsupported";
    return "DeletePatient";
  }
  if (/\b(enable|disable|deactivate|reactivate)\b/i.test(text)) return "Access";
  if (form) return "";
  if (
    context.topic === "Availability" &&
    /^(?:(?:and|what about|for) )?(?:dr\.?|doctor)\s+/i.test(text)
  )
    return "Availability";
  if (continuation.test(text) && context.topic) return context.topic;
  if (/\bnew patients\b/i.test(text)) return "Patients";
  if (
    /\b(register|onboard|new patient|add (?:a )?patient|create (?:a )?patient)\b/i.test(
      text,
    ) &&
    !/\b(how many|show|list|find)\b/i.test(text)
  )
    return "Patient";
  if (
    follow.test(text) &&
    /\b(done|complete|finish|close)\b/i.test(text) &&
    !/\b(show|list|find|how many)\b/i.test(text)
  )
    return "Complete";
  if (
    follow.test(text) &&
    /\b(add|create|assign|schedule|new|set|make|remind)\b/i.test(text)
  )
    return "Follow-up";
  if (/\b(reschedule|move|postpone)\b/i.test(text)) return "Reschedule";
  if (
    /\b(cancel|check[ -]?in|start visit|start consultation|finish|complete|mark|end visit)\b/i.test(
      text,
    ) &&
    !follow.test(text)
  )
    return "VisitStatus";
  if (
    /\b(edit|update|change|correct|modify)\b/i.test(text) &&
    /\b(phone|name|mobile|patient|dob|birth|number|contact)\b/i.test(text)
  )
    return "EditPatient";
  if (
    (/\b(?:available|avaible|avail(?:able|ible)?|avaliable|free|vacant|openings?|remaining|left)\b/i.test(
      text,
    ) ||
      (!navigate.test(text) && /\bopen\b/i.test(text))) &&
    (visit.test(text) || /\b(?:times?|slots?|doctors?|dr)\b/i.test(text))
  )
    return "Availability";
  if (
    /\b(book|schedule (?:an? |the )?(?:visit|appointment|with|for)|new appointment|add (?:an )?appointment)\b/i.test(
      text,
    ) ||
    (!/^(?:show|list|how many|what|which|find|check|view|open|any)\b/i.test(
      text,
    ) &&
      /^(?:please\s+)?appoint\b|\b(?:make|fix|create|set up|arrange|need|want|get)\s+(?:an?\s+|the\s+)?appointment\b|\bappointment\s+(?:for|with)\b/i.test(
        text,
      ))
  )
    return "Appointment";
  if (/\b(overview|dashboard|summary|briefing|summarize today)\b/i.test(text))
    return "Overview";
  if (/\b(audit|recent activity|activity log)\b/i.test(text)) return "Audit";
  if (/\b(settings|my account)\b/i.test(text)) return "Settings";
  if (
    /\b(history|dob|date of birth|phone|mobile|contact details|profile|patient details|birth date|patient record|personal details)\b/i.test(
      text,
    )
  )
    return "History";
  if (follow.test(text) || /overdue/i.test(text)) return "Tasks";
  if (
    /\b(slots?|availability|free times?|openings?)\b/i.test(text) ||
    (/\b(available|free)\b/i.test(text) && /\b(dr|doctor)\b/i.test(text))
  )
    return "Availability";
  if (/\b(queue|waiting|checked in|in consultation)\b/i.test(text))
    return "Queue";
  if (visit.test(text)) return "Appointments";
  if (/\b(staff|receptionists?|employees?)\b/i.test(text)) return "Staff";
  if (/\b(doctors?|departments?|specialties)\b/i.test(text)) return "Doctors";
  if (/\bpatients?\b/i.test(text) || /^(find|search for|look up)\b/i.test(text))
    return "Patients";
  return "";
}
const count = (n: number, noun: string) =>
  n + " " + noun + (n === 1 ? "" : "s");
const list = (rows: Row[], format: (r: Row) => string) =>
  rows.length
    ? "\n" +
      rows.slice(0, 5).map(format).join("\n") +
      (rows.length > 5
        ? "\n+" + (rows.length - 5) + " more in the workspace"
        : "")
    : "";
const normalized = (s: string) =>
  " " +
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim() +
  " ";
const mentioned = (text: string, name: string) =>
  !!name && normalized(text).includes(normalized(name));
const recordNumbers = (text: string) =>
  Array.from(
    text.matchAll(
      /(?:#|\b(?:patient|appointment|visit|task|follow[ -]?up|staff|account)\s+(?:id\s*)?#?)\s*(\d+)\b(?![-:])/gi,
    ),
    (m) => Number(m[1]),
  );

export function blocked(
  issue: keyof typeof toolIssues,
  details = "",
): Decision {
  return { issue, reply: toolIssues[issue] + details };
}

export function decide(
  text: string,
  db: Row,
  prior: Topic,
  local: string,
  model: Row = {},
  form = "",
): Decision {
  const intent = local || model.intent || "Unknown";
  const { patients, appointments, doctors, staff, tasks, user, today } = db;
  const doctor = user.role === "Doctor",
    admin = user.role === "Admin";
  const answer = (reply: string): Decision => ({ reply });
  const todayRows = appointments.filter(
    (a: Row) => a.day === today && a.status !== "Cancelled",
  );
  const waiting = todayRows.filter((a: Row) => a.status === "Waiting").length;
  const overview =
    "You have " +
    count(todayRows.length, "appointment") +
    " today. " +
    (waiting
      ? count(waiting, "patient") +
        (waiting === 1 ? " is" : " are") +
        " waiting."
      : "No one is waiting.");
  if (intent === "Greeting")
    return {
      reply:
        "Hi " +
        user.name.split(" ")[0] +
        "! I’m Cleo, your SysEngine assistant. How can I help today?",
      suggestions: doctor
        ? ["Show my appointments", "Show the waiting queue"]
        : [
            "Show today's appointments",
            "Check available slots",
            "Add a new patient",
          ],
    };
  if (intent === "PatientGuide")
    return doctor
      ? answer(
          "Your account is read-only. A front desk team member can register patients.",
        )
      : {
          reply:
            "I need a full name, phone number and date of birth. You can send them together or one at a time. I’ll prepare an editable form and wait for you to review it.",
          suggestions: ["Add a new patient"],
        };
  if (intent === "Help")
    return answer(
      doctor
        ? "I’m Cleo. I can check your schedule, queue and patient histories, or find doctors. Your account is read-only."
        : "I’m Cleo. I can find patients, show availability, register or edit patients, book and move visits, check people in, and manage follow-ups." +
            (admin
              ? " I can also review staff access and remove unlinked patients."
              : "") +
            " Review each change, then press the action button or type “confirm” in chat. Deletions require typing DELETE in the dialog.",
    );
  if (intent === "Secret")
    return answer(
      "Keep passwords and keys out of chat. You can change your password under Settings.",
    );
  if (intent === "Hold")
    return answer(
      "I’ve left the workspace unchanged. What would you like to check?",
    );
  if (intent === "Thanks")
    return answer("You’re welcome! I’m here if you need anything else.");
  if (intent === "Approval")
    return answer(
      "I can’t approve a change in chat. Use the review box for the specific action.",
    );
  if (intent === "Bulk")
    return answer(
      "I can only review one record at a time. Specify its type and number.",
    );
  if (intent === "Unsupported")
    return answer(
      "I can’t delete accounts or audit history. Administrators can disable a specific staff account.",
    );
  if (intent === "Chat" && model.reply) return answer(model.reply);
  if (form && model.intent && model.intent !== form)
    return blocked("draftOpen");
  if (form && local)
    return answer(
      "Finish or cancel your open draft first. I’ve kept your entries.",
    );
  if (
    doctor &&
    (writes.includes(intent) || ["Tasks", "Staff"].includes(intent))
  )
    return blocked("readOnly");
  if (!admin && ["Audit", "Access", "DeletePatient"].includes(intent))
    return blocked("adminOnly");
  if (intent === "CreateStaff") {
    if (!admin) return blocked("adminOnly");
    return {
      reply: "",
      account: {
        name: model.staffName,
        role: model.role,
        department: model.department,
      },
      view: { page: 5 },
      tool: "Opened staff form",
    };
  }
  if (intent === "Overview")
    return {
      stats: { booked: todayRows.length, waiting },
      reply: overview,
      view: { page: 0 },
      tool: "Checked dashboard",
      context: { topic: "Overview" },
    };
  if (intent === "Audit" || (admin && intent === "Settings"))
    return {
      reply: "Please review access to recent activity.",
      review: { type: "ViewAudit", data: {} },
    };
  if (intent === "Settings")
    return {
      reply: "Your account settings are open.",
      view: { page: 6 },
      tool: "Opened settings",
    };

  const numbers = recordNumbers(text);
  if (numbers.length > 1 && writes.includes(intent))
    return blocked("oneRecordRequired");
  const [id] = numbers;
  const reference =
    /\b(her|his|him|their|them|that patient|this patient|this visit|it)\b/i.test(
      text,
    ) || continuation.test(text);
  const names = patients.filter((p: Row) => mentioned(text, p.name));
  const patientId =
    Number(text.match(/\bpatient\s*(?:id\s*)?#?\s*(\d+)\b(?![-:])/i)?.[1]) ||
    (["History", "EditPatient", "Patients", "DeletePatient"].includes(intent)
      ? id
      : undefined);
  const people = patientId
    ? patients.filter((p: Row) => p.id === patientId)
    : names.length
      ? names
      : reference && prior.patient && intent !== "DeletePatient"
        ? patients.filter((p: Row) => p.id === prior.patient)
        : [];
  const person = people.length === 1 ? people[0] : undefined;
  const ambiguity = (): Decision =>
    people.length > 1 && !patientId && !id
      ? {
          reply: "Several patients match. Which patient do you mean?",
          options: people.map((p: Row) => ({
            label: p.name + " · #" + p.id,
            command: text + " · patient #" + p.id,
            decision: { ...model, intent },
          })),
        }
      : blocked("patientRequired");
  if (people.length > 1 && !["Patients", "Patient"].includes(intent))
    return ambiguity();
  if (patientId && !person && intent !== "Patients") return ambiguity();
  const { day: date, slot } = parse(text, db, model, "Appointment").data as {
    day?: string;
    slot?: string;
  };
  const day =
    date ||
    (intent === "Availability" &&
    prior.topic === "Availability" &&
    /^(?:(?:and|what about|for) )?(?:dr\.?|doctor)\s+/i.test(text)
      ? prior.day
      : undefined) ||
    (intent === "Appointments" && !patientId && id
      ? appointments.find((a: Row) => a.id === id)?.day
      : undefined) ||
    today;
  if (
    date &&
    (!Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  )
    return blocked("invalidDate");
  const requestedDoc =
    model.doctorName?.replace(/^dr\.?\s+/i, "") ||
    text.match(
      /\b(?:dr\.?|doctor)\s+(?!(?:is|for|in|on|with|has|at|available|today|tomorrow)\b)([\p{L}'-]+)/iu,
    )?.[1];
  const fullDocs = doctors.filter((d: Row) => mentioned(text, d.name));
  const docs = fullDocs.length
    ? fullDocs
    : doctors.filter(
        (d: Row) => requestedDoc && mentioned(d.name, requestedDoc),
      );
  const docId =
    docs.length === 1
      ? docs[0].id
      : continuation.test(text)
        ? prior.doctor
        : undefined;
  const docName = (n: number) => doctors.find((d: Row) => d.id === n)?.name;
  const patientName = (n: number) =>
    patients.find((p: Row) => p.id === n)?.name;
  const visitLine = (a: Row) =>
    "#" +
    a.id +
    " · " +
    a.slot +
    " · " +
    patientName(a.patient) +
    " · Dr. " +
    docName(a.doctor) +
    " · " +
    a.status;

  if (form || ["Patient", "Appointment", "Follow-up"].includes(intent)) {
    const type = form || intent;
    const { data, next }: { data: Row; next: Row } = parse(
      text,
      db,
      { ...model, intent: type },
      form,
    );
    if (type !== "Patient") {
      if (person) data.patient = person.id;
      if (people.length > 1 || (patientId && !person)) return ambiguity();
      if (type === "Appointment" && docId) data.doctor = docId;
      if (type === "Follow-up") {
        const owner = staff.filter(
          (u: Row) =>
            u.active &&
            u.role !== "Doctor" &&
            (mentioned(text, u.name) || u.name === model.owner),
        );
        if (owner.length === 1) data.owner = owner[0].name;
      }
    }
    // Agentic booking: resolve the doctor, time and patient before opening
    // the form so the only remaining step for the user is the confirmation.
    if (type === "Appointment" && !form) {
      // Tolerant resolution: typos in names, loose dates and times.
      if (!data.day) data.day = parseDay(text, today);
      if (!data.slot) data.slot = parseTime(text);
      if (!data.doctor) {
        const asked = model.doctorName || requestedDoc;
        const found = matchName(
          asked,
          doctors.filter((d: Row) => d.active),
        );
        if (found.match) data.doctor = found.match.id;
        else if (found.candidates.length > 1)
          return {
            reply: "Which doctor should I book?",
            options: found.candidates.slice(0, 6).map((d: Row) => ({
              label: "Dr. " + d.name + " · " + d.department,
              command: "Book with Dr. " + d.name,
              decision: {
                ...model,
                intent: "Appointment",
                doctorName: d.name,
                day: data.day,
                slot: data.slot,
                name:
                  patients.find((p: Row) => p.id === data.patient)?.name ||
                  model.name,
              },
            })),
          };
      }
      if (!data.patient) {
        const asked = (model.name || text.match(patientFor)?.[1] || "").trim();
        const found = matchName(asked, patients);
        if (found.match) data.patient = found.match.id;
        else if (found.candidates.length > 1)
          return {
            reply: "Several patients match “" + asked + "”. Which one?",
            options: found.candidates.slice(0, 6).map((p: Row) => ({
              label: p.name + " · #" + p.id,
              command: "Book for " + p.name + " · patient #" + p.id,
              decision: {
                ...model,
                intent: "Appointment",
                name: p.name,
                doctorName: docName(data.doctor as number) || model.doctorName,
                day: data.day,
                slot: data.slot,
              },
            })),
          };
      }
      const context = {
        topic: "Availability",
        day: data.day as string,
        doctor: data.doctor as number,
        patient: data.patient as number,
      };
      let live: Schedule | undefined;
      let slotOk = true;
      if (data.doctor && data.day && data.slot) {
        live = scheduleFor(
          db,
          data.day as string,
          data.doctor as number,
          data.patient as number,
        );
        live.tab = "open";
        slotOk = !!live.availability[0]?.times.includes(data.slot as string);
      }
      const outside = !!data.slot && !slots.includes(data.slot as string);
      const timeNote =
        !slotOk && live
          ? outside
            ? clock(data.slot as string) +
              " is outside visit hours (9 AM–5 PM IST)."
            : "Dr. " +
              docName(data.doctor as number) +
              " isn’t free at " +
              clock(data.slot as string) +
              " on " +
              data.day +
              "."
          : "";
      const wanted = !data.patient
        ? (model.name || text.match(patientFor)?.[1] || "").trim()
        : "";
      if (wanted && wanted.length > 1) {
        const name = titleCase(wanted);
        const doctorLabel = data.doctor
          ? " with Dr. " + docName(data.doctor as number)
          : "";
        return {
          ...blocked("patientNotRegistered"),
          reply:
            name +
            " isn’t registered yet. I can register " +
            name +
            " and then book the visit" +
            doctorLabel +
            (data.day ? " on " + data.day : "") +
            ". I’ll only need a phone number and date of birth." +
            (timeNote ? " " + timeNote + " You can pick a time after." : ""),
          options: [
            {
              label: "Register " + name + " and book",
              command: "Register " + name,
              decision: {
                intent: "Patient",
                name,
                bookAfter: true,
                doctorName: data.doctor
                  ? docName(data.doctor as number)
                  : undefined,
                day: data.day,
                slot: slotOk ? data.slot : undefined,
              },
            },
          ],
          context,
        };
      }
      if (data.doctor && data.day && !data.slot) {
        const open = scheduleFor(
          db,
          data.day as string,
          data.doctor as number,
          data.patient as number,
        );
        open.tab = "open";
        const times = open.availability[0]?.times || [];
        return {
          reply: times.length
            ? "What time? Dr. " +
              docName(data.doctor as number) +
              " has " +
              count(times.length, "open time") +
              " on " +
              data.day +
              ". Pick one and I’ll prepare the booking."
            : "Dr. " +
              docName(data.doctor as number) +
              " has no open times on " +
              data.day +
              ". Try another day.",
          schedule: open,
          context: {
            topic: "Availability",
            day: data.day as string,
            doctor: data.doctor as number,
            patient: data.patient as number,
          },
        };
      }
      if (live && !slotOk) {
        const open = live.availability[0]?.times.length;
        return {
          ...blocked(outside ? "outsideHours" : "slotTaken"),
          reply:
            timeNote +
            (open
              ? " Closest open times: " +
                nearestSlots(live.availability[0].times, data.slot as string)
                  .map(clock)
                  .join(", ") +
                ". Pick one below and I’ll prepare the booking for your confirmation."
              : " There are no open times that day. Try another day."),
          schedule: live,
          context,
        };
      }
    }
    return {
      reply:
        type === "Appointment" && !form
          ? "I’m filling in the booking. You’ll only need to confirm."
          : "I’m preparing the draft.",
      tool: "Preparing " + type.toLowerCase(),
      draft: { type, data, next },
    };
  }
  if (["DeletePatient", "History", "EditPatient"].includes(intent)) {
    if (!person) return ambiguity();
    if (names.length && !names.some((p: Row) => p.id === person.id))
      return ambiguity();
    const context = { patient: person.id, topic: "History" };
    if (intent === "EditPatient") {
      const { phone, dob } = parse(text, db, model, "Patient").data;
      const name = text
        .match(/(?:name to|rename .+? to)\s+([^,.]+)$/i)?.[1]
        ?.trim();
      return {
        reply: "Review the changes to " + person.name + ".",
        tool: "Opened patient editor",
        draft: { type: "Patient", row: person, data: { name, phone, dob } },
        context,
      };
    }
    return {
      reply: "Please review the selected patient.",
      review: {
        type: intent === "DeletePatient" ? intent : "ViewPatient",
        data: { id: person.id, version: person.version },
      },
      context,
    };
  }
  if (intent === "Patients") {
    const recent = /\b(new|registered|added)\b/i.test(text);
    const search = patientId
      ? "#" + patientId
      : person?.name ||
        names[0]?.name ||
        model.name ||
        model.query ||
        (!recent &&
          text
            .match(
              /(?:named|called|search for|look up|find(?: patients?(?: named)?)?|(?:show|open|list) (?:me )?patients?)\s+(.+?)[.?!]*$/i,
            )?.[1]
            ?.trim()
            .replace(
              /^(?:(?:all|my) )?patients?$|^(?:today|tomorrow|yesterday)$/i,
              "",
            )) ||
        "";
    const records = patients.filter(
      (p: Row) =>
        (!recent || p.created === day) &&
        (patientId
          ? patientId === p.id
          : (p.name + " " + p.phone)
              .toLowerCase()
              .includes(search.toLowerCase())),
    );
    const reply =
      "I found " +
      count(records.length, "patient") +
      (recent ? " registered on " + day : "") +
      "." +
      list(records, (p) => p.name + " · #" + p.id);
    return {
      reply,
      stats: { count: records.length },
      view: {
        page: 1,
        search,
        scope: recent && day === today ? "New today" : "Open",
      },
      tool: "Searched patients",
      context: {
        topic: "Patients",
        patient: records.length === 1 ? records[0].id : undefined,
      },
    };
  }
  if (intent === "Access") {
    if (/\bpatient\b/i.test(text)) return blocked("staffOnly");
    const accounts = staff.filter((u: Row) =>
      id ? u.id === id : mentioned(text, u.name),
    );
    if (accounts.length !== 1) return blocked("accountRequired");
    const account = accounts[0];
    if (model.intent === "Access" && typeof model.active !== "boolean")
      return blocked("accessRequired");
    const active = model.active ?? /\b(enable|reactivate)\b/i.test(text);
    if (account.active === active)
      return blocked(active ? "alreadyActive" : "alreadyDisabled");
    return {
      reply: "Review this account change.",
      review: {
        type: "Access",
        data: { id: account.id, version: account.version, active },
      },
    };
  }
  if (intent === "Staff" || intent === "Doctors") {
    const directory = intent === "Doctors" ? doctors : staff;
    const search =
      model.query ||
      directory.find((u: Row) => mentioned(text, u.name))?.name ||
      doctors.find((d: Row) => mentioned(text, d.department))?.department ||
      (intent === "Doctors"
        ? model.intent
          ? model.doctorName
          : requestedDoc
        : "") ||
      "";
    const records = directory.filter((u: Row) =>
      (u.name + " " + (u.department || u.role))
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
    return {
      reply:
        "I found " +
        count(
          records.length,
          intent === "Doctors" ? "doctor" : "staff member",
        ) +
        "." +
        list(
          records,
          (r) =>
            r.name +
            " · " +
            (r.department || r.role) +
            (r.active ? "" : " · Disabled"),
        ),
      view: { page: intent === "Doctors" ? 3 : 5, search },
      stats: { count: records.length },
      tool: "Checked " + intent.toLowerCase(),
      context: { topic: intent },
    };
  }
  if (intent === "Tasks") {
    const scope = /overdue/i.test(text)
      ? "Overdue"
      : /done|completed/i.test(text)
        ? "Done"
        : /my |mine/i.test(text)
          ? "Mine"
          : /all/i.test(text)
            ? "All"
            : date === today
              ? "Due today"
              : "Open";
    const records = tasks.filter(
      (t: Row) =>
        (!person || t.patient === person.id) &&
        (scope === "All" || (scope === "Done" ? t.done : !t.done)) &&
        (scope !== "Overdue" || t.day < today) &&
        (scope !== "Mine" || t.owner === user.name) &&
        (!date || t.day === date),
    );
    return {
      reply:
        "I found " +
        count(records.length, "follow-up") +
        "." +
        list(
          records,
          (t) =>
            "#" +
            t.id +
            " · " +
            patientName(t.patient) +
            " · " +
            t.day +
            " · " +
            t.owner,
        ),
      view: { page: 4, search: person?.name, scope },
      stats: { count: records.length },
      tool: "Checked follow-ups",
      context: { topic: "Tasks", patient: person?.id },
    };
  }
  if (intent === "Complete" || intent === "DeleteTask") {
    const taskId = patientId ? undefined : id;
    const matches = tasks.filter(
      (t: Row) =>
        (taskId || person) &&
        (!taskId || t.id === taskId) &&
        (!person || t.patient === person.id) &&
        (intent === "DeleteTask" || !t.done),
    );
    if (matches.length !== 1)
      return blocked(
        "taskRequired",
        list(
          matches,
          (t) => "#" + t.id + " · " + patientName(t.patient) + " · " + t.day,
        ),
      );
    const task = matches[0];
    if (intent === "Complete")
      return {
        reply: "Review this follow-up before completing it.",
        draft: { type: "Complete", row: { id: task.id }, data: {} },
      };
    return {
      reply: "Please review the follow-up.",
      review: { type: intent, data: { id: task.id, done: task.done } },
    };
  }

  if (["Queue", "Appointments", "Availability"].includes(intent)) {
    const availability = intent === "Availability";
    if (requestedDoc && !docId) {
      const choices = (docs.length ? docs : doctors).filter(
        (d: Row) => d.active && (!doctor || d.id === user.doctor_id),
      );
      return {
        reply: "Which doctor should I check?",
        options: choices.map((d: Row) => ({
          label: "Dr. " + d.name,
          decision: {
            intent: availability ? "Availability" : "Appointments",
            doctorName: d.name,
            day,
          },
          command:
            (availability
              ? "Show available slots for "
              : "Show appointments for ") +
            "Dr. " +
            d.name +
            " on " +
            day,
        })),
      };
    }
    if (doctor && docId && docId !== user.doctor_id)
      return blocked("ownScheduleOnly");
    const status =
      statuses.find((s: string) => mentioned(text, s)) ||
      (/checked in/i.test(text) ? "Waiting" : model.status);
    const queue = intent === "Queue" && day === today;
    const schedule = scheduleFor(
      db,
      day,
      docId,
      person?.id,
      status,
      patientId ? undefined : id,
    );
    if (queue && !status)
      schedule.visits = schedule.visits.filter((a) => !!queueActions[a.status]);
    const records = schedule.visits;
    const who = docId ? " for Dr. " + docName(docId) : "";
    const subject = person ? " for " + person.name : "";
    const when = " on " + day + ".";
    const dayResults =
      count(records.length, "visit") +
      (status ? " marked “" + status + "”" : queue ? " in the queue" : "") +
      who +
      subject +
      when;
    if (availability) schedule.tab = "open";
    return {
      reply: availability
        ? (docId ? "Dr. " + docName(docId) + " has " : "I found ") +
          count(schedule.openCount, "open slot") +
          subject +
          when
        : "I found " + dayResults,
      schedule,
      view: {
        page: queue ? 7 : 2,
        day,
        queue: status || "All",
        search: person?.name || docName(docId) || (!queue ? status : ""),
      },
      tool: availability
        ? "Checked availability"
        : queue
          ? "Checked the visit queue"
          : "Checked appointments",
      context: {
        topic: intent,
        day,
        doctor: docId,
        patient: person?.id,
        visit: records.length === 1 ? records[0].id : undefined,
      },
    };
  }
  if (intent === "VisitStatus" || intent === "Reschedule") {
    const moving = intent === "Reschedule";
    const status = moving
      ? "Scheduled"
      : visitChanges.find(([pattern]) => pattern.test(text))?.[1] ||
        model.status;
    if (!status) return blocked("statusRequired");
    const number = id && !patientId ? id : reference ? prior.visit : undefined;
    if (!number && !person) return blocked("visitRequired");
    const records = appointments.filter(
      (a: Row) =>
        (!number || a.id === number) &&
        (!person || a.patient === person.id) &&
        (moving
          ? a.status === "Scheduled"
          : transitions[a.status]?.includes(status) &&
            (!date || a.day === date) &&
            (["Cancelled", "No show"].includes(status) || a.day === today)),
    );
    if (!records.length) return blocked("noEligibleVisit");
    if (records.length > 1)
      return {
        reply: "Several visits match. Which one do you mean?",
        options: records.map((a: Row) => ({
          label: a.day + " · " + visitLine(a),
          command: text + " · appointment #" + a.id,
          decision: { ...model, intent, status },
        })),
      };
    const row = records[0];
    const data: Row = { status };
    if (moving) {
      if (requestedDoc && !docId) return blocked("doctorRequired");
      Object.assign(data, { day: date, slot, doctor: docId });
    }
    return {
      reply: "Review appointment #" + row.id + ".",
      tool: "Opened appointment #" + row.id,
      draft: { type: "Appointment", row, data },
    };
  }
  if (/^how are you/i.test(text))
    return answer(
      "I’m ready to help. " +
        overview +
        " Would you like me to check the queue?",
    );
  if (/^how (do|can|to)/i.test(text))
    return answer(
      "Tell me the action and the record number. I’ll open the matching form and wait for your review. For example, ask me to show the waiting queue or to reschedule a specific appointment.",
    );
  return answer(
    form
      ? "What should I fill in? You can enter details directly in the open form, too."
      : "I’m not sure what you’d like me to do. I can check a schedule, find a patient or explain my workspace tools. Which would help?",
  );
}

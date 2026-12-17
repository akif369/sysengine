import { parse } from "./agent";
import type { Row } from "./client";
import { queueActions, reserved, statuses, transitions } from "./workflow.mjs";

export const slots = Array.from(
  { length: 16 },
  (_, i) =>
    String(9 + Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);
export type Topic = {
  topic?: string;
  patient?: number;
  doctor?: number;
  day?: string;
  visit?: number;
};
export type Decision = {
  reply: string;
  tool?: string;
  suggestions?: string[];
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
export const secretPattern =
  /\b(password|passcode|api[ _-]?key|access token|secret key)\b/i;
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
const visit = /\b(appointments?|bookings?|visits?|schedule)\b/i;
const continuation =
  /^(?:and |how about |what about |for |on )?(?:today|tomorrow|yesterday|\d{4}-\d\d-\d\d)[?.! ]*$/i;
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

// High-impact commands are recognized directly. A model cannot invent a delete,
// a staff access change, a record number or a confirmation.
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
    /\b(book|schedule (?:an? |the )?(?:visit|appointment|with|for)|new appointment|add (?:an )?appointment)\b/i.test(
      text,
    )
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
        model.intent === "Chat" && model.reply
          ? model.reply + "\n\n" + overview
          : "Hi " +
            user.name.split(" ")[0] +
            "! I’m Cleo, your SysEngine assistant. " +
            overview +
            "\n\n" +
            (doctor
              ? "Would you like to see your schedule or find a patient?"
              : "Would you like to see the queue, book a visit or check follow-ups?"),
      tool: "Checked today’s schedule",
      suggestions: doctor
        ? ["Show my appointments", "Show the waiting queue"]
        : [
            "Show the waiting queue",
            "Book an appointment",
            "Show overdue follow-ups",
          ],
    };
  if (intent === "Help")
    return answer(
      doctor
        ? "I’m Cleo. I can check your schedule, queue and patient histories, or find doctors. Your account is read-only."
        : "I’m Cleo. I can find patients, show availability, register or edit patients, book and move visits, check people in, and manage follow-ups." +
            (admin
              ? " I can also review staff access and remove unlinked patients."
              : "") +
            " You review every change. Sensitive actions need a typed confirmation.",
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
  if (form && local)
    return answer(
      "Finish or cancel your open draft first. I’ve kept your entries.",
    );
  if (
    doctor &&
    (writes.includes(intent) || ["Tasks", "Staff"].includes(intent))
  )
    return answer(
      "Your doctor account is read-only. I can check your patients, visits and queue.",
    );
  if (!admin && ["Audit", "Access", "DeletePatient"].includes(intent))
    return answer("Only an administrator can do that. Nothing has changed.");
  if (intent === "Overview")
    return {
      reply: overview,
      view: { page: 0 },
      tool: "Opened dashboard",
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
    return answer(
      "Specify a single record number so I can prepare the right change.",
    );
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
  const ambiguity = () =>
    answer(
      people.length > 1
        ? "Several patients match. Specify one patient number." +
            list(people, (p) => p.name + " · #" + p.id)
        : "Which patient do you mean? Use a full name or patient # followed by the number.",
    );
  if (people.length > 1 && !["Patients", "Patient"].includes(intent))
    return ambiguity();
  if (patientId && !person && intent !== "Patients") return ambiguity();
  const { day: date, slot } = parse(text, db, model, "Appointment").data as {
    day?: string;
    slot?: string;
  };
  const day =
    date ||
    (intent === "Appointments" && !patientId && id
      ? appointments.find((a: Row) => a.id === id)?.day
      : undefined) ||
    today;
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
    if (form && model.intent && ![form, "Unknown"].includes(model.intent))
      return answer(
        "I’ve kept the current draft. Finish or cancel it before switching tasks.",
      );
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
    return {
      reply: "I’m preparing the draft.",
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
    if (/\bpatient\b/i.test(text))
      return answer("Access changes apply to staff accounts only.");
    const accounts = staff.filter((u: Row) =>
      id ? u.id === id : mentioned(text, u.name),
    );
    if (accounts.length !== 1)
      return answer(
        "Specify a single staff name or staff # followed by the account number.",
      );
    const account = accounts[0];
    const active = /\b(enable|reactivate)\b/i.test(text);
    if (account.active === active)
      return answer(
        "This account is already " + (active ? "active." : "disabled."),
      );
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
      directory.find((u: Row) => mentioned(text, u.name))?.name ||
      doctors.find((d: Row) => mentioned(text, d.department))?.department ||
      model.query ||
      (intent === "Doctors" ? requestedDoc : "") ||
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
      return answer(
        "Specify one follow-up number, for example task #12." +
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

  if (intent === "Availability") {
    if (doctor && docId !== user.doctor_id)
      return answer(
        "I can only check your own availability. Use your name to see open times.",
      );
    const d = doctors.find((d: Row) => d.active && d.id === docId);
    if (!d)
      return answer(
        "Which doctor should I check? Include the doctor’s full name and the date.",
      );
    const open = slots.filter(
      (s) =>
        (day > today || (day === today && s >= db.time)) &&
        !appointments.some(
          (a: Row) =>
            a.day === day &&
            a.slot === s &&
            reserved(a.status) &&
            (a.doctor === docId || a.patient === person?.id),
        ),
    );
    return {
      reply:
        "Dr. " +
        d.name +
        " has " +
        count(open.length, "open slot") +
        " on " +
        day +
        "." +
        (open.length ? "\n" + open.join(", ") + " IST" : ""),
      tool: "Checked availability",
      view: { page: 2, day, search: d.name },
      context: {
        topic: "Availability",
        doctor: docId,
        day,
        patient: person?.id,
      },
    };
  }
  if (intent === "Queue" || intent === "Appointments") {
    if (requestedDoc && !docId)
      return answer("I couldn’t match one doctor. Please use the full name.");
    const status =
      statuses.find((s: string) => mentioned(text, s)) ||
      (/checked in/i.test(text) ? "Waiting" : model.status);
    const queue = intent === "Queue" && day === today;
    const records = appointments.filter(
      (a: Row) =>
        a.day === day &&
        (!id || patientId || a.id === id) &&
        (!docId || a.doctor === docId) &&
        (!person || a.patient === person.id) &&
        (status
          ? a.status === status
          : queue
            ? !!queueActions[a.status]
            : a.status !== "Cancelled"),
    );
    return {
      reply:
        "I found " +
        count(records.length, "visit") +
        (status ? " marked “" + status + "”" : queue ? " in the queue" : "") +
        " on " +
        day +
        "." +
        list(records, visitLine),
      view: {
        page: queue ? 7 : 2,
        day,
        queue: status || "All",
        search: person?.name || docName(docId) || (!queue ? status : ""),
      },
      tool: queue ? "Checked the visit queue" : "Checked appointments",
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
    if (!status) return answer("Which status should I set for this visit?");
    const number = id && !patientId ? id : reference ? prior.visit : undefined;
    if (!number && !person)
      return answer(
        "Which visit should I change? Include an appointment number like #12 or a patient’s full name.",
      );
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
    if (records.length !== 1)
      return answer(
        records.length
          ? "Several visits match. Specify the appointment number." +
              list(records, (a) => a.day + " · " + visitLine(a))
          : "I couldn’t find an eligible appointment. Check its number, date and current status.",
      );
    const row = records[0];
    const data: Row = { status };
    if (moving) {
      if (requestedDoc && !docId)
        return answer("Please specify one doctor by full name.");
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

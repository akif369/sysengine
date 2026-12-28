import {
  decide,
  blocked,
  localIntent,
  navigate,
  type Decision,
  type Topic,
} from "./assistant";
import {
  collectPatient,
  registrationAnswer,
  type Registration,
} from "./registration";
import { controlsFor, guideTargets } from "../../shared/workflow.mjs";
import { scheduleFor } from "../lib/schedule";
import type { Row } from "../lib/client";

export type Choice =
  | { kind: "select"; decision: Row }
  | { kind: "manual" | "cancel" }
  | { kind: "view"; view: NonNullable<Decision["view"]> }
  | { kind: "check"; doctor?: number; patient?: number; tab: "open" | "booked" }
  | {
      kind: "book";
      day: string;
      doctor: number;
      slot: string;
      patient?: number;
    };
export type Interaction = Decision & {
  mode: "reply" | "action" | "action-reply" | "collect";
  destination?: Decision["view"];
  registration?: Registration;
  steps?: { target: keyof typeof guideTargets; tip: string }[];
};

export function classify(
  text: string,
  prior: Topic,
  form: string,
  collecting: boolean,
) {
  const intent = localIntent(text, prior, form);
  if (!collecting || form) return intent;
  if (
    /^(?:cancel|discard|stop|never mind|nevermind)(?: registration)?[.! ]*$/i.test(
      text,
    )
  )
    return "CancelRegistration";
  if (
    /^(?:open (?:the )?form|manually|fill (?:it )?manually)[.! ]*$/i.test(text)
  )
    return "ManualRegistration";
  if (
    [
      "Secret",
      "Greeting",
      "Thanks",
      "Help",
      "PatientGuide",
      "Hold",
      "Approval",
      "Bulk",
      "Access",
      "Unsupported",
    ].includes(intent)
  )
    return intent;
  return registrationAnswer(text) ? "Patient" : intent;
}

export function resolveInteraction(
  text: string,
  db: Row,
  prior: Topic,
  local: string,
  model: Row,
  form: string,
  intake?: Registration,
  choice?: Choice,
): Interaction {
  const intent = local || model.intent;
  const reply = (message: string): Interaction => ({
    mode: "reply",
    reply: message,
  });
  if (!intake && ["ManualRegistration", "CancelRegistration"].includes(intent))
    return { mode: "reply", ...blocked("noRegistration") };
  if (choice?.kind === "cancel" || intent === "CancelRegistration")
    return reply("Registration cancelled. Nothing was saved.");
  if (intent === "Guide" || intent === "Search") {
    if (form) return { mode: "reply", ...blocked("draftOpen") };
    if (intent === "Guide")
      return { mode: "action", reply: "", steps: model.steps };
    if (
      !controlsFor(db.user.role).includes(model.target) ||
      !model.target.endsWith("Search")
    )
      return { mode: "reply", ...blocked("readOnly") };
    return {
      mode: "action",
      reply: "",
      view: { page: guideTargets[model.target][0], search: model.query },
    };
  }
  if (choice?.kind === "view")
    return { mode: "action", view: choice.view, reply: "" };
  if (
    model.intent &&
    ["DeleteTask", "DeletePatient", "Access", "VisitStatus"].includes(intent) &&
    /\b(?:all|every|everything|bulk|multiple)\b/i.test(text)
  )
    return { mode: "reply", ...blocked("oneRecordRequired") };
  if (choice?.kind === "book") {
    if (db.user.role === "Doctor") return reply("Your account is read-only.");
    const { day, doctor, slot, patient } = choice;
    const live = scheduleFor(db, day, doctor, patient);
    live.tab = "open";
    if (
      (patient && !db.patients.some((p: Row) => p.id === patient)) ||
      !live.availability[0]?.times.includes(slot)
    )
      return {
        mode: "reply",
        reply: "That selection is no longer available. Check the latest times.",
        schedule: live,
      };
    return {
      mode: "action-reply",
      reply: "I’ll prepare the booking for " + day + " at " + slot + " IST.",
      draft: { type: "Appointment", data: { day, doctor, slot, patient } },
    };
  }

  if (!form && db.user.role !== "Doctor") {
    if (
      intake &&
      (choice?.kind === "manual" || intent === "ManualRegistration")
    ) {
      return {
        mode: "action-reply",
        reply: "Complete the remaining fields in the form.",
        draft: { type: "Patient", ...intake },
      };
    }
    if (intent === "Patient") {
      if (
        intake &&
        Object.keys(intake.data).length &&
        /\b(?:register|onboard|(?:add|create) (?:a )?(?:new )?patient)\b/i.test(
          text,
        )
      )
        return { mode: "reply", ...blocked("registrationOpen") };
      const { registration, missing, prompt } = collectPatient(
        text,
        db,
        model,
        intake,
      );
      if (missing.length)
        return { mode: "collect", registration, reply: prompt };
      return {
        mode: "action-reply",
        reply: "I’ll fill the patient form for review.",
        draft: { type: "Patient", ...registration },
      };
    }
  }
  if (choice?.kind === "check")
    prior = { doctor: choice.doctor, patient: choice.patient };
  const plan = decide(text, db, prior, local, model, form);
  if (plan.draft || plan.review || plan.account)
    return { ...plan, mode: "action-reply" };
  if (!plan.view) return { ...plan, mode: "reply" };
  const open =
    (model.intent
      ? ["open", "both"].includes(model.delivery)
      : navigate.test(text)) &&
    !/\b(in (?:the )?chat|chat only|just tell me)\b/i.test(text);
  if (open) {
    const both = model.intent
      ? model.delivery === "both"
      : /\b(?:and|then)\s+(?:tell|show|summari[sz]e|list|give|count|check)|\bhow many\b/i.test(
          text,
        );
    return both
      ? { ...plan, mode: "action-reply" }
      : { mode: "action", reply: "", view: plan.view, context: plan.context };
  }
  // Reading a tool result stays in chat. Only a deliberate navigation request
  // or its button changes the current workspace page.
  const { view, ...result } = plan;
  return { ...result, mode: "reply", destination: view };
}

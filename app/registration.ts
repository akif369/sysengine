import { parse } from "./agent";
import type { Row } from "./client";

const labels = {
  name: "full name",
  phone: "phone number",
  dob: "date of birth",
};
type Field = keyof typeof labels;
export type Registration = {
  data: Partial<Record<Field, string>>;
  next?: Row;
};

export const startPatient =
  /^(?:(?:please|i (?:want|need) to|can you|could you)\s+)*(?:(?:register|create|add|onboard)\s+)?(?:a\s+)?(?:new\s+)?patient(?:\s+please)?[.!? ]*$/i;
const birthPattern =
  /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[a-z]{3,9}\s+\d{4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4})\b/i;

function birthDate(raw: string, today: string) {
  const parts = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const month = raw.match(/[a-z]+/i)?.[0];
  const [year, m, d] = parts
    ? [+parts[3], +parts[2], +parts[1]]
    : month
      ? [
          +raw.slice(-4),
          months.indexOf(month.slice(0, 3).toLowerCase()) + 1,
          Number(raw.match(/\b\d{1,2}\b/)?.[0]),
        ]
      : raw.split("-").map(Number);
  const date = new Date(Date.UTC(year, m - 1, d));
  if (
    !Number.isFinite(+date) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  )
    return;
  const iso = date.toISOString().slice(0, 10);
  if (iso <= today) return iso;
}

// During intake a bare name, number or date is an answer, not a new lookup.
export function registrationAnswer(text: string) {
  return (
    !/^(?:show|open|find|list|search|check|who|when|where|what|how|which|book|delete|cancel|remove|disable|edit|reschedule|change appointment|go to|tell me|help|thanks?)\b/i.test(
      text,
    ) &&
    !text.includes("?") &&
    !/\b(appointments?|queue|availability|follow[ -]?ups?)\b/i.test(text)
  );
}

export function collectPatient(
  text: string,
  db: Row,
  model: Row,
  previous?: Registration,
) {
  const { next } = parse(text, db, model, "Patient");
  const data = { ...previous?.data };
  const issues: string[] = [];
  if (!startPatient.test(text)) {
    const raw = text.match(birthPattern)?.[0];
    // A linked booking's date is not a patient's birth date.
    const date =
      raw &&
      (!next || /(?:dob|born|birth)\b/i.test(text.slice(0, text.indexOf(raw))))
        ? raw
        : /\b(dob|born|birth)\b/i.test(text) ||
            (previous && /\b\d{4}\b/.test(text) && !next)
          ? model.dob
          : undefined;
    if (date) {
      const dob = birthDate(date, db.today);
      if (dob) data.dob = dob;
      else {
        delete data.dob;
        issues.push("Please use a valid birth date on or before today.");
      }
    }
    const withoutDate = (raw ? text.replace(raw, " ") : text)
      .replace(/\b\d{4}-\d\d-\d\d\b/g, " ")
      .trim();
    const phone =
      (model.phone && withoutDate.replace(/\D/g, "").includes(model.phone)
        ? model.phone
        : undefined) ||
      withoutDate.match(/(?:\+?\d[\d ()-]{5,}\d)/)?.[0]?.replace(/\D/g, "");
    if (phone) {
      if (/^\d{7,15}$/.test(phone)) data.phone = phone;
      else {
        delete data.phone;
        issues.push("The phone number needs 7–15 digits.");
      }
    }
    const name = withoutDate
      .replace(/^.*?\b(?:register|onboard|add|create)\s+/i, "")
      .replace(/^(?:a\s+)?(?:new\s+)?patient\b\s*/i, "")
      .replace(
        /^(?:(?:his|her|their|my|the|full|patient's)\s+)?(?:full\s+)?(?:named|name)\b\s*(?:(?:is|to)\s+|[:=-]\s*)?/i,
        "",
      )
      .split(
        /[,;\n\d+(:]|\b(?:phone|mobile|contact|number|dob|date of birth|born|with|and|book|for|as a|as an|age|please)\b/i,
      )[0]
      .trim()
      .replace(/[. -]+$/, "");
    const extracted =
      model.name && text.toLowerCase().includes(model.name.toLowerCase())
        ? model.name
        : model.intent
          ? undefined
          : name;
    if (
      extracted &&
      extracted.length <= 100 &&
      /^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u.test(extracted) &&
      !/^(?:a |new |a new )?patient$|^(?:please|unknown|none|skip|ok|yes|no|sure|hello|hi|the|my|his|her|their|is|name|call|mr|mrs|miss)$/i.test(
        extracted,
      ) &&
      (!data.name || /\b(name|named|register|patient)\b/i.test(text))
    )
      data.name = extracted;
  }
  const registration: Registration = { data, next: next || previous?.next };
  const missing = (Object.keys(labels) as Field[]).filter(
    (field) => !data[field],
  );
  const fields = new Intl.ListFormat("en", { type: "conjunction" }).format(
    missing.map((f) => labels[f]),
  );
  const prompt = missing.length
    ? [
        ...issues,
        missing.length === 3
          ? "What’s the patient’s full name, phone number and date of birth? You can send them together or one at a time."
          : "I still need the patient’s " + fields + ".",
        missing.includes("dob") ? "Use YYYY-MM-DD for the birth date." : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  return { registration, missing, prompt };
}

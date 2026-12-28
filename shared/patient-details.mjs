// Keep every digit, including country and trunk prefixes. Only remove phone
// formatting so an extension or pasted text cannot silently change a number.
export function phoneDigits(value) {
  if (typeof value !== "string") return "";
  const number = value
    .trim()
    .replace(/[ \u00a0\u202f]/g, "")
    .replace(/\((\+?\d+)\)/g, "$1");
  return /^\+?\d+(?:-\d+)*$/.test(number) ? number.replace(/\D/g, "") : "";
}

// For comparison only. A local number may itself begin with 91.
export function phoneKey(value) {
  const digits = phoneDigits(value);
  return digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits;
}

export const birthPattern =
  /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{1,2}\s+[a-z]{3,9}\s+\d{4}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4})\b/i;

export function birthDate(raw, today) {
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

// Scope validation to one person's words. The screen agent still decides
// every action. Only a confirmed registration advances the active identity.
export function registrationSource(text, saved = 0) {
  if (
    !/\b(?:register|add|create|onboard)\s+(?:(?:this|these|all|the|following|new|\d+)\s+)*patients?\b/i.test(
      text,
    ) ||
    /\b(?:not|never|don['’]t|avoid)\s+(?:register|add|create|onboard)\b/i.test(
      text,
    )
  )
    return;
  const labels = [...text.matchAll(/\b(?:full\s+)?name\s*:[ \t]*/gi)];
  if (labels.length < 2) return;
  const label = labels[saved];
  if (!label) return { complete: true };
  const source = text.slice(
    label.index + label[0].length,
    labels[saved + 1]?.index,
  );
  const name = source
    .split(
      /[\r\n,;]|\b(?:phone|mobile|contact|dob|date of birth|birthdate|add|register|create)\b/i,
    )[0]
    .trim();
  return { source, name };
}

// Only user turns in the current task can supply these fields. Never extract
// numbers from the workspace or the assistant's own questions.
export function patientDetails(texts, today) {
  const details = {};
  const dates = new RegExp(birthPattern.source, "gi");
  for (const text of texts) {
    // Mask dates first so a day-first date cannot also become an 8-digit phone.
    const withoutDates = text.replace(dates, " ");
    const numbers = Array.from(
      withoutDates.matchAll(/\+?\d(?:[ ()-]*\d){6,}/g),
      (m) => m[0].replace(/\D/g, ""),
    );
    if (
      numbers.length ||
      /\b(?:phone|mobile|contact)(?: number)?\s*(?:is\s*)?[:=-]?\s*\+?\d/i.test(
        withoutDates,
      )
    ) {
      delete details.phone;
      if (numbers.length === 1 && numbers[0].length <= 15)
        details.phone = numbers[0];
    }
    const candidates = Array.from(text.matchAll(dates));
    const labeled = candidates.filter((m) =>
      /\b(?:dob|born|birth|birthdate|birthday)\s*(?:(?:is|on)\s*)?[:=-]?\s*$/i.test(
        text.slice(0, m.index),
      ),
    );
    // A dated visit or a reschedule is not a birth date.
    const possible = labeled.length
      ? labeled
      : /\b(?:appointment|visit|book|reschedule|schedule|slot|at\s+\d)\b/i.test(
            text,
          )
        ? []
        : candidates;
    if (possible.length) {
      delete details.dob;
      const dob = possible.length === 1 && birthDate(possible[0][0], today);
      if (dob) details.dob = dob;
    }
  }
  return details;
}

const notNames = new Set(
  "a an the new patient patients person someone him her them this that it me us someone else".split(
    " ",
  ),
);
// A name stops at punctuation, digits or the next detail/clause. A clause can
// also come first, as in "create new patient and book an appointment".
const stop =
  /[\r\n,;!?()\d]|(?:^|\s)(?:and|with|phone|mobile|contact|dob|date|born|birth|birthday|book|for|on|at|tomorrow|today|then|please)\b/i;
function cleanName(raw) {
  const name = raw
    .split(stop)[0]
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\.+$/, "");
  const words = name.split(" ");
  if (
    !name ||
    words.length > 5 ||
    !/^[\p{L}][\p{L}'’.\- ]*$/u.test(name) ||
    words.every((w) => notNames.has(w.toLowerCase()))
  )
    return;
  return name;
}
/**
 * The patient's full name from the user's own words, latest turn first, so
 * "change name to X" corrects an earlier name. Never read from the screen.
 */
export function patientName(texts) {
  const patterns = [
    /\b(?:change|set|update|correct|fix|make)\s+(?:the\s+|his\s+|her\s+|their\s+)?(?:patient['’]?s?\s+)?(?:full\s+)?name\s+(?:to|as|=|:)\s*(.+)/i,
    /\b(?:full\s+)?name\s*(?:is|should be|=|:)\s*(.+)/i,
    /\b(?:named|called)\s+(.+)/i,
    /\b(?:register|(?:add|create|onboard)\s+(?:a\s+)?(?:new\s+)?patient)\s+(?:(?:a|the|new)\s+)*(?:patient\s+)?(?:named\s+|called\s+)?(.+)/i,
  ];
  for (const text of [...texts].reverse())
    for (const pattern of patterns) {
      const match = text.match(pattern);
      const name = match && cleanName(match[1]);
      if (name) return name;
    }
}

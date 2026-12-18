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

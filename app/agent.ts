export function shift(day: string, n: number) {
  return new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
}
export function parse(
  message: string,
  db: any,
  extra: Record<string, string> = {},
  current = "",
) {
  const { today, patients, doctors } = db;
  const text = message.trim(),
    lower = text.toLowerCase();
  const booking = /book|schedule|appointment|visit/i.test(text);
  const type =
    current ||
    (/follow.?up/i.test(text)
      ? "Follow-up"
      : booking && !/register|new patient|add (a )?patient/i.test(text)
        ? "Appointment"
        : "Patient");
  const phone = text
    .replace(/\b\d{4}-\d\d-\d\d\b/g, "")
    .match(/(?:\+?\d[ -]?){7,15}/)?.[0]
    ?.replace(/\D/g, "");
  const raw = text.match(
    /(?:born|dob|date of birth)\s*(?:is|on|:)?\s*(\d{4}-\d\d-\d\d|\d{1,2} [a-z]+ \d{4})/i,
  )?.[1];
  const dob =
    raw && Number.isFinite(Date.parse(raw + " UTC"))
      ? new Date(Date.parse(raw + " UTC")).toISOString().slice(0, 10)
      : raw?.match(/^\d{4}-\d\d-\d\d$/)?.[0];
  const name = text
    .match(
      /(?:named|register|patient|name is|name to|add)\s+(.+?)(?=,|\.|\s+(?:with|age|phone|mobile|dob|date|and|born|for|at|tomorrow|today|number)\b|\s+\d|$)/i,
    )?.[1]
    ?.replace(/^(?:(?:a |new |a new )?patient )?(?:named )?/i, "")
    .trim();
  const time =
    lower.match(/(?:at\s+|\b)(\d{1,2})(?::([03]0))?\s*(am|pm)\b/) ||
    lower.match(/\b(\d{1,2}):([03]0)\b/);
  const slot = time
    ? String(
        time[3] ? (+time[1] % 12) + (time[3] === "pm" ? 12 : 0) : +time[1],
      ).padStart(2, "0") +
      ":" +
      (time[2] || "00")
    : extra.slot;
  const day = /tomorrow/i.test(text)
    ? shift(today, 1)
    : /today/i.test(text)
      ? today
      : text.replace(raw || "", "").match(/\d{4}-\d\d-\d\d/)?.[0] || extra.day;
  const doc = (
    lower.match(/(?:dr\.?|doctor)\s+([a-z]+)/)?.[1] ||
    extra.doctorName ||
    ""
  ).toLowerCase();
  const docs = doctors.filter(
    (d: any) =>
      doc && d.name.toLowerCase().split(" ").includes(doc.split(" ")[0]),
  );
  const matches = patients.filter(
    (p: any) =>
      lower.includes(p.name.toLowerCase()) ||
      p.phone === phone ||
      p.name === extra.name,
  );
  const appointment = {
    patient: matches.length === 1 ? matches[0].id : undefined,
    day,
    slot,
    doctor: docs.length === 1 ? docs[0].id : undefined,
  };
  const data =
    type === "Patient"
      ? {
          name:
            extra.name ||
            name?.replace(/^(?:a |new )?patient$/i, "") ||
            (matches.length === 1 &&
            lower.includes(matches[0].name.toLowerCase())
              ? matches[0].name
              : undefined),
          phone: phone || extra.phone,
          dob: dob || extra.dob,
        }
      : type === "Appointment"
        ? appointment
        : {
            ...appointment,
            title:
              extra.title ||
              text.match(/follow.up (?:to )?(.+?) (?:for|with)/i)?.[1],
          };
  return {
    type,
    data,
    next: type === "Patient" && booking ? appointment : null,
  };
}
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

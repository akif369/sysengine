import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Printer, X } from "lucide-react";
import type { Row } from "./client";
import "./opd-slip.css";

export const slipLanguages = {
  en: "English",
  hi: "English + हिन्दी",
  ml: "English + മലയാളം",
  ta: "English + தமிழ்",
};
export type SlipLanguage = keyof typeof slipLanguages;

const labels = {
  token: {
    en: "OPD token",
    hi: "ओपीडी टोकन",
    ml: "ഒപി ടോക്കൺ",
    ta: "ஓபி டோக்கன்",
  },
  appointment: {
    en: "Appointment",
    hi: "अपॉइंटमेंट",
    ml: "അപ്പോയിന്റ്മെന്റ്",
    ta: "முன்பதிவு",
  },
  date: { en: "Date", hi: "तारीख", ml: "തീയതി", ta: "தேதி" },
  time: { en: "Time", hi: "समय", ml: "സമയം", ta: "நேரம்" },
  patient: { en: "Patient", hi: "मरीज़", ml: "രോഗി", ta: "நோயாளி" },
  patientId: {
    en: "Patient ID",
    hi: "मरीज़ आईडी",
    ml: "രോഗിയുടെ ഐഡി",
    ta: "நோயாளி எண்",
  },
  doctor: { en: "Doctor", hi: "डॉक्टर", ml: "ഡോക്ടർ", ta: "மருத்துவர்" },
  department: { en: "Department", hi: "विभाग", ml: "വിഭാഗം", ta: "துறை" },
};

export function OpdSlip({
  db,
  visit,
  language,
  onClose,
}: {
  db: Row;
  visit: Row;
  language: SlipLanguage;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [locale, setLocale] = useState<SlipLanguage>(language ?? "en");
  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  const { hospital } = db;
  const doctor = db.doctors.find((d: Row) => d.id === visit.doctor);
  const patient = db.patients.find((p: Row) => p.id === visit.patient);
  const printable =
    patient && doctor && !["Cancelled", "No show"].includes(visit.status);
  const token = visit.opd_token;
  function field(key: keyof typeof labels, value: string) {
    const text = labels[key];
    return (
      <div>
        <dt>
          {text.en}
          {locale !== "en" && <span lang={locale}> / {text[locale]}</span>}
        </dt>
        <dd>{value}</dd>
      </div>
    );
  }

  // Keep the paper outside all scroll containers and the assistant's workspace.
  return createPortal(
    <dialog
      className="opd-preview"
      ref={dialog}
      data-human=""
      data-private=""
      aria-labelledby="opd-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="opd-tools row">
        <h2 id="opd-title">{token ? "OPD token slip" : "Appointment slip"}</h2>
        <button type="button" aria-label="Close preview" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="opd-content">
        {printable ? (
          <div className="opd-paper">
            <div className="opd-hospital">
              <strong>{hospital?.name || "City Hospital"}</strong>
              {hospital?.address && <div>{hospital.address}</div>}
              {hospital?.phone && <div>{hospital.phone}</div>}
            </div>
            <dl className="opd-ticket">
              {token && field("token", String(token).padStart(3, "0"))}
              {field("appointment", "#" + visit.id)}
            </dl>
            <dl className="opd-time">
              {field("date", visit.day.split("-").reverse().join("/"))}
              {field("time", visit.slot + " IST")}
            </dl>
            <dl className="opd-details">
              {field("patient", patient.name)}
              {field("patientId", "#" + patient.id)}
              {field("doctor", "Dr. " + doctor.name)}
              {field("department", doctor.department)}
            </dl>
          </div>
        ) : (
          <p role="alert">This visit is no longer available for printing.</p>
        )}
      </div>
      <div className="opd-tools row">
        <label>
          Slip language
          <select
            value={locale}
            onChange={(e) => setLocale(e.target.value as SlipLanguage)}
          >
            {Object.entries(slipLanguages).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary"
          type="button"
          disabled={!printable}
          onClick={() => window.print()}
        >
          <Printer />
          Print / Save PDF
        </button>
      </div>
    </dialog>,
    document.body,
  );
}

import type { Row } from "./client";
import { reserved } from "../../shared/workflow.mjs";

export const slots = Array.from(
  { length: 16 },
  (_, i) =>
    String(9 + Math.floor(i / 2)).padStart(2, "0") + (i % 2 ? ":30" : ":00"),
);

export type Schedule = {
  day: string;
  dayLabel: string;
  tab: "booked" | "open";
  doctorId?: number;
  patientId?: number;
  visits: {
    id: number;
    slot: string;
    patient: string;
    doctor: string;
    status: string;
  }[];
  availability: { id: number; name: string; times: string[] }[];
  openCount: number;
  canBook: boolean;
};

export function scheduleFor(
  db: Row,
  day: string,
  doctorId?: number,
  patientId?: number,
  status?: string,
  visitId?: number,
): Schedule {
  const { appointments, doctors, patients, user, today, time } = db;
  const restricted = user.role === "Doctor";
  const names = new Map<number, string>(
    patients.map((p: Row) => [p.id, p.name]),
  );
  const staff = new Map<number, string>(
    doctors.map((d: Row) => [d.id, d.name]),
  );
  const onDay = appointments.filter(
    (a: Row) => a.day === day && (!restricted || a.doctor === user.doctor_id),
  );
  const visits = onDay
    .filter(
      (a: Row) =>
        (!doctorId || a.doctor === doctorId) &&
        (!patientId || a.patient === patientId) &&
        (!visitId || a.id === visitId) &&
        (status ? a.status === status : a.status !== "Cancelled"),
    )
    .map((a: Row) => ({
      id: a.id,
      slot: a.slot,
      status: a.status,
      patient: names.get(a.patient),
      doctor: staff.get(a.doctor),
    }));
  const occupied = new Set<string>();
  const patientBusy = new Set<string>();
  for (const a of onDay) {
    if (!reserved(a.status)) continue;
    occupied.add(a.doctor + "/" + a.slot);
    if (a.patient === patientId) patientBusy.add(a.slot);
  }
  const upcoming = slots.filter(
    (slot) => day > today || (day === today && slot >= time),
  );
  const availability = doctors
    .filter(
      (d: Row) =>
        d.active &&
        (!restricted || d.id === user.doctor_id) &&
        (!doctorId || doctorId === d.id),
    )
    .map((d: Row) => ({
      id: d.id,
      name: d.name,
      times: upcoming.filter(
        (slot) => !occupied.has(d.id + "/" + slot) && !patientBusy.has(slot),
      ),
    }));
  const tomorrow = new Date(Date.parse(today) + 86400000)
    .toISOString()
    .slice(0, 10);
  const dayLabel =
    day === today
      ? "Today"
      : day === tomorrow
        ? "Tomorrow"
        : new Date(day + "T12:00").toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
          });
  return {
    day,
    dayLabel,
    tab: "booked",
    doctorId,
    patientId,
    visits,
    availability,
    openCount: availability.reduce(
      (total: number, d: Row) => total + d.times.length,
      0,
    ),
    canBook: !restricted,
  };
}

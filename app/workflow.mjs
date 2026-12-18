export const tomorrowWord = /\bto?m+[oa]+r+[oa]*w+\b|\btmrw?\b|\btomm?\b/i;
export const transitions = {
  Scheduled: ["Waiting", "Cancelled", "No show"],
  Waiting: ["In consultation", "Cancelled"],
  "In consultation": ["Completed"],
  Completed: [],
  Cancelled: [],
  "No show": [],
};
export const statuses = Object.keys(transitions);
export const queueActions = {
  Scheduled: "Check in",
  Waiting: "Start visit",
  "In consultation": "Complete",
};
export const reserved = (status) =>
  status !== "Cancelled" && status !== "No show";

// Only these validation outcomes can be summarized by the hosted assistant.
export const toolIssues = {
  draftOpen: "Finish or cancel the open draft before switching tasks.",
  readOnly:
    "Your doctor account is read-only. I can check your patients, visits and queue.",
  adminOnly: "Only an administrator can do that. Nothing has changed.",
  oneRecordRequired:
    "Specify a single record number so I can prepare the right change.",
  patientRequired:
    "Which patient do you mean? Use a full name or patient # followed by the number.",
  invalidDate:
    "That date isn’t valid. Please enter a date in YYYY-MM-DD format.",
  staffOnly: "Access changes apply to staff accounts only.",
  accountRequired:
    "Specify a single staff name or staff # followed by the account number.",
  accessRequired: "Specify whether to enable or disable this account.",
  alreadyActive: "This account is already active.",
  alreadyDisabled: "This account is already disabled.",
  taskRequired: "Specify one follow-up number, for example task #12.",
  ownScheduleOnly: "I can only check your own schedule.",
  statusRequired: "Which status should I set for this visit?",
  visitRequired:
    "Which visit should I change? Include an appointment number like #12 or a patient’s full name.",
  noEligibleVisit:
    "I couldn’t find an eligible appointment. Check its number, date and current status.",
  doctorRequired: "Please specify one doctor by full name.",
  registrationOpen:
    "There’s a registration in progress. Finish it or cancel it before starting another patient.",
  noRegistration: "There is no registration in progress.",
  outsideHours:
    "Visits run from 9 AM to 5 PM IST in half-hour slots. Pick an open time below and I’ll prepare the booking for your confirmation.",
  slotTaken:
    "That doctor isn’t free at that time. Pick an open time below and I’ll prepare the booking for your confirmation.",
  patientNotRegistered:
    "That patient isn’t registered yet. I can register them first (phone number and date of birth needed) and then book the visit.",
};

// The model can name a control, never provide a selector or a click script.
// Page numbers correspond to the workspace navigation in page.tsx.
export const guideTargets = {
  Dashboard: [0, ".stats", "Patient, doctor, appointment and waiting counts"],
  GlobalLookup: [0, ".workspace-header .search", "Workspace search"],
  Trends: [0, ".trends .range", "Visit trends date range"],
  Departments: [0, ".dept-widget .range", "Visits by department date range"],
  Calendar: [0, ".calendar .month-grid", "Calendar and daily schedule"],
  Roster: [0, ".rota .row", "Doctor availability"],
  Report: [0, ".report .row", "Today's report"],
  Notifications: [
    -1,
    'button[title="Notifications"]',
    "Waiting patients and due tasks",
  ],
  Settings: [
    -1,
    'button[title="Account settings"]',
    "Account settings and sign out",
  ],
  PatientFilters: [1, ".heading .filters", "Filter the patient directory"],
  VisitFilters: [
    2,
    ".heading .filters select",
    "Filter appointments by department",
  ],
  DoctorFilters: [3, ".heading .filters", "Filter the doctor directory"],
  AddDoctor: [3, ".heading .primary", "Create a doctor account", "admin"],
  Patients: [
    1,
    ".workspace-header h1",
    "Patient directory with private contact fields hidden",
  ],
  PatientSearch: [1, ".search", "Find patients by name, number or phone"],
  AddPatient: [
    1,
    ".heading .primary",
    "Start registration with name, phone and date of birth",
    "write",
  ],
  Appointments: [2, ".date", "Change the date of the visit schedule"],
  AppointmentSearch: [
    2,
    ".search",
    "Filter visits by patient, doctor or status",
  ],
  NewAppointment: [
    2,
    ".heading .primary",
    "Start a booking for a patient, doctor, date and time",
    "write",
  ],
  Queue: [7, ".tabs", "Filter today's visits by status"],
  QueueSearch: [
    7,
    ".search",
    "Find today's visits by patient, doctor or status",
  ],
  Doctors: [
    3,
    ".workspace-header h1",
    "See doctor names, departments and working hours",
  ],
  DoctorSearch: [3, ".search", "Search doctors by name or department"],
  Tasks: [
    4,
    ".tabs",
    "Filter follow-ups by due date, owner or completion",
    "write",
  ],
  TaskSearch: [
    4,
    ".search",
    "Find follow-ups by patient, task or owner",
    "write",
  ],
  AddTask: [
    4,
    ".heading .primary",
    "Assign a follow-up with a due date",
    "write",
  ],
  Staff: [
    5,
    ".workspace-header h1",
    "View staff roles and account status",
    "write",
  ],
  StaffSearch: [5, ".search", "Find staff by name or role", "write"],
  AddStaff: [
    5,
    ".staff-tools > button",
    "Open the staff account form",
    "admin",
  ],
  Assistant: [
    -1,
    'button[title="Toggle assistant"]',
    "Toggle the assistant panel from the workspace header",
  ],
  Refresh: [-1, 'button[title="Refresh records"]', "Reload workspace records"],
};

export function controlsFor(role) {
  return Object.keys(guideTargets).filter((key) => {
    const scope = guideTargets[key][3];
    return (
      !scope ||
      role === "Admin" ||
      (scope === "write" && role === "Receptionist")
    );
  });
}

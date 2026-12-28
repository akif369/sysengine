import { controlsFor, guideTargets } from "../../shared/workflow.mjs";

type Topic = {
  title: string;
  match: RegExp;
  tips: [keyof typeof guideTargets, string, string?][];
};

const topics: Topic[] = [
  {
    title: "Dashboard",
    match: /dashboard|overview|calendar|report|trends/i,
    tips: [
      [
        "Dashboard",
        "Start here each morning. Select a count to open its records. Waiting takes you straight to patients who have checked in.",
      ],
      [
        "GlobalLookup",
        "Search by patient, doctor or department here. Choose a result to open it. On a directory page this box filters just that list.",
      ],
      [
        "Trends",
        "Change the time range to compare visits, completed consultations and new patients. Use the legend to read the bars.",
      ],
      [
        "Departments",
        "Compare how many visits each department handled. This range is independent of Visit trends.",
      ],
      [
        "Calendar",
        "Use the arrows to change months. Pick a date to see its visits below, then select the date heading to open that day's schedule.",
      ],
      [
        "Roster",
        "Check who is available and their next opening. View all opens the full doctor directory.",
      ],
      [
        "Report",
        "Select a row in today’s report to see the records behind that count.",
      ],
    ],
  },
  {
    title: "Patients",
    match: /patient|register|registration|history/i,
    tips: [
      [
        "PatientSearch",
        "Search by name, phone or # followed by the record number. Check the birth date before choosing between similar names.",
      ],
      [
        "PatientFilters",
        "Narrow the list by department or visit history. Select a patient’s name to see their timeline of visits and follow-ups.",
      ],
      [
        "AddPatient",
        "Search first to avoid duplicates. For a new patient, enter their full name, phone and birth date. Review the details and confirm before booking.",
      ],
      [
        "Patients",
        "Use Book on the correct row to carry that patient into a new appointment. From their history you can also start a follow-up.",
        "Your account is read-only. You can inspect the history of patients on your caseload.",
      ],
    ],
  },
  {
    title: "Doctors",
    match: /doctor|clinician|department/i,
    tips: [
      [
        "DoctorSearch",
        "Search for a doctor by name or department. Check the specialty on the doctor’s card.",
      ],
      [
        "DoctorFilters",
        "Filter by department or active status. Use Book on a doctor’s card to begin with that doctor selected.",
        "Filter the directory by department or active status to find a colleague.",
      ],
      [
        "AddDoctor",
        "Add doctor opens a staff form with the Doctor role. Verify the department and account details before creating access. Enter credentials yourself.",
      ],
    ],
  },
  {
    title: "Appointments",
    match: /appoint|book|schedul|slot|reschedul/i,
    tips: [
      [
        "Appointments",
        "Use the arrows to move one day at a time or open the date picker. Times are in India Standard Time.",
      ],
      [
        "AppointmentSearch",
        "Find a visit by patient, doctor or status. Check the date if you don't see the visit you expected.",
      ],
      [
        "VisitFilters",
        "Combine department and status filters to narrow the schedule. Clear filters to return to the full day.",
      ],
      [
        "NewAppointment",
        "Choose the patient, doctor and date before selecting an open half-hour slot. Review the patient and time, then confirm to save.",
      ],
      [
        "Appointments",
        "To reschedule, open the existing visit and change its date or time. Use Cancelled if it won’t happen. Review each change before confirming.",
        "You can see your own schedule. Ask reception to create, reschedule or cancel a visit.",
      ],
    ],
  },
  {
    title: "Visit queue",
    match: /queue|check[ -]?in|consult|complete a visit/i,
    tips: [
      [
        "Queue",
        "Check in assigns today’s OPD token. Use the printer for a slip, then Start visit when the consultation begins.",
        "The queue tracks today’s visits from Scheduled through Waiting and In consultation to Completed.",
      ],
      [
        "QueueSearch",
        "Find a patient or token in the current tab. Use Token display to show the department queue without patient names.",
        "Find a patient or token in the current tab. Token display shows your consultations and waiting tokens.",
      ],
    ],
  },
  {
    title: "Follow-ups",
    match: /follow[ -]?up|task/i,
    tips: [
      [
        "Tasks",
        "Use these tabs to prioritize overdue work and find tasks assigned to you. Mark done after the follow-up is complete.",
      ],
      [
        "TaskSearch",
        "Search for the patient, task or owner. Check the assignee and due date before acting.",
      ],
      [
        "AddTask",
        "Choose a patient, describe the next action, assign an owner and set a due date. Review and confirm the task.",
      ],
    ],
  },
  {
    title: "Staff",
    match: /staff|access|permission/i,
    tips: [
      [
        "StaffSearch",
        "Find a staff member by name or role. Check their account status before assigning work.",
      ],
      [
        "AddStaff",
        "Choose a role based on the access needed. Create the account here and use the row controls to manage access. Keep passwords out of chat.",
      ],
    ],
  },
  {
    title: "Settings & Cleo",
    match: /setting|account|assistant|cleo|notification|password|screenshot/i,
    tips: [
      [
        "Notifications",
        "Open notifications to check the waiting queue and any follow-ups available to your role.",
      ],
      [
        "Refresh",
        "Reload records after a teammate makes changes. Finish any draft before switching tasks.",
      ],
      [
        "Settings",
          "Open Settings to choose a theme, slip language and wait alert, change your password or sign out. Administrators can also edit the hospital profile and check recent activity.",
      ],
      [
        "Assistant",
        "Open Cleo here. Ask for a walkthrough by topic or help with a task. When available, the camera captures the workspace and the image button attaches a file. Review before sending.",
      ],
    ],
  },
];

export function walkthrough(text: string, role: string) {
  if (
    !/^(?:(?:please|can you|could you)\s+)*(?:walk me through|walk[ -]?through|teach me|give me (?:a |the )?(?:guided )?tour|(?:start |show )?(?:a |the )?(?:guided |full |app )?tour\b|show me how to|guide me through)/i.test(
      text,
    )
  )
    return;
  const allowed = controlsFor(role);
  const matched = topics.filter((t) => t.match.test(text));
  return (matched.length ? matched : topics).flatMap(({ title, tips }) =>
    tips
      .filter(([target]) => allowed.includes(target))
      .map(([target, tip, readOnly]) => ({
        target,
        chapter: title,
        tip: role === "Doctor" && readOnly ? readOnly : tip,
      })),
  );
}

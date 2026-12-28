import { z } from "zod";
import { model, models } from "./extract.mjs";
import { q, reject, logEvent, demo, nameSchema } from "./common.mjs";
import { transitions, statuses } from "../shared/workflow.mjs";
import { phoneDigits, phoneKey } from "../shared/patient-details.mjs";
const id = z.coerce.number().int().positive().max(2147483647);
const day = z.iso.date();
const identity = { id: id.optional(), version: id.optional() };
const schemas = {
  Patient: z.object({
    ...identity,
    name: nameSchema,
    phone: z
      .string()
      .transform(phoneDigits)
      .pipe(z.string().regex(/^\d{7,15}$/)),
    dob: day,
  }),
  Appointment: z.object({
    ...identity,
    patient: id,
    doctor: id,
    day,
    slot: z.string().regex(/^(09|1[0-6]):(00|30)$/),
    status: z.enum(statuses),
  }),
  "Follow-up": z.object({
    patient: id,
    day,
    owner: nameSchema,
    title: z.string().trim().min(1).max(200),
  }),
  Complete: z.object({ id }),
  ViewPatient: z.object({ id, version: id }),
  ViewAudit: z.object({}),
  DeletePatient: z.object({ id, version: id }),
  DeleteTask: z.object({ id, done: z.boolean() }),
  Access: z.object({ id, version: id, active: z.boolean() }),
  Hospital: z.object({
    name: nameSchema,
    address: z.string().trim().max(200).default(""),
    phone: z
      .string()
      .trim()
      .max(20)
      .refine(
        (phone) =>
          !phone ||
          (/^\+?[0-9 -]+$/.test(phone) &&
            /^\d{7,15}$/.test(phone.replace(/\D/g, ""))),
      )
      .default(""),
    version: id,
  }),
};

// Derive the challenge from the operation, never the client or the model.
function approval(action, data) {
  const check = (title, detail, word) => ({ title, detail, word });
  switch (action) {
    case "Hospital":
      return check(
        "Update hospital profile",
        "These details will appear in the workspace and on printed OPD slips for all staff.",
      );
    case "ViewPatient":
      return check(
        "Open confidential record",
        "Contact details and history will be visible in the workspace. This access is logged.",
      );
    case "ViewAudit":
      return check(
        "Open recent activity",
        "Staff activity and record numbers will be visible in Settings. This access is logged.",
      );
    case "DeletePatient":
      return check(
        "Delete patient",
        "Removes this patient from the workspace. A retained copy stays in the database.",
        "DELETE",
      );
    case "DeleteTask":
      return check(
        "Delete follow-up",
        "Removes this task from follow-ups and patient history. A retained copy stays in the database.",
        "DELETE",
      );
    case "Access":
      return data.active
        ? check(
            "Enable account",
            "This staff member will regain access to the workspace.",
          )
        : check(
            "Disable account",
            "This signs the staff member out of all sessions. Existing bookings are kept.",
          );
    case "Patient":
      return check(
        data.id ? "Update patient" : "Register patient",
        "Check the name, phone number and date of birth before saving.",
      );
    case "Appointment":
      if (data.status === "Cancelled")
        return check(
          "Cancel appointment",
          "This releases the slot and keeps the cancellation in patient history.",
        );
      if (data.status === "No show")
        return check(
          "Mark as no show",
          "This releases the slot and closes the visit.",
        );
      if (data.id && data.status === "Scheduled")
        return check(
          "Reschedule appointment",
          "The existing slot will be released.",
        );
  }
}
function authorize(user, action) {
  if (user.role === "Doctor" && action !== "ViewPatient")
    reject("Doctor access is read only", 403);
  if (
    ["Access", "DeletePatient", "ViewAudit", "Hospital"].includes(action) &&
    user.role !== "Admin"
  )
    reject("Administrator access required", 403);
}
const stale = () =>
  reject(
    "This record changed. Close the form and reopen the latest version.",
    409,
  );
const clock = async (db) =>
  (
    await db`select current_date::text today,to_char(localtime,'HH24:MI') as time`
  )[0];
export async function workspace(user) {
  return q.begin("isolation level repeatable read read only", async (db) => {
    const restricted = user.role === "Doctor",
      doc = user.doctor_id;
    const { today, time } = await clock(db);
    return {
      user,
      demo,
      today,
      time,
      ai: !!model,
      model,
      models: model ? models : [],
      hospital: (
        await db`select name,address,phone,version from hospital where id=1`
      )[0],
      patients:
        await db`select id,name,phone,dob::text,created::text,version from patients p where deleted_at is null and (not ${restricted} or exists(select 1 from appointments a where a.patient=p.id and a.doctor=${doc} and a.status!='Cancelled')) order by id desc`,
      doctors:
        await db`select d.*,coalesce(s.active,true) as active from doctors d left join staff s on s.doctor_id=d.id order by d.id`,
      appointments:
        await db`select id,patient,doctor,day::text,left(slot::text,5) slot,status,version,checked_in,opd_token,
          case when status='Waiting' and checked_in is not null
            then greatest(0,floor(extract(epoch from now()-checked_in)/60)::int)
          end as wait_minutes
        from appointments where not ${restricted} or (doctor=${doc} and status!='Cancelled') order by appointments.day,appointments.slot`,
      tasks: restricted
        ? []
        : await db`select id,patient,owner,title,day::text,done from tasks where deleted_at is null order by done,tasks.day`,
      staff: restricted
        ? []
        : await db`select id,name,role,active,access_version as version from staff order by name`,
      audit:
        user.role === "Admin"
          ? await db`select actor,action,record,created,source from audit order by created desc limit 200`
          : [],
    };
  });
}
async function checkAppointment(db, d, now) {
  const [doctor] =
    await db`select coalesce(s.active,true) as active from doctors m left join staff s on s.doctor_id=m.id where m.id=${d.doctor}`;
  if (!doctor) reject("Choose an existing doctor");
  let current;
  if (d.id) {
    [current] =
      await db`select version,patient,doctor,day::text,left(slot::text,5) slot,status from appointments where id=${d.id} for update`;
    if (!current || current.version !== d.version) stale();
    if (current.patient !== d.patient)
      reject("The patient cannot change on an existing booking.");
    const moved =
      current.doctor !== d.doctor ||
      current.day !== d.day ||
      current.slot !== d.slot;
    if (moved && (current.status !== "Scheduled" || d.status !== "Scheduled"))
      reject(
        "Only scheduled visits can be rescheduled. Save the new slot separately.",
      );
    if (!moved && !transitions[current.status].includes(d.status))
      reject("Choose a valid next status.");
    if (!moved && d.status !== "Cancelled") {
      if (d.status === "No show") {
        if (d.day > now.today || (d.day === now.today && d.slot > now.time))
          reject("The appointment has not started yet.");
      } else if (d.day !== now.today)
        reject("Use the queue on the scheduled day.");
    }
  } else if (d.status !== "Scheduled")
    reject("New appointments start as scheduled.");
  if (d.status === "Scheduled") {
    if (!doctor.active) reject("This doctor is unavailable.");
    if (d.day < now.today || (d.day === now.today && d.slot < now.time))
      reject("Choose a future slot.");
  }
  return current;
}
async function validate(db, user, action, data, ack) {
  const now = await clock(db);
  if (action === "ViewAudit")
    return { subject: "Recent activity · Up to 200 events" };
  if (action === "Hospital") {
    const [profile] =
      await db`select id from hospital where id=1 and version=${data.version} for update`;
    if (!profile)
      reject(
        "The hospital profile changed. Refresh and review the latest details.",
        409,
      );
    return;
  }
  if (action === "Access") {
    if (user.id === data.id) reject("You cannot change your own access");
    const [account] =
      await db`select name,role from staff where id=${data.id} and active!=${data.active} and access_version=${data.version} for update`;
    if (!account) stale();
    return { subject: account.name + " · " + account.role + " #" + data.id };
  }
  if (action === "DeleteTask") {
    const [task] =
      await db`select t.title,p.name from tasks t join patients p on p.id=t.patient
      where t.id=${data.id} and t.done=${data.done} and t.deleted_at is null for update of t`;
    if (!task) stale();
    return { subject: task.name + " · Task #" + data.id + " · " + task.title };
  }
  if (action === "ViewPatient" || action === "DeletePatient") {
    const [patient] =
      await db`select name from patients p where id=${data.id} and version=${data.version} and deleted_at is null
      and (${user.role !== "Doctor"} or exists(select 1 from appointments where patient=p.id and doctor=${user.doctor_id} and status!='Cancelled')) for update`;
    if (!patient) stale();
    if (
      action === "DeletePatient" &&
      (
        await db`select 1 where exists(select 1 from appointments where patient=${data.id})
      or exists(select 1 from tasks where patient=${data.id} and deleted_at is null)`
      ).length
    )
      reject(
        "This patient has linked visits or follow-ups. Their history must be kept.",
        409,
      );
    return { subject: patient.name + " · Patient #" + data.id };
  }
  if (action === "Patient") {
    if (data.dob > now.today) reject("Date of birth must be today or earlier.");
    if (data.id) {
      const [p] =
        await db`select version from patients where id=${data.id} and deleted_at is null for update`;
      if (!p || p.version !== data.version) stale();
    }
    if (!ack) {
      // Serialize identical phone and identity checks through the subsequent insert.
      const phone = phoneKey(data.phone);
      const variants = phone.length === 10 ? [phone, "91" + phone] : [phone];
      for (const key of [
        "name:" + data.name.toLowerCase() + data.dob,
        "phone:" + phone,
      ])
        await db`select pg_advisory_xact_lock(hashtext(${key}))`;
      if (
        (
          await db`select id from patients where deleted_at is null and id!=${data.id || 0}
            and (phone in ${db(variants)} or (lower(name)=lower(${data.name}) and dob=${data.dob})) limit 1`
        ).length
      )
        reject("Possible duplicate. Review existing matches.", 409);
    }
  }
  if (
    data.patient &&
    !(
      await db`select id from patients where id=${data.patient} and deleted_at is null for share`
    ).length
  )
    reject("Choose an existing patient.");
  if (action === "Appointment") return checkAppointment(db, data, now);
  if (
    action === "Follow-up" &&
    !(
      await db`select id from staff where name=${data.owner} and active and role!='Doctor'`
    ).length
  )
    reject("Choose an active front-desk staff member.");
}
export async function prepare(user, token, body) {
  authorize(user, body.action);
  if (typeof body.action !== "string" || !Object.hasOwn(schemas, body.action))
    reject("Unknown action");
  const { action } = body;
  const parsed = schemas[action].safeParse(body.data);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0];
    if (action === "Patient" && field === "phone")
      reject("Enter a phone number with 7–15 digits. You can include +91.");
    if (action === "Hospital") {
      if (field === "name")
        reject("Enter a hospital name of 1–100 characters.");
      if (field === "address")
        reject("Keep the address within 200 characters.");
      if (field === "phone")
        reject(
          "Use 7–15 phone digits with optional leading +, spaces or hyphens, up to 20 characters.",
        );
    }
    throw parsed.error;
  }
  const data = parsed.data;
  const key = crypto.randomUUID(),
    ack = body.ack === true,
    source = body.assisted === true ? "Assisted" : "Staff";
  const subject = await q.begin(async (db) => {
    const current = await validate(db, user, action, data, ack);
    await db`delete from reviews where expiry<=now()`;
    await db`insert into reviews values(${key},${token},${action},${db.json({ data, ack, source })},now()+interval '5 minutes')`;
    return current?.subject;
  });
  return { key, data, subject, approval: approval(action, data) };
}
export async function confirm(user, token, body) {
  const key = z.uuid().parse(body.key);
  return q.begin(async (db) => {
    const [rev] =
      await db`select * from reviews where token=${key} and session=${token} and expiry>now() for update`;
    if (!rev) reject("Review expired. Review again.", 410);
    authorize(user, rev.action);
    const [prev] = await db`select record as id from audit where token=${key}`;
    if (prev) return prev;
    const {
      action,
      payload: { data, ack, source },
    } = rev;
    const challenge = approval(action, data);
    const phrase =
      typeof body.phrase === "string" ? body.phrase.trim().toUpperCase() : "";
    if (challenge?.word && phrase !== challenge.word)
      reject(
        "Type " + challenge.word + " in the confirmation box to continue.",
        400,
      );
    // Older clients still send the typed acknowledgement. A button click
    // can never satisfy a deletion challenge.
    if (
      challenge &&
      !challenge.word &&
      body.confirmed !== true &&
      phrase !== "CONFIRM"
    )
      reject("Confirm the review to continue.", 400);
    const current = await validate(db, user, action, data, ack);
    const { id, version, ...values } = data;
    let row,
      event = action;
    if (action === "ViewAudit") {
      row = { id: user.id };
      event = "Opened recent activity";
    } else if (action === "Hospital") {
      [row] =
        await db`update hospital set ${db(values)},version=version+1 where id=1 and version=${version} returning id`;
      event = "Updated hospital profile";
    } else if (action === "ViewPatient") {
      row = { id };
      event = "Opened patient history";
    } else if (action === "DeletePatient") {
      [row] =
        await db`update patients set deleted_at=now(),version=version+1 where id=${id} returning id`;
      event = "Deleted patient";
    } else if (action === "DeleteTask") {
      [row] =
        await db`update tasks set deleted_at=now() where id=${id} returning id`;
      event = "Deleted follow-up";
    } else if (action === "Access") {
      const [account] =
        await db`update staff set active=${data.active},access_version=access_version+1,failures=0,blocked_until=null where id=${id} returning name`;
      await db`delete from sessions where actor=${account.name}`;
      row = { id };
      event = data.active ? "Enabled account" : "Disabled account";
    } else if (action === "Complete") {
      [row] =
        await db`update tasks set done=true where id=${id} and not done and deleted_at is null returning id`;
      event = "Completed follow-up";
    } else {
      const table = db(
        {
          Patient: "patients",
          Appointment: "appointments",
          "Follow-up": "tasks",
        }[action],
      );
      if (id) {
        values.version = version + 1;
        [row] =
          await db`update ${table} set ${db(values)} where id=${id} and version=${version} returning id`;
        event =
          action === "Patient"
            ? "Edited patient"
            : current.status === data.status
              ? "Rescheduled visit"
              : "Visit · " + data.status;
      } else {
        [row] = await db`insert into ${table} ${db(values)} returning id`;
        event = "Created " + action.toLowerCase();
      }
    }
    if (!row) stale();
    await logEvent(db, user, event, row.id, source, key);
    // A retry needs the receipt only, never the original patient fields.
    await db`update reviews set payload='{}' where token=${key}`;
    return row;
  });
}

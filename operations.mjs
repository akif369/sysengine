import { z } from "zod";
import { q, reject, logEvent, demo, nameSchema } from "./common.mjs";
import { transitions, statuses } from "./app/workflow.mjs";
const id = z.coerce.number().int().positive().max(2147483647);
const day = z.iso.date();
const identity = { id: id.optional(), version: id.optional() };
const schemas = {
  Patient: z.object({
    ...identity,
    name: nameSchema,
    phone: z.string().regex(/^\d{7,15}$/),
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
};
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
      ai: !!process.env.OPENAI_API_KEY && !restricted,
      patients:
        await db`select id,name,phone,dob::text,created::text,version from patients p where not ${restricted} or exists(select 1 from appointments a where a.patient=p.id and a.doctor=${doc} and a.status!='Cancelled') order by id desc`,
      doctors:
        await db`select d.*,coalesce(s.active,true) as active from doctors d left join staff s on s.doctor_id=d.id order by d.id`,
      appointments:
        await db`select id,patient,doctor,day::text,left(slot::text,5) slot,status,version,checked_in from appointments where not ${restricted} or (doctor=${doc} and status!='Cancelled') order by appointments.day,appointments.slot`,
      tasks: restricted
        ? []
        : await db`select id,patient,owner,title,day::text,done from tasks order by done,tasks.day`,
      staff: restricted
        ? []
        : await db`select id,name,role,active from staff order by name`,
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
async function validate(db, action, data, ack) {
  const now = await clock(db);
  if (action === "Patient") {
    if (data.dob > now.today) reject("Date of birth must be today or earlier.");
    if (data.id) {
      const [p] =
        await db`select version from patients where id=${data.id} for update`;
      if (!p || p.version !== data.version) stale();
    }
    if (!ack) {
      // Serialize identical phone and identity checks through the subsequent insert.
      for (const key of [
        "name:" + data.name.toLowerCase() + data.dob,
        "phone:" + data.phone,
      ])
        await db`select pg_advisory_xact_lock(hashtext(${key}))`;
      if (
        (
          await db`select id from patients where id!=${data.id || 0} and (phone=${data.phone} or (lower(name)=lower(${data.name}) and dob=${data.dob})) limit 1`
        ).length
      )
        reject("Possible duplicate. Review existing matches.", 409);
    }
  }
  if (
    data.patient &&
    !(await db`select id from patients where id=${data.patient}`).length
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
export async function prepare(token, body) {
  if (!Object.hasOwn(schemas, body.action)) reject("Unknown action");
  const { action } = body,
    data = schemas[action].parse(body.data);
  const key = crypto.randomUUID(),
    ack = body.ack === true,
    source = body.assisted === true ? "Assisted" : "Staff";
  await q.begin(async (db) => {
    await validate(db, action, data, ack);
    await db`delete from reviews where expiry<=now()`;
    await db`insert into reviews values(${key},${token},${action},${db.json({ data, ack, source })},now()+interval '5 minutes')`;
  });
  return { key, data };
}
export async function confirm(user, token, body) {
  const key = z.uuid().parse(body.key);
  return q.begin(async (db) => {
    const [rev] =
      await db`select * from reviews where token=${key} and session=${token} and expiry>now() for update`;
    if (!rev) reject("Review expired. Review again.", 410);
    const [prev] = await db`select record as id from audit where token=${key}`;
    if (prev) return prev;
    const {
      action,
      payload: { data, ack, source },
    } = rev;
    const current = await validate(db, action, data, ack);
    const { id, version, ...values } = data;
    let row,
      event = action;
    if (action === "Complete") {
      [row] =
        await db`update tasks set done=true where id=${id} and not done returning id`;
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
        if (values.status === "Waiting") values.checked_in = new Date();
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

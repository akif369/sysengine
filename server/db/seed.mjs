import postgres from "postgres";
import { demo, hashPassword } from "../common.mjs";
if (!demo) throw Error("Seeding is only available in the demo");
const db = postgres(process.env.DATABASE_URL);
await db.begin(async (q) => {
  for (const [name, role] of [
    ["Anika Rao", "Receptionist"],
    ["Dev Malik", "Admin"],
    ["Anjali Shah", "Doctor"],
  ]) {
    await q`insert into staff(name,role,hash) values(${name},${role},${await hashPassword("demo1234")}) on conflict do nothing`;
  }
  if ((await q`select * from doctors limit 1`).length) return;
  for (const pair of [
    "Anjali Shah/Cardiology",
    "Vikram Patel/Orthopedics",
    "Sarah Thomas/Neurology",
    "Arjun Mehta/General Medicine",
    "Neha Kapoor/Pediatrics",
    "Rohan Das/Dermatology",
  ]) {
    const [name, department] = pair.split("/");
    await q`insert into doctors(name,department) values(${name},${department})`;
  }
  await q`update staff s set doctor_id=d.id from doctors d where s.name=d.name and s.role='Doctor'`;
  let i = 0;
  for (const name of [
    "Priya Sharma",
    "James Wilson",
    "Aisha Khan",
    "Ethan Brooks",
    "Sneha Nair",
    "Daniel Kim",
    "Mia Chen",
    "Aditya Singh",
    "Emma Davis",
    "Noah Lee",
    "Amelia Brown",
    "Sara Ali",
    "Anil Kumar",
    "Alex Morgan",
    "Zoya Patel",
    "Ravi Menon",
  ]) {
    const [p] =
      await q`insert into patients(name,phone,dob,created) values(${name},${"00000000" + String(i).padStart(2, "0")},${1985 + i + "-04-12"},current_date-${Math.floor(i / 3)}::int) returning id`;
    for (let j = -6; j <= 1; j++)
      if (i < [6, 9, 8, 12, 10, 9, 12, 5][j + 6])
        await q`insert into appointments(patient,doctor,day,slot,status) values(${p.id},${1 + (i % 6)},current_date+${j}::int,${9 + Math.floor(i / 2) + (i % 2 ? ":30" : ":00")},${j < 0 ? "Completed" : j ? "Scheduled" : ["Completed", "In consultation", "Waiting", "Scheduled"][Math.min(i, 3)]})`;
    i++;
  }
});
await db.end();

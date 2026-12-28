alter table staff
  add column id serial unique,
  add column active boolean not null default true,
  add column doctor_id int unique references doctors,
  add column failures int not null default 0,
  add column blocked_until timestamptz,
  add constraint staff_roles check (role in ('Doctor', 'Receptionist', 'Admin'));
update staff s set doctor_id = d.id from doctors d where s.name=d.name and s.role='Doctor';
create unique index staff_login on staff(lower(name));

alter table patients add column version integer not null default 1;
alter table appointments
  add column version integer not null default 1,
  add column checked_in timestamptz,
  add constraint allowed_status check (status in ('Scheduled','Waiting','In consultation','Completed','Cancelled','No show')),
  add constraint slot_grid check (slot >= '09:00' and slot < '17:00' and extract(minute from slot) in (0,30) and extract(second from slot)=0);
drop index reserved;
create unique index reserved on appointments(doctor,day,slot) where status not in ('Cancelled','No show');
create unique index patient_slot on appointments(patient,day,slot) where status not in ('Cancelled','No show');
create index day_queue on appointments(day,status,slot);
create index follow_up_due on tasks(day,owner) where not done;
create index session_expiry on sessions(expiry);
create index audit_date on audit(created desc);
alter table reviews drop constraint reviews_session_fkey;
alter table reviews add foreign key (session) references sessions(token) on delete cascade;
alter table audit add column source text not null default 'Staff';
create table installation (singleton boolean primary key default true check(singleton),mode text not null);
-- Invalidate approvals issued under the old schema and automatic demo sessions.
delete from sessions;

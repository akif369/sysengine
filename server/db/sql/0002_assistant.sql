alter table patients add column deleted_at timestamptz;
alter table tasks add column deleted_at timestamptz;
alter table staff add column access_version integer not null default 1;
create index patient_visits on appointments(patient);
create index patient_tasks on tasks(patient) where deleted_at is null;

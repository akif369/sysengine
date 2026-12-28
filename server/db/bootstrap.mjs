import {
  q,
  mode,
  demo,
  hashPassword,
  newPassword,
  nameSchema,
} from "../common.mjs";
try {
  await q.begin(async (db) => {
    await db`lock table installation in exclusive mode`;
    const [config] = await db`select mode from installation`;
    if (!demo) {
      const runtime = newPassword.safeParse(process.env.CRM_RUNTIME_PASSWORD);
      if (!runtime.success)
        throw Error(
          "Set a dedicated database password for the API (15 to 128 characters)",
        );
      if (runtime.data === process.env.PGPASSWORD)
        throw Error("Use distinct database passwords");
      await db`select set_config('crm.api_secret',${runtime.data},true)`;
      await db`do $$
        begin
          if not exists(select 1 from pg_roles where rolname='crm_api') then
            create role crm_api login;
          end if;
          execute format('alter role crm_api password %L',current_setting('crm.api_secret'));
        end $$`;
      await db`grant usage on schema public to crm_api`;
      await db`grant select on installation to crm_api`;
      await db`grant select,update on hospital to crm_api`;
      await db`grant select,insert,update on staff,patients,doctors,appointments,tasks to crm_api`;
      await db`grant select,insert on audit to crm_api`;
      await db`grant select,insert,update,delete on sessions,reviews to crm_api`;
      await db`grant usage on all sequences in schema public to crm_api`;
    }
    if (config) {
      if (config.mode !== mode)
        throw Error("Use a separate database for each deployment mode");
      return;
    }
    if (!demo) {
      if ((await db`select 1 from staff limit 1`).length)
        throw Error("Private mode requires its own empty database");
      const name = nameSchema.parse(process.env.CRM_ADMIN_NAME);
      const password = newPassword.safeParse(process.env.CRM_ADMIN_PASSWORD);
      if (!password.success)
        throw Error("Set a bootstrap password of 15 to 128 characters");
      await db`insert into staff(name,role,hash) values(${name},'Admin',${await hashPassword(password.data)})`;
    }
    await db`insert into installation(mode) values(${mode})`;
  });
} finally {
  await q.end();
}
if (demo) await import("./seed.mjs");

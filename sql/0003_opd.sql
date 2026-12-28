create table hospital (
  id integer primary key default 1 check (id = 1),
  name varchar(100) not null,
  address varchar(200) not null default '',
  phone varchar(20) not null default '',
  version integer not null default 1
);
insert into hospital(name) values ('City Hospital');

alter table appointments add column opd_token integer check (opd_token > 0);

-- Some older visits, including the demo seed, lack a check-in timestamp.
-- Give them a deterministic token without inventing a waiting time.
with issued as (
  select id, row_number() over (partition by day order by checked_in,slot,id) token
  from appointments
  where checked_in is not null or status in ('Waiting','In consultation','Completed')
)
update appointments a set opd_token = i.token from issued i where a.id = i.id;

create unique index day_opd_token on appointments(day,opd_token)
  where opd_token is not null;

-- The application's check-in validation requires day = current_date in IST.
-- Serialize only allocations for that date, including the very first token.
create function issue_opd_token() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.opd_token is not null then
    if new.day is distinct from old.day or new.opd_token is distinct from old.opd_token then
      raise exception 'An issued OPD token cannot be changed or moved';
    end if;
    return new;
  end if;

  if new.status in ('Waiting','In consultation','Completed') or new.checked_in is not null then
    perform pg_advisory_xact_lock(1, new.day - date '2000-01-01');
    -- All issued tokens count, including those for cancelled visits.
    select coalesce(max(opd_token),0) + 1 into new.opd_token
      from appointments where day = new.day and opd_token is not null;
    if new.status = 'Waiting' and new.checked_in is null then
      new.checked_in := clock_timestamp();
    end if;
  else
    new.opd_token := null;
  end if;
  return new;
end;
$$;

create trigger issue_opd_token before insert or update on appointments
  for each row execute function issue_opd_token();

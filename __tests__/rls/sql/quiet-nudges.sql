-- Hourly reminders are opt-in: a new account must not start with them on.
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b7', 'quiet@t.test');
do $$ begin
  assert (select rhythm_nudges_enabled from public.profiles where id = '00000000-0000-0000-0000-0000000000b7') = false,
    'a new account starts with hourly reminders off';
end $$;
rollback;

-- Rollback-only behavioral checks. No auth users, passwords, or email deliveries.
-- Run directly after migration 019 is installed, or inject that migration at the
-- marker below after stripping only its outer BEGIN/COMMIT statements.
select set_config('codex.signup_fixture_prefix', 'codexverify-' || replace(gen_random_uuid()::text, '-', ''), false);

begin;
-- MIGRATION_UNDER_TEST

create temporary table signup_fixture_checks (name text primary key) on commit drop;
create or replace function pg_temp.assert_signup_fixture(p_ok boolean, p_name text)
returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'Signup fixture failed: %', p_name; end if;
  insert into signup_fixture_checks values (p_name);
end;
$$;

do $$
declare
  prefix text := current_setting('codex.signup_fixture_prefix');
  lifecycle_email text := prefix || '-lifecycle@bytechsol.com';
  rate_email text := prefix || '-rate@bytechsol.com';
  lock_email text := prefix || '-lock@bytechsol.com';
  expiry_email text := prefix || '-expiry@bytechsol.com';
  pending_email text := prefix || '-pending@bytechsol.com';
  failed_email text := prefix || '-failed@bytechsol.com';
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  next_id uuid;
  first_lease uuid := gen_random_uuid();
  second_lease uuid := gen_random_uuid();
  good_hash text := repeat('a', 64);
  replacement_hash text := repeat('b', 64);
  wrong_hash text := repeat('c', 64);
  reply jsonb;
  row_data public.signup_verification_challenges;
  attempt integer;
  denied boolean;
  role_name text;
  call_sql text;
begin
  perform pg_temp.assert_signup_fixture((select relrowsecurity from pg_class where oid = 'public.signup_verification_challenges'::regclass), 'challenge table has RLS enabled');
  perform pg_temp.assert_signup_fixture(has_table_privilege('service_role', 'public.signup_verification_challenges', 'SELECT, INSERT, UPDATE, DELETE'), 'server role can manage challenge rows');

  reply := public.begin_signup_verification(lifecycle_email, ' Fixture User ', first_id, good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'first request issued');
  select * into row_data from public.signup_verification_challenges where email = lifecycle_email;
  perform pg_temp.assert_signup_fixture(row_data.state = 'pending' and row_data.display_name = 'Fixture User' and row_data.attempts = 0, 'undelivered challenge is pending with normalized name');
  perform pg_temp.assert_signup_fixture(row_data.expires_at between clock_timestamp() + interval '9 minutes 50 seconds' and clock_timestamp() + interval '10 minutes 1 second', 'new proof expires after ten minutes');
  reply := public.claim_signup_verification(lifecycle_email, good_hash, first_lease);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'invalid', 'undelivered proof cannot be claimed');
  perform pg_temp.assert_signup_fixture((select attempts = 0 from public.signup_verification_challenges where email = lifecycle_email), 'undelivered claim does not consume guesses');
  perform pg_temp.assert_signup_fixture(not public.set_signup_verification_delivery(lifecycle_email, gen_random_uuid(), true), 'mismatched delivery callback rejected');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(lifecycle_email, first_id, true), 'successful delivery activates proof');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(lifecycle_email, first_id, true), 'delivery completion is idempotent');
  perform pg_temp.assert_signup_fixture((select state = 'active' from public.signup_verification_challenges where email = lifecycle_email), 'delivered proof is active');
  reply := public.claim_signup_verification(lifecycle_email, wrong_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'incorrect', 'wrong code rejected');
  perform pg_temp.assert_signup_fixture((select attempts = 1 from public.signup_verification_challenges where email = lifecycle_email), 'wrong code records one guess');
  reply := public.begin_signup_verification(lifecycle_email, 'Fixture User', second_id, replacement_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'cooldown' and (reply->>'retryAfterSeconds')::integer between 1 and 60, 'resend observes sixty-second cooldown');
  perform pg_temp.assert_signup_fixture((select challenge_id = first_id and request_count = 1 from public.signup_verification_challenges where email = lifecycle_email), 'cooldown does not replace proof or consume request');
  update public.signup_verification_challenges set last_requested_at = clock_timestamp() - interval '61 seconds' where email = lifecycle_email;
  reply := public.begin_signup_verification(lifecycle_email, 'Fixture User', second_id, replacement_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'resend allowed after cooldown');
  perform pg_temp.assert_signup_fixture((select attempts = 1 and request_count = 2 and state = 'pending' from public.signup_verification_challenges where email = lifecycle_email), 'resend preserves guesses and increments requests');
  perform pg_temp.assert_signup_fixture(not public.set_signup_verification_delivery(lifecycle_email, first_id, true), 'superseded delivery callback rejected');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(lifecycle_email, second_id, true), 'latest delivery activates replacement proof');
  reply := public.claim_signup_verification(lifecycle_email, good_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'incorrect', 'superseded code cannot claim replacement proof');
  reply := public.claim_signup_verification(lifecycle_email, replacement_hash, first_lease);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'claimed' and reply->>'displayName' = 'Fixture User' and reply->>'challengeId' = second_id::text, 'correct replacement code acquires claim');
  reply := public.claim_signup_verification(lifecycle_email, replacement_hash, second_lease);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'busy', 'second concurrent claim is busy');
  reply := public.begin_signup_verification(lifecycle_email, 'Fixture User', gen_random_uuid(), good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'busy', 'resend cannot replace a leased proof');
  perform pg_temp.assert_signup_fixture(not public.complete_signup_verification(lifecycle_email, second_id, second_lease, true), 'different lease cannot finalize claim');
  perform pg_temp.assert_signup_fixture(public.complete_signup_verification(lifecycle_email, second_id, first_lease, false), 'transient account failure releases claim');
  perform pg_temp.assert_signup_fixture(public.complete_signup_verification(lifecycle_email, second_id, first_lease, false), 'transient release is idempotent');
  reply := public.claim_signup_verification(lifecycle_email, replacement_hash, second_lease);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'claimed', 'released proof can be reclaimed');
  perform pg_temp.assert_signup_fixture(public.complete_signup_verification(lifecycle_email, second_id, second_lease, true), 'successful account completion consumes proof');
  perform pg_temp.assert_signup_fixture((select state = 'consumed' and code_hash is null and lease_until is null from public.signup_verification_challenges where email = lifecycle_email), 'consumption clears reusable proof and lease');
  perform pg_temp.assert_signup_fixture(public.complete_signup_verification(lifecycle_email, second_id, second_lease, true), 'successful completion is idempotent');
  reply := public.claim_signup_verification(lifecycle_email, replacement_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'used', 'consumed proof replay blocked');

  reply := public.begin_signup_verification(rate_email, 'Rate Fixture', gen_random_uuid(), good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'rate window request one issued');
  for attempt in 2..3 loop
    update public.signup_verification_challenges set last_requested_at = clock_timestamp() - interval '61 seconds' where email = rate_email;
    reply := public.begin_signup_verification(rate_email, 'Rate Fixture', gen_random_uuid(), good_hash);
    perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', format('rate window request %s issued', attempt));
  end loop;
  update public.signup_verification_challenges set last_requested_at = clock_timestamp() - interval '61 seconds' where email = rate_email;
  reply := public.begin_signup_verification(rate_email, 'Rate Fixture', gen_random_uuid(), good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'rate_limited' and (reply->>'retryAfterSeconds')::integer between 1 and 900, 'fourth request blocked within fifteen minutes');
  perform pg_temp.assert_signup_fixture((select request_count = 3 from public.signup_verification_challenges where email = rate_email), 'blocked resend leaves request count intact');
  update public.signup_verification_challenges set request_window_started_at = clock_timestamp() - interval '16 minutes' where email = rate_email;
  reply := public.begin_signup_verification(rate_email, 'Rate Fixture', gen_random_uuid(), good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'request window resets after fifteen minutes');
  perform pg_temp.assert_signup_fixture((select request_count = 1 from public.signup_verification_challenges where email = rate_email), 'reset request window starts at one');

  next_id := gen_random_uuid();
  reply := public.begin_signup_verification(lock_email, 'Lock Fixture', next_id, good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'guess-limit proof issued');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(lock_email, next_id, true), 'guess-limit proof activated');
  for attempt in 1..5 loop
    reply := public.claim_signup_verification(lock_email, wrong_hash, gen_random_uuid());
    perform pg_temp.assert_signup_fixture(reply->>'status' = 'incorrect', format('wrong guess %s rejected', attempt));
  end loop;
  perform pg_temp.assert_signup_fixture((select attempts = 5 from public.signup_verification_challenges where email = lock_email), 'all five wrong guesses retained');
  reply := public.claim_signup_verification(lock_email, good_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'locked', 'correct code blocked after five guesses');
  update public.signup_verification_challenges set last_requested_at = clock_timestamp() - interval '61 seconds' where email = lock_email;
  reply := public.begin_signup_verification(lock_email, 'Lock Fixture', gen_random_uuid(), replacement_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'locked', 'resend cannot reset five-guess lock');
  perform pg_temp.assert_signup_fixture((select attempts = 5 and challenge_id = next_id from public.signup_verification_challenges where email = lock_email), 'blocked locked resend preserves original proof');
  update public.signup_verification_challenges set attempt_window_started_at = clock_timestamp() - interval '16 minutes', request_window_started_at = clock_timestamp() - interval '16 minutes' where email = lock_email;
  next_id := gen_random_uuid();
  reply := public.begin_signup_verification(lock_email, 'Lock Fixture', next_id, replacement_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued' and (select attempts = 0 from public.signup_verification_challenges where email = lock_email), 'guess lock resets only after attempt window expires');

  next_id := gen_random_uuid();
  reply := public.begin_signup_verification(expiry_email, 'Expiry Fixture', next_id, good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'expiry proof issued');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(expiry_email, next_id, true), 'expiry proof activated');
  update public.signup_verification_challenges set expires_at = clock_timestamp() - interval '1 second' where email = expiry_email;
  reply := public.claim_signup_verification(expiry_email, good_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'expired', 'expired delivered proof cannot be claimed');

  next_id := gen_random_uuid();
  reply := public.begin_signup_verification(pending_email, 'Pending Fixture', next_id, good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'pending-expiry proof issued');
  update public.signup_verification_challenges set expires_at = clock_timestamp() - interval '1 second' where email = pending_email;
  perform pg_temp.assert_signup_fixture(not public.set_signup_verification_delivery(pending_email, next_id, true), 'expired pending proof cannot be activated');

  next_id := gen_random_uuid();
  reply := public.begin_signup_verification(failed_email, 'Failed Fixture', next_id, good_hash);
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'issued', 'failed-delivery proof issued');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(failed_email, next_id, false), 'failed delivery recorded');
  perform pg_temp.assert_signup_fixture((select state = 'failed' and code_hash is null from public.signup_verification_challenges where email = failed_email), 'failed delivery erases code hash');
  reply := public.claim_signup_verification(failed_email, good_hash, gen_random_uuid());
  perform pg_temp.assert_signup_fixture(reply->>'status' = 'invalid', 'failed-delivery proof cannot be claimed');
  perform pg_temp.assert_signup_fixture(public.set_signup_verification_delivery(failed_email, next_id, false), 'failed-delivery callback is idempotent');
  perform pg_temp.assert_signup_fixture(not public.set_signup_verification_delivery(failed_email, next_id, true), 'failed delivery cannot later be activated');

  foreach role_name in array array['anon', 'authenticated'] loop
    denied := false;
    execute format('set local role %I', role_name);
    begin
      execute 'select email from public.signup_verification_challenges limit 1';
    exception when insufficient_privilege then denied := true;
    end;
    execute 'reset role';
    perform pg_temp.assert_signup_fixture(denied, role_name || ' cannot read challenges');
    for call_sql in select unnest(array[
      format('select public.begin_signup_verification(%L, %L, %L::uuid, %L)', failed_email, 'Denied Fixture', gen_random_uuid(), good_hash),
      format('select public.set_signup_verification_delivery(%L, %L::uuid, false)', failed_email, next_id),
      format('select public.claim_signup_verification(%L, %L, %L::uuid)', failed_email, good_hash, gen_random_uuid()),
      format('select public.complete_signup_verification(%L, %L::uuid, %L::uuid, false)', failed_email, next_id, gen_random_uuid())
    ]) loop
      denied := false;
      execute format('set local role %I', role_name);
      begin
        execute call_sql;
      exception when insufficient_privilege then denied := true;
      end;
      execute 'reset role';
      perform pg_temp.assert_signup_fixture(denied, role_name || ' cannot execute ' || split_part(split_part(call_sql, 'public.', 2), '(', 1));
    end loop;
  end loop;
end;
$$;

select jsonb_build_object(
  'status', 'passed',
  'assertions', (select count(*) from signup_fixture_checks),
  'fixture_rows_before_rollback', (select count(*) from public.signup_verification_challenges where email like current_setting('codex.signup_fixture_prefix') || '%@bytechsol.com'),
  'checks', (select jsonb_agg(name order by name) from signup_fixture_checks)
) as signup_challenge_validation;

rollback;

-- The migration and all six fixture rows must be gone after rollback. If the
-- table already existed, inspect only this run's unique email prefix.
do $$
declare remaining integer := 0;
begin
  if to_regclass('public.signup_verification_challenges') is not null then
    execute 'select count(*) from public.signup_verification_challenges where email like $1'
      into remaining using current_setting('codex.signup_fixture_prefix') || '%@bytechsol.com';
  end if;
  if remaining <> 0 then raise exception 'Signup verification rollback left % fixture rows', remaining; end if;
  perform set_config('codex.signup_fixture_remaining', remaining::text, false);
end;
$$;
select jsonb_build_object('status', 'rolled_back', 'remaining_fixture_rows', current_setting('codex.signup_fixture_remaining')::integer) as signup_challenge_rollback;

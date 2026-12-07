CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY,name text,email text UNIQUE,preferences jsonb,version integer NOT NULL DEFAULT 1,
 consent_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE CASCADE;
--> statement-breakpoint
DELETE FROM sessions WHERE user_id IS NULL;
--> statement-breakpoint
ALTER TABLE sessions ALTER COLUMN user_id SET NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rate_locks(scope text PRIMARY KEY,touched_at timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS rate_events(scope text NOT NULL,request_id text NOT NULL,occurred_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(scope,request_id));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rate_events_window ON rate_events(scope,occurred_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS bot_tokens (
 token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,input_hash text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS email_codes (
 id uuid PRIMARY KEY,session_hash text NOT NULL REFERENCES sessions(hash) ON DELETE CASCADE,
 user_id uuid REFERENCES users(id) ON DELETE CASCADE,email_key text NOT NULL,purpose text NOT NULL,
 code_hash text NOT NULL,attempts_remaining integer NOT NULL DEFAULT 5,
 expires_at timestamptz NOT NULL,consumed_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reserve_limits(keys text[],caps integer[],windows integer[],request_key text)
RETURNS TABLE(allowed boolean,retry_after integer) LANGUAGE plpgsql AS $$
DECLARE item record; used integer; first_at timestamptz; wait_seconds integer:=0;
BEGIN
 IF cardinality(keys)<>cardinality(caps) OR cardinality(keys)<>cardinality(windows) THEN RAISE EXCEPTION 'Invalid limits'; END IF;
 FOR item IN SELECT k,c,w FROM unnest(keys,caps,windows) AS x(k,c,w) ORDER BY k LOOP
  INSERT INTO rate_locks(scope) VALUES(item.k) ON CONFLICT(scope) DO UPDATE SET touched_at=now();
 END LOOP;
 FOR item IN SELECT k,c,w FROM unnest(keys,caps,windows) AS x(k,c,w) LOOP
  SELECT count(*),min(occurred_at) INTO used,first_at FROM rate_events
   WHERE scope=item.k AND occurred_at>now()-make_interval(secs=>item.w)
   AND (request_key IS NULL OR request_id<>request_key);
  IF used>=item.c THEN wait_seconds:=greatest(wait_seconds,greatest(1,ceil(extract(epoch FROM first_at+make_interval(secs=>item.w)-now()))::integer)); END IF;
 END LOOP;
 IF wait_seconds>0 THEN RETURN QUERY SELECT false,wait_seconds;RETURN;END IF;
 IF request_key IS NOT NULL THEN
  INSERT INTO rate_events(scope,request_id) SELECT k,request_key FROM unnest(keys) AS x(k) ON CONFLICT DO NOTHING;
 END IF;
 RETURN QUERY SELECT true,0;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION redeem_email_code(challenge uuid,session_key text,expected_email_key text,expected_hash text,
 address text,new_session_key text,source_scope text,target_scope text,mail_scope text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE entry email_codes%ROWTYPE; source_user uuid; target users%ROWTYPE;
BEGIN
 SELECT user_id INTO source_user FROM sessions WHERE hash=session_key AND expires_at>now() FOR UPDATE;
 IF source_user IS NULL THEN RETURN NULL;END IF;
 SELECT * INTO entry FROM email_codes WHERE id=challenge AND session_hash=session_key FOR UPDATE;
 IF NOT FOUND OR entry.consumed_at IS NOT NULL OR entry.expires_at<=now() OR entry.attempts_remaining<=0 THEN RETURN NULL;END IF;
 UPDATE email_codes SET attempts_remaining=attempts_remaining-1 WHERE id=challenge;
 IF entry.email_key<>expected_email_key OR entry.code_hash<>expected_hash OR entry.user_id IS NULL THEN RETURN NULL;END IF;
 SELECT * INTO target FROM users WHERE id=entry.user_id FOR UPDATE;
 IF NOT FOUND OR target.preferences IS NULL THEN RETURN NULL;END IF;
 IF entry.purpose='recover' AND target.email IS DISTINCT FROM address THEN RETURN NULL;END IF;
 IF entry.purpose='link' THEN
  IF target.email IS NOT NULL AND target.email<>address THEN RETURN NULL;END IF;
  BEGIN
   UPDATE users SET email=address,updated_at=now(),version=version+1 WHERE id=target.id;
  EXCEPTION WHEN unique_violation THEN RETURN NULL;END;
 END IF;
 PERFORM * FROM reserve_limits(ARRAY[source_scope,target_scope,mail_scope],ARRAY[2147483647,2147483647,2147483647],ARRAY[86400,86400,86400],NULL);
 INSERT INTO rate_events(scope,request_id,occurred_at)
  SELECT target_scope,request_id,occurred_at FROM rate_events WHERE scope=source_scope AND occurred_at>now()-interval '24 hours'
  ON CONFLICT DO NOTHING;
 INSERT INTO rate_events(scope,request_id,occurred_at)
  SELECT mail_scope,request_id,occurred_at FROM rate_events WHERE scope=target_scope AND occurred_at>now()-interval '24 hours'
  ON CONFLICT DO NOTHING;
 UPDATE email_codes SET consumed_at=now() WHERE id=challenge;
 INSERT INTO sessions(hash,user_id,expires_at) VALUES(new_session_key,target.id,now()+interval '90 days');
 DELETE FROM sessions WHERE hash=session_key;
 RETURN target.id;
END $$;

CREATE TABLE IF NOT EXISTS provider_spend (
 job_id text NOT NULL,operation text NOT NULL,owner text NOT NULL,amount numeric(14,6) NOT NULL CHECK(amount>=0),
 created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(job_id,operation)
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reserve_provider_spend(job text,step text,user_key text,usd numeric,daily_cap numeric,run_cap numeric)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE total numeric;run_total numeric;
BEGIN
 INSERT INTO rate_locks(scope) VALUES('spend:global') ON CONFLICT(scope) DO UPDATE SET touched_at=now();
 IF EXISTS(SELECT 1 FROM provider_spend WHERE job_id=job AND operation=step) THEN RETURN true;END IF;
 SELECT coalesce(sum(amount),0) INTO total FROM provider_spend WHERE created_at>now()-interval '24 hours';
 SELECT coalesce(sum(amount),0) INTO run_total FROM provider_spend WHERE job_id=job;
 IF (daily_cap IS NOT NULL AND total+usd>daily_cap) OR (run_cap IS NOT NULL AND run_total+usd>run_cap) THEN RETURN false;END IF;
 INSERT INTO provider_spend(job_id,operation,owner,amount) VALUES(job,step,user_key,usd);
 RETURN true;
END $$;

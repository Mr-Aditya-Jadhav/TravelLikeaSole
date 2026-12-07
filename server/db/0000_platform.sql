CREATE TABLE IF NOT EXISTS records (
 collection text NOT NULL,id text NOT NULL,owner text NOT NULL,payload jsonb NOT NULL,
 version integer NOT NULL DEFAULT 1,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(collection,id)
);
CREATE INDEX IF NOT EXISTS records_owner ON records(collection,owner);
CREATE TABLE IF NOT EXISTS sessions(hash text PRIMARY KEY,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS research_requests(owner text NOT NULL,request_id text NOT NULL,input_hash text NOT NULL,trip_id text NOT NULL,PRIMARY KEY(owner,request_id));
CREATE TABLE IF NOT EXISTS job_leases(job_id text PRIMARY KEY,token text NOT NULL,expires_at timestamptz NOT NULL,available_at timestamptz NOT NULL);

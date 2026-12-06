CREATE TABLE IF NOT EXISTS interpretation_cache (
 owner text NOT NULL,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,input_hash text NOT NULL,result jsonb,lease_token uuid NOT NULL,lease_until timestamptz NOT NULL,
 attempted boolean NOT NULL DEFAULT false,saved boolean NOT NULL DEFAULT false,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(owner,input_hash)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS research_usage (
 id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,run_id text NOT NULL,owner text NOT NULL,provider text NOT NULL,operation text NOT NULL,
 model text,provider_id text,input_tokens integer,output_tokens integer,credits numeric,
 status text NOT NULL,created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE records ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE CASCADE;

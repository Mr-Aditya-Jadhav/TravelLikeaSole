CREATE TABLE IF NOT EXISTS social_refreshes (
 place_key text PRIMARY KEY,payload jsonb NOT NULL,lease_token uuid NOT NULL,
 lease_until timestamptz NOT NULL,available_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL
);

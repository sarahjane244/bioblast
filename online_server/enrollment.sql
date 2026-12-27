-- Add teacher-approved enrollment; existing learner records remain untouched.
CREATE TABLE IF NOT EXISTS bioblast_enrollments (
  name_key text PRIMARY KEY,
  name text NOT NULL,
  password_hash jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

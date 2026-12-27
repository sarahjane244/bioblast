-- BioBlast pilot only: new database; no migration of local student information.
CREATE TABLE IF NOT EXISTS bioblast_students (
  id text PRIMARY KEY CHECK (id ~ '^local_[A-Za-z0-9_-]{1,80}$'),
  name_key text NOT NULL UNIQUE,
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object')
);

-- VibeRounds Pattern Analytics: SELECT-only role for all analytics (row A5b).
-- Run ONCE with psql as the role the app imports with (or an admin), after editing the three values below:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db-readonly.sql
-- Then set DATABASE_READONLY_URL=postgres://pa_readonly:<password>@<host>:<port>/<db> and keep REQUIRE_READONLY=true.

\set ro_password 'CHANGE_ME_long_random_password'
\set owner_role  'CHANGE_ME_the_role_the_app_imports_with'
\set db_name     'CHANGE_ME_database_name'

CREATE ROLE pa_readonly LOGIN PASSWORD :'ro_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
ALTER ROLE pa_readonly SET default_transaction_read_only = on;
ALTER ROLE pa_readonly SET statement_timeout = '120s';
ALTER ROLE pa_readonly SET idle_in_transaction_session_timeout = '60s';
GRANT CONNECT ON DATABASE :"db_name" TO pa_readonly;
GRANT USAGE ON SCHEMA public TO pa_readonly;
-- PostgreSQL 14 and older let every role create objects in public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- tables that exist now, and tables the app creates later (each import makes new fhir_*_<batch> tables)
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pa_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE :"owner_role" IN SCHEMA public GRANT SELECT ON TABLES TO pa_readonly;

-- Sign-in and audit tables stay closed. The default grant above also covers tables created after this script,
-- so the app repeats this revoke at every start (db.js lockReadonlyRole) and then checks the role.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'sessions', 'audit_log'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON public.%I FROM pa_readonly', t); END IF;
  END LOOP;
END $$;

-- Stored batch summaries (row PF6): the read-only role reads them and never writes them. The default grants above already give SELECT
-- on the table when the app creates it; this repeats it for a table that exists now and removes any write right.
DO $$
BEGIN
  IF to_regclass('public.batch_summary') IS NOT NULL THEN
    GRANT SELECT ON public.batch_summary TO pa_readonly;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.batch_summary FROM pa_readonly;
  END IF;
END $$;

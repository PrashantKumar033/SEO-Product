#!/bin/sh
set -eu
# Mounted into /docker-entrypoint-initdb.d only for a NEW production database volume.
: "APP_DATABASE_PASSWORD:?Required}" "MIGRATION_DATABASE_PASSWORD:?Required}"
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --no-psqlrc -v ON_ERROR_STOP=1 <<'SQL'
\getenv app_password APP_DATABASE_PASSWORD
\getenv migration_password MIGRATION_DATABASE_PASSWORD
CREATE ROLE expert_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
CREATE ROLE expert_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'migration_password';
ALTER SCHEMA public OWNER TO expert_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO expert_app;
ALTER DEFAULT PRIVILEGES FOR ROLE expert_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO expert_app;
ALTER DEFAULT PRIVILEGES FOR ROLE expert_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO expert_app;
SQL

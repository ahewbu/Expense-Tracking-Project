-- Запускается владельцем базы через psql, подключение и пароли задаются вне файла.
-- Роли создаются без LOGIN. Пароли назначаются интерактивно через \password.
\set ON_ERROR_STOP on
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='expense_admin') THEN
    CREATE ROLE expense_admin NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='expense_app') THEN
    CREATE ROLE expense_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
  END IF;
END
$roles$;
ALTER ROLE expense_admin NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
ALTER ROLE expense_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
REVOKE expense_admin FROM expense_app;
DO $membership$
BEGIN
  IF EXISTS (SELECT FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='expense_app')) THEN
    RAISE EXCEPTION 'expense_app has unexpected role memberships; remove them before provisioning';
  END IF;
END
$membership$;
SELECT format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM expense_app', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO expense_app, expense_admin', current_database()) \gexec
SELECT format('GRANT CREATE, TEMPORARY ON DATABASE %I TO expense_admin', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO expense_admin;
GRANT USAGE ON SCHEMA public TO expense_app;
ALTER DEFAULT PRIVILEGES FOR ROLE expense_admin IN SCHEMA public REVOKE ALL ON TABLES FROM expense_app;
ALTER DEFAULT PRIVILEGES FOR ROLE expense_admin IN SCHEMA public REVOKE ALL ON SEQUENCES FROM expense_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM expense_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM expense_app;
-- Выполнять после миграций, список ограничен прикладными таблицами.
SELECT format('ALTER TABLE public.%I OWNER TO expense_admin', tablename)
FROM pg_tables WHERE schemaname='public' AND tablename IN ('users','categories','transactions','insights_cache','alembic_version') \gexec
SELECT format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO expense_app', tablename)
FROM pg_tables WHERE schemaname='public' AND tablename IN ('users','categories','transactions','insights_cache') \gexec
SELECT format('REVOKE ALL ON public.%I FROM expense_app', tablename)
FROM pg_tables WHERE schemaname='public' AND tablename='alembic_version' \gexec
REVOKE ALL ON SCHEMA public FROM expense_app;
GRANT USAGE ON SCHEMA public TO expense_app;

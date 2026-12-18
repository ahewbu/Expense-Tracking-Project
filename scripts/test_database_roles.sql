\set ON_ERROR_STOP on
SET SESSION AUTHORIZATION expense_app;
BEGIN;
SELECT count(*) AS visible_users FROM public.users;
DO $test$
BEGIN
  BEGIN
    EXECUTE 'CREATE TABLE public.permission_probe(id int)';
    RAISE EXCEPTION 'FAILED: application role can create tables';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: CREATE denied';
  END;
  BEGIN
    EXECUTE 'ALTER TABLE public.users ADD COLUMN forbidden_probe int';
    RAISE EXCEPTION 'FAILED: application role can alter tables';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: ALTER denied';
  END;
  BEGIN
    EXECUTE 'CREATE TEMP TABLE forbidden_temp(id int)';
    RAISE EXCEPTION 'FAILED: application role can create temporary tables';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: TEMP TABLE denied';
  END;
  BEGIN
    EXECUTE 'CREATE SCHEMA forbidden_schema';
    RAISE EXCEPTION 'FAILED: application role can create schemas';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: CREATE SCHEMA denied';
  END;
  BEGIN
    EXECUTE 'DROP TABLE public.users CASCADE';
    RAISE EXCEPTION 'FAILED: application role can drop tables';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: DROP denied';
  END;
  BEGIN
    EXECUTE 'SET ROLE expense_admin';
    RAISE EXCEPTION 'FAILED: application role can escalate';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'PASS: SET ROLE denied';
  END;
END
$test$;
ROLLBACK;
RESET SESSION AUTHORIZATION;
BEGIN;
SET LOCAL ROLE expense_admin;
CREATE TABLE public.permission_probe(id int);
DROP TABLE public.permission_probe;
ROLLBACK;

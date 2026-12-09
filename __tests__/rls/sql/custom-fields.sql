-- Behavioural checks for 20261209120000_custom_fields.sql, run as real roles under RLS.
-- Fails loudly (non-zero exit) on the first broken expectation; rolls back, leaving no data behind.

BEGIN;

CREATE SCHEMA cf;
GRANT USAGE ON SCHEMA cf TO authenticated;

CREATE FUNCTION cf.as_user(uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END $$;

CREATE FUNCTION cf.as_admin() RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE 'RESET ROLE'; END $$;

CREATE FUNCTION cf.expect_error(label text, stmt text, pattern text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE msg text; failed boolean := false;
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN failed := true; msg := SQLERRM; END;
  IF NOT failed THEN RAISE EXCEPTION 'FAIL %: statement succeeded but an error matching /%/ was expected', label, pattern; END IF;
  IF msg !~* pattern THEN RAISE EXCEPTION 'FAIL %: got error "%" but wanted /%/', label, msg, pattern; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE FUNCTION cf.expect_ok(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN EXECUTE stmt; RAISE NOTICE 'PASS  %', label;
EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL %: unexpected error "%"', label, SQLERRM; END $$;

CREATE FUNCTION cf.expect_count(label text, query text, want bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || query || ') q' INTO got;
  IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL %: got % rows, wanted %', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---------------------------------------------------------------- fixtures (as superuser)
-- Workspace W: owner a1, admin a5, member a2, viewer a3. Workspace X: outsider a4.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@t.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'member@t.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'viewer@t.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'outsider@t.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'admin@t.test');

INSERT INTO public.workspaces (id, name, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'W', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000b2', 'X', '00000000-0000-0000-0000-0000000000a4');

INSERT INTO public.workspace_members (workspace_id, user_id, role) VALUES
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'member'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'viewer'),
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a5', 'admin');

INSERT INTO public.projects (id, workspace_id, name) VALUES
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', 'P1'),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b2', 'PX');

INSERT INTO public.tasks (id, project_id, title, created_by) VALUES
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'A', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000d6', '00000000-0000-0000-0000-0000000000c3', 'Z', '00000000-0000-0000-0000-0000000000a4');

-- A field in the OTHER workspace, to prove cross-workspace values are refused.
INSERT INTO public.custom_fields (id, workspace_id, name, field_type)
  VALUES ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-0000000000b2', 'Foreign', 'text');

-- ================================================================= DEFINITIONS (admin)
SELECT cf.as_user('00000000-0000-0000-0000-0000000000a5');  -- admin

SELECT cf.expect_ok('F1 admin creates a text field',
  $$INSERT INTO public.custom_fields (id, workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b1', 'Customer', 'text')$$);
SELECT cf.expect_ok('F1b ...a number field',
  $$INSERT INTO public.custom_fields (id, workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000b1', 'Budget', 'number')$$);
SELECT cf.expect_ok('F1c ...a dropdown with options',
  $$INSERT INTO public.custom_fields (id, workspace_id, name, field_type, options) VALUES ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000b1', 'Stage', 'dropdown', '["Lead","Won","Lost"]')$$);
SELECT cf.expect_ok('F1d ...a checkbox',
  $$INSERT INTO public.custom_fields (id, workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000b1', 'Approved', 'checkbox')$$);
SELECT cf.expect_ok('F1e ...a date',
  $$INSERT INTO public.custom_fields (id, workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000f5', '00000000-0000-0000-0000-0000000000b1', 'Review by', 'date')$$);

SELECT cf.expect_error('F2 unknown type is rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000b1', 'X', 'rainbow')$$, 'custom_fields_type|check');
SELECT cf.expect_error('F3 blank name is rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000b1', '   ', 'text')$$, 'name_length|check');
SELECT cf.expect_error('F4 duplicate name (case/space-insensitive) is rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000b1', '  customer ', 'text')$$, 'duplicate|unique');
SELECT cf.expect_error('F5 a dropdown needs options',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Empty', 'dropdown')$$, 'at least one option');
SELECT cf.expect_error('F6 non-dropdown fields cannot have options',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type, options) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Odd', 'text', '["a"]')$$, 'Only dropdown');
SELECT cf.expect_error('F7 duplicate dropdown options (case-insensitive) are rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type, options) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Dup', 'dropdown', '["A","a"]')$$, 'unique');
SELECT cf.expect_error('F8 an option that is not a string is rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type, options) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Num', 'dropdown', '[1,2]')$$, '1 to 50');
SELECT cf.expect_error('F9 more than 25 options is rejected',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type, options) SELECT '00000000-0000-0000-0000-0000000000b1', 'Big', 'dropdown', jsonb_agg('o' || g) FROM generate_series(1, 26) g$$, 'options_array|check');
SELECT cf.expect_error('F10 a field''s type cannot change after creation',
  $$UPDATE public.custom_fields SET field_type = 'number' WHERE id = '00000000-0000-0000-0000-0000000000f1'$$, 'type cannot be changed');

SELECT cf.as_user('00000000-0000-0000-0000-0000000000a2');  -- member
SELECT cf.expect_error('F11 a member cannot create a field (admins only)',
  $$INSERT INTO public.custom_fields (workspace_id, name, field_type) VALUES ('00000000-0000-0000-0000-0000000000b1', 'Nope', 'text')$$, 'row-level security');
SELECT cf.expect_count('F12 a member can read the definitions', $$SELECT 1 FROM public.custom_fields$$, 5);
SELECT cf.expect_ok('F13 a member''s update runs...', $$UPDATE public.custom_fields SET name = 'Hacked' WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT cf.expect_count('F13b ...but changed nothing', $$SELECT 1 FROM public.custom_fields WHERE name = 'Hacked'$$, 0);
SELECT cf.expect_ok('F14 a member''s delete runs...', $$DELETE FROM public.custom_fields WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT cf.expect_count('F14b ...but deleted nothing', $$SELECT 1 FROM public.custom_fields$$, 5);

-- ================================================================= VALUES (editor)
SELECT cf.expect_ok('V1 member sets a text value',
  $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', '"Acme"')$$);
SELECT cf.expect_count('V1b workspace_id was derived, not supplied',
  $$SELECT 1 FROM public.task_custom_values WHERE workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 1);
SELECT cf.expect_ok('V2 number', $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f2', '12500.5')$$);
SELECT cf.expect_ok('V3 dropdown', $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f3', '"Won"')$$);
SELECT cf.expect_ok('V4 checkbox', $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f4', 'true')$$);
SELECT cf.expect_ok('V5 date', $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f5', '"2026-12-24"')$$);

SELECT cf.expect_error('V6 text field rejects a number', $$UPDATE public.task_custom_values SET value = '5' WHERE field_id = '00000000-0000-0000-0000-0000000000f1'$$, '1 to 500');
SELECT cf.expect_error('V6b text field rejects an empty string (clear the value instead)', $$UPDATE public.task_custom_values SET value = '""' WHERE field_id = '00000000-0000-0000-0000-0000000000f1'$$, '1 to 500');
SELECT cf.expect_error('V6c text longer than 500 is rejected', $$UPDATE public.task_custom_values SET value = to_jsonb(repeat('x', 501)) WHERE field_id = '00000000-0000-0000-0000-0000000000f1'$$, '1 to 500');
SELECT cf.expect_error('V7 number field rejects a string', $$UPDATE public.task_custom_values SET value = '"12"' WHERE field_id = '00000000-0000-0000-0000-0000000000f2'$$, 'must be a number');
SELECT cf.expect_error('V8 dropdown rejects a value that is not an option', $$UPDATE public.task_custom_values SET value = '"Maybe"' WHERE field_id = '00000000-0000-0000-0000-0000000000f3'$$, 'one of the field');
SELECT cf.expect_error('V8b dropdown matching is exact (case matters)', $$UPDATE public.task_custom_values SET value = '"won"' WHERE field_id = '00000000-0000-0000-0000-0000000000f3'$$, 'one of the field');
SELECT cf.expect_error('V9 checkbox rejects a string', $$UPDATE public.task_custom_values SET value = '"true"' WHERE field_id = '00000000-0000-0000-0000-0000000000f4'$$, 'true or false');
SELECT cf.expect_error('V10 date rejects a bad format', $$UPDATE public.task_custom_values SET value = '"12/24/2026"' WHERE field_id = '00000000-0000-0000-0000-0000000000f5'$$, 'YYYY-MM-DD');
SELECT cf.expect_error('V11 date rejects Feb 30', $$UPDATE public.task_custom_values SET value = '"2026-02-30"' WHERE field_id = '00000000-0000-0000-0000-0000000000f5'$$, 'real calendar date');
SELECT cf.expect_error('V11b date rejects month 13', $$UPDATE public.task_custom_values SET value = '"2026-13-01"' WHERE field_id = '00000000-0000-0000-0000-0000000000f5'$$, 'real calendar date');
SELECT cf.expect_ok('V11c a valid leap day is accepted', $$UPDATE public.task_custom_values SET value = '"2028-02-29"' WHERE field_id = '00000000-0000-0000-0000-0000000000f5'$$);
SELECT cf.expect_error('V11d ...but 2027-02-29 is not', $$UPDATE public.task_custom_values SET value = '"2027-02-29"' WHERE field_id = '00000000-0000-0000-0000-0000000000f5'$$, 'real calendar date');
SELECT cf.expect_error('V12 one value per (task, field)', $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f1', '"dup"')$$, 'duplicate|unique');
SELECT cf.expect_error('V13 a field from another workspace cannot be set on this task',
  $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f9', '"x"')$$, 'same workspace|Field not found|row-level security');
SELECT cf.expect_error('V14 a non-existent field is rejected',
  $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000ffff', '"x"')$$, 'Field not found');

SELECT cf.expect_ok('V15 a member may change a value', $$UPDATE public.task_custom_values SET value = '"Globex"' WHERE field_id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT cf.expect_count('V15b ...and it changed', $$SELECT 1 FROM public.task_custom_values WHERE value = '"Globex"'$$, 1);

SELECT cf.as_user('00000000-0000-0000-0000-0000000000a3');  -- viewer
SELECT cf.expect_error('V16 a viewer cannot set a value',
  $$INSERT INTO public.task_custom_values (task_id, field_id, value) VALUES ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000f4', 'false')$$, 'row-level security|duplicate');
SELECT cf.expect_ok('V17 a viewer''s update runs...', $$UPDATE public.task_custom_values SET value = '"Viewer was here"' WHERE field_id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT cf.expect_count('V17b ...but changed nothing', $$SELECT 1 FROM public.task_custom_values WHERE value = '"Viewer was here"'$$, 0);
SELECT cf.expect_ok('V18 a viewer''s delete runs...', $$DELETE FROM public.task_custom_values$$);
SELECT cf.expect_count('V18b ...but removed nothing; they can still read all 5', $$SELECT 1 FROM public.task_custom_values$$, 5);

SELECT cf.as_user('00000000-0000-0000-0000-0000000000a4');  -- outsider
SELECT cf.expect_count('V19 an outsider sees no fields of workspace W', $$SELECT 1 FROM public.custom_fields WHERE workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 0);
SELECT cf.expect_count('V19b ...and no values', $$SELECT 1 FROM public.task_custom_values WHERE workspace_id = '00000000-0000-0000-0000-0000000000b1'$$, 0);

-- ================================================================= CLEARING + PRUNING + CASCADES
SELECT cf.as_user('00000000-0000-0000-0000-0000000000a2');  -- member
SELECT cf.expect_ok('X1 a member clears a value by deleting it', $$DELETE FROM public.task_custom_values WHERE field_id = '00000000-0000-0000-0000-0000000000f4'$$);
SELECT cf.expect_count('X1b ...it is gone', $$SELECT 1 FROM public.task_custom_values WHERE field_id = '00000000-0000-0000-0000-0000000000f4'$$, 0);

SELECT cf.as_user('00000000-0000-0000-0000-0000000000a5');  -- admin
SELECT cf.expect_ok('X2 admin removes the option "Won" from the dropdown',
  $$UPDATE public.custom_fields SET options = '["Lead","Lost"]' WHERE id = '00000000-0000-0000-0000-0000000000f3'$$);
SELECT cf.expect_count('X2b tasks holding the removed option lose that value (no stale state)',
  $$SELECT 1 FROM public.task_custom_values WHERE field_id = '00000000-0000-0000-0000-0000000000f3'$$, 0);
SELECT cf.expect_count('X2c values of other fields are untouched',
  $$SELECT 1 FROM public.task_custom_values WHERE field_id IN ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2')$$, 2);
SELECT cf.expect_ok('X3 admin renames a field', $$UPDATE public.custom_fields SET name = 'Client' WHERE id = '00000000-0000-0000-0000-0000000000f1'$$);
SELECT cf.expect_ok('X4 admin deletes a field', $$DELETE FROM public.custom_fields WHERE id = '00000000-0000-0000-0000-0000000000f2'$$);
SELECT cf.expect_count('X4b its values went with it', $$SELECT 1 FROM public.task_custom_values WHERE field_id = '00000000-0000-0000-0000-0000000000f2'$$, 0);

SELECT cf.as_user('00000000-0000-0000-0000-0000000000a1');  -- owner
SELECT cf.expect_ok('X5 owner deletes the task', $$DELETE FROM public.tasks WHERE id = '00000000-0000-0000-0000-0000000000d1'$$);
SELECT cf.expect_count('X5b its values went with it', $$SELECT 1 FROM public.task_custom_values$$, 0);

SELECT cf.as_admin();
DO $$ BEGIN RAISE NOTICE '--- all custom-field checks passed ---'; END $$;
ROLLBACK;
